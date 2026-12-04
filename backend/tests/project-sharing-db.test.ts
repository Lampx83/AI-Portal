/**
 * Chia sẻ trọn dự án qua HTTP thật + Postgres thật: lịch sử trò chuyện, bài đã lưu, nhắc hạn. Chỉ chạy khi có DB thử:
 *   LITERATURE_DB_TEST=1 POSTGRES_HOST=localhost POSTGRES_PORT=5599 POSTGRES_USER=postgres POSTGRES_PASSWORD=x npm test
 */
import { test } from "node:test"
import assert from "node:assert/strict"
import type { AddressInfo } from "node:net"

const RUN = process.env.LITERATURE_DB_TEST === "1"

test("DB: thành viên dự án xem được chat và bài đã lưu của nhau, chỉ đọc; người ngoài không thấy; nhắc hạn tới cả nhóm", { skip: !RUN }, async () => {
  const express = (await import("express")).default
  const { encode } = await import("next-auth/jwt")
  const { query, closePool } = await import("../src/lib/db")
  const { setSettingsCache } = await import("../src/lib/settings")
  const chatRouter = (await import("../src/routes/chat")).default
  const savedRouter = (await import("../src/routes/saved-papers")).default
  const { runLifecycleDueCheck, vnNow } = await import("../src/lib/lifecycle-due-notifier")
  const { defaultLifecycle } = await import("../src/lib/project-lifecycle")

  const secret = "test-secret-only-for-this-run"
  setSettingsCache({ NEXTAUTH_SECRET: secret })

  const n = Date.now()
  const mk = async (tag: string) => {
    const email = `${tag}${n}@example.test`
    const id = (await query<{ id: string }>(`INSERT INTO ai_portal.users (email, full_name) VALUES ($1, $2) RETURNING id`, [email, `Tên ${tag}`])).rows[0].id
    return { id, email, cookie: `next-auth.session-token=${await encode({ token: { id, email }, secret })}` }
  }
  const owner = await mk("sowner")
  const editor = await mk("seditor")
  const viewer = await mk("sviewer")
  const outsider = await mk("soutsider")
  // Quản trị viên cũng là thành viên: xem phiên người khác vẫn phải ở chế độ chỉ đọc trên giao diện
  const admin = await mk("sadmin")
  await query(`UPDATE ai_portal.users SET is_admin = true WHERE id = $1::uuid`, [admin.id])
  const everyone = [owner, editor, viewer, outsider, admin]

  const members = (list: { email: string }[]) => JSON.stringify(list.map((m) => m.email))
  const life = defaultLifecycle()
  life.stages[0].status = "doing"
  life.stages[0].dueDate = vnNow().date
  const projectId = (
    await query<{ id: string }>(
      `INSERT INTO ai_portal.projects (user_id, name, team_members, lifecycle) VALUES ($1::uuid, 'Dự án chung', $2::jsonb, $3::jsonb) RETURNING id`,
      [owner.id, members([editor, viewer]), JSON.stringify(life)]
    )
  ).rows[0].id

  const session = async (who: { id: string }, title: string, project: string | null, deleted = false) => {
    const id = (
      await query<{ id: string }>(
        `INSERT INTO ai_portal.chat_sessions (user_id, assistant_alias, project_id, title, deleted_at) VALUES ($1::uuid, 'central', $2::uuid, $3, $4) RETURNING id`,
        [who.id, project, title, deleted ? new Date() : null]
      )
    ).rows[0].id
    await query(`INSERT INTO ai_portal.messages (session_id, role, content) VALUES ($1::uuid, 'user', $2)`, [id, `nội dung ${title}`])
    return id
  }
  const ownerShared = await session(owner, "của chủ", projectId)
  const editorShared = await session(editor, "của biên tập", projectId)
  const ownerPersonal = await session(owner, "riêng của chủ", null)
  const intruder = await session(outsider, "người ngoài gắn dự án", projectId)
  const deleted = await session(owner, "đã xoá", projectId, true)

  const app = express()
  app.use(express.json())
  app.use("/api/chat", chatRouter)
  app.use("/api/saved-papers", savedRouter)
  const server = app.listen(0)
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`
  const call = async (who: { cookie: string } | null, method: string, path: string, body?: unknown) => {
    const res = await fetch(base + path, { method, headers: { ...(who ? { cookie: who.cookie } : {}), "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined })
    return { status: res.status, data: (await res.json().catch(() => null)) as any }
  }
  const sharedList = (who: { cookie: string } | null) => call(who, "GET", `/chat/sessions?scope=project&project_id=${projectId}`)

  try {
    // Danh sách chung: đủ phiên của chủ và thành viên, không có phiên riêng, phiên đã xoá, phiên người ngoài
    const list = await sharedList(viewer)
    assert.equal(list.status, 200, JSON.stringify(list.data))
    assert.deepEqual(list.data.data.map((s: any) => s.id).sort(), [ownerShared, editorShared].sort())
    assert.equal(list.data.page.total, 2)
    assert.ok(list.data.data.every((s: any) => s.is_mine === false && s.author_name.startsWith("Tên s")))
    const mine = (await sharedList(editor)).data.data.find((s: any) => s.id === editorShared)
    assert.equal(mine.is_mine, true)
    assert.equal((await sharedList(outsider)).status, 403)
    assert.equal((await sharedList(null)).status, 401)
    // Không có scope: vẫn chỉ phiên của chính mình
    assert.deepEqual((await call(viewer, "GET", `/chat/sessions?project_id=${projectId}`)).data.data, [])

    // Đọc một phiên của người khác trong dự án
    const one = await call(viewer, "GET", `/chat/sessions/${ownerShared}`)
    assert.equal(one.status, 200, JSON.stringify(one.data))
    assert.equal(one.data.data.read_only, true)
    assert.equal(one.data.data.author_name, "Tên sowner")
    const msgs = await call(editor, "GET", `/chat/sessions/${ownerShared}/messages`)
    assert.equal(msgs.status, 200)
    assert.equal(msgs.data.data[0].content, "nội dung của chủ")
    assert.equal((await call(owner, "GET", `/chat/sessions/${ownerShared}`)).data.data.read_only, undefined)
    assert.equal((await call(admin, "GET", `/chat/sessions/${ownerShared}`)).data.data.read_only, true)

    // Không được xem
    for (const id of [ownerPersonal, intruder, deleted]) assert.equal((await call(viewer, "GET", `/chat/sessions/${id}/messages`)).status, 403, id)
    assert.equal((await call(outsider, "GET", `/chat/sessions/${ownerShared}/messages`)).status, 403)
    assert.equal((await call(null, "GET", `/chat/sessions/${ownerShared}/messages`)).status, 401)

    // Chỉ đọc: biên tập cũng không sửa, xoá, gửi vào phiên của người khác
    assert.equal((await call(editor, "PATCH", `/chat/sessions/${ownerShared}`, { title: "x" })).status, 403)
    assert.equal((await call(editor, "DELETE", `/chat/sessions/${ownerShared}`)).status, 403)
    assert.equal((await call(editor, "POST", `/chat/sessions/${ownerShared}/messages`, { role: "user", content: "x" })).status, 403)
    assert.equal((await call(editor, "POST", `/chat/sessions/${ownerShared}/send`, { prompt: "x" })).status, 403)

    // Bài đã lưu
    const save = (who: { cookie: string }, key: string, project: string | null) =>
      call(who, "POST", "/saved-papers", { paper: { key, title: `Bài ${key}` }, note: `ghi chú ${key}`, ...(project ? { projectId: project } : {}) })
    const p1 = await save(owner, `k1-${n}`, projectId)
    assert.equal(p1.status, 201, JSON.stringify(p1.data))
    assert.equal((await save(editor, `k2-${n}`, projectId)).status, 201)
    assert.equal((await save(owner, `k3-${n}`, null)).status, 201)
    for (const qs of [`?projectId=${projectId}`, ""]) {
      const r = await call(viewer, "GET", `/saved-papers${qs}`)
      assert.equal(r.status, 200, JSON.stringify(r.data))
      assert.deepEqual(r.data.items.map((i: any) => i.key).sort(), [`k1-${n}`, `k2-${n}`], qs)
      assert.ok(r.data.items.every((i: any) => i.isMine === false && i.savedBy.startsWith("Tên s") && i.note.startsWith("ghi chú")))
    }
    assert.equal((await call(owner, "GET", "/saved-papers")).data.total, 3)
    assert.deepEqual((await call(outsider, "GET", `/saved-papers?projectId=${projectId}`)).data.items, [])
    assert.equal((await call(editor, "PATCH", `/saved-papers/${p1.data.item.id}`, { note: "sửa hộ" })).status, 404)
    assert.equal((await call(editor, "DELETE", `/saved-papers/${p1.data.item.id}`)).status, 404)

    // Nhắc hạn: chủ và hai thành viên, chạy lại không gửi trùng
    const noon = new Date(`${vnNow().date}T05:00:00Z`)
    await runLifecycleDueCheck(noon)
    await runLifecycleDueCheck(noon)
    const got = await query<{ user_id: string }>(`SELECT user_id::text AS user_id FROM ai_portal.notifications WHERE type = 'lifecycle_due' AND payload->>'project_id' = $1`, [projectId])
    assert.deepEqual(got.rows.map((r) => r.user_id).sort(), [owner.id, editor.id, viewer.id].sort())

    // Gỡ một thành viên: họ mất quyền xem, và phần của họ không còn chia sẻ
    await query(`UPDATE ai_portal.projects SET team_members = $2::jsonb WHERE id = $1::uuid`, [projectId, members([viewer])])
    assert.equal((await call(editor, "GET", `/chat/sessions/${ownerShared}/messages`)).status, 403)
    assert.deepEqual((await sharedList(viewer)).data.data.map((s: any) => s.id), [ownerShared])
    assert.equal((await call(viewer, "GET", `/chat/sessions/${editorShared}/messages`)).status, 403)
    assert.deepEqual((await call(viewer, "GET", `/saved-papers?projectId=${projectId}`)).data.items.map((i: any) => i.key), [`k1-${n}`])
  } finally {
    server.close()
    await query(`DELETE FROM ai_portal.chat_sessions WHERE user_id = ANY($1::uuid[])`, [everyone.map((u) => u.id)]).catch(() => undefined)
    await query(`DELETE FROM ai_portal.projects WHERE id = $1::uuid`, [projectId]).catch(() => undefined)
    await query(`DELETE FROM ai_portal.users WHERE id = ANY($1::uuid[])`, [everyone.map((u) => u.id)]).catch(() => undefined)
    await closePool()
  }
})
