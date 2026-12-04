/**
 * Lưu dự án qua HTTP thật + Postgres thật (route PATCH/GET của /api/users/projects). Chỉ chạy khi có DB thử:
 *   LITERATURE_DB_TEST=1 POSTGRES_HOST=localhost POSTGRES_PORT=5599 POSTGRES_USER=postgres POSTGRES_PASSWORD=x npm test
 */
import { test } from "node:test"
import assert from "node:assert/strict"
import type { AddressInfo } from "node:net"

const RUN = process.env.LITERATURE_DB_TEST === "1"

test("DB: lưu bối cảnh và vòng đời dự án chia sẻ — lưu được, đọc lại đủ, không đè nhau", { skip: !RUN }, async () => {
  const express = (await import("express")).default
  const { encode } = await import("next-auth/jwt")
  const { query, closePool } = await import("../src/lib/db")
  const { setSettingsCache } = await import("../src/lib/settings")
  const usersRouter = (await import("../src/routes/users")).default
  const { defaultLifecycle } = await import("../src/lib/project-lifecycle")

  const secret = "test-secret-only-for-this-run"
  setSettingsCache({ NEXTAUTH_SECRET: secret })

  const n = Date.now()
  const mk = async (tag: string) => {
    const email = `${tag}${n}@example.test`
    const id = (await query<{ id: string }>(`INSERT INTO ai_portal.users (email) VALUES ($1) RETURNING id`, [email])).rows[0].id
    return { id, email, cookie: `next-auth.session-token=${await encode({ token: { id, email }, secret })}` }
  }
  const owner = await mk("owner")
  const editor = await mk("editor")
  const viewer = await mk("viewer")

  const app = express()
  app.use(express.json({ limit: "2mb" }))
  app.use("/api/users", usersRouter)
  const server = app.listen(0)
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/users/projects`
  const call = async (who: { cookie: string }, method: string, path: string, body?: unknown) => {
    const res = await fetch(url + path, { method, headers: { cookie: who.cookie, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined })
    return { status: res.status, data: (await res.json()) as any }
  }
  const read = async (who: { cookie: string }, id: string) => (await call(who, "GET", "")).data.projects.find((p: any) => p.id === id)

  try {
    const created = await call(owner, "POST", "", {
      name: "Dự án thử",
      members: [{ email: editor.email, role: "editor" }, { email: viewer.email, role: "viewer" }],
    })
    assert.equal(created.status, 201, JSON.stringify(created.data))
    const id = created.data.project.id as string

    // Biên tập viên lưu câu hỏi dài nhiều dòng: cả chủ và người xem đọc lại được nguyên vẹn
    const rq = Array.from({ length: 20 }, (_, i) => `${i + 1}. Câu hỏi nghiên cứu số ${i + 1}: sinh viên sử dụng công cụ phân tích định lượng như thế nào?`).join("\n")
    assert.ok(rq.length > 1500)
    const s1 = await call(editor, "PATCH", `/${id}`, { research_context_patch: { researchQuestion: rq } })
    assert.equal(s1.status, 200, JSON.stringify(s1.data))
    assert.equal((await read(owner, id)).research_context.researchQuestion, rq)
    assert.equal((await read(viewer, id)).research_context.researchQuestion, rq)

    // Chủ sửa trường khác từ bản cũ (chưa thấy câu hỏi): không đè câu hỏi
    const s2 = await call(owner, "PATCH", `/${id}`, { research_context_patch: { keywords: ["quantis"], sampleSize: 150 } })
    assert.equal(s2.status, 200, JSON.stringify(s2.data))
    assert.deepEqual(s2.data.project.research_context, { researchQuestion: rq, keywords: ["quantis"], sampleSize: 150 })

    // Xoá từng trường; xoá hết thì thành NULL
    await call(owner, "PATCH", `/${id}`, { research_context_patch: { keywords: [] } })
    assert.deepEqual((await read(editor, id)).research_context, { researchQuestion: rq, sampleSize: 150 })
    await call(owner, "PATCH", `/${id}`, { research_context_patch: { researchQuestion: "", sampleSize: null } })
    assert.equal((await read(editor, id)).research_context, null)

    // Quá giới hạn: báo lỗi rõ, không cắt âm thầm
    const long = await call(editor, "PATCH", `/${id}`, { research_context_patch: { researchQuestion: "x".repeat(5001) } })
    assert.equal(long.status, 400)
    assert.match(long.data.error, /5000/)

    // Quyền
    assert.equal((await call(viewer, "PATCH", `/${id}`, { research_context_patch: { researchQuestion: "q" } })).status, 403)
    assert.equal((await call(editor, "PATCH", `/${id}`, { name: "đổi tên" })).status, 403)

    // Vòng đời: hai người cùng mở bản trống rồi lưu hai giai đoạn khác nhau → giữ cả hai
    const base = defaultLifecycle()
    const a = structuredClone(base)
    a.stages[0].status = "doing"
    a.stages[0].note = "chủ ghi"
    const b = structuredClone(base)
    b.stages[1].status = "doing"
    assert.equal((await call(owner, "PATCH", `/${id}`, { lifecycle: a, lifecycle_base: base })).status, 200)
    const s3 = await call(editor, "PATCH", `/${id}`, { lifecycle: b, lifecycle_base: base })
    assert.equal(s3.status, 200, JSON.stringify(s3.data))
    const lc = (await read(viewer, id)).lifecycle
    assert.equal(lc.stages[0].status, "doing")
    assert.equal(lc.stages[0].note, "chủ ghi")
    assert.equal(lc.stages[1].status, "doing")

    // Chủ lưu thông tin dự án từng trường
    assert.equal((await call(owner, "PATCH", `/${id}`, { description: "Mô tả mới" })).status, 200)
    const after = await read(editor, id)
    assert.equal(after.description, "Mô tả mới")
    assert.equal(after.name, "Dự án thử")
    assert.equal(after.lifecycle.stages[0].note, "chủ ghi")
  } finally {
    server.close()
    await query(`DELETE FROM ai_portal.projects WHERE user_id = $1::uuid`, [owner.id]).catch(() => undefined)
    await query(`DELETE FROM ai_portal.users WHERE id = ANY($1::uuid[])`, [[owner.id, editor.id, viewer.id]]).catch(() => undefined)
    await closePool()
  }
})
