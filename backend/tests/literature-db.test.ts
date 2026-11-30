/**
 * Kiểm tra SQL thật của mảng tra cứu (cache + ngữ cảnh cá nhân hoá). Chỉ chạy khi có DB thử:
 *   LITERATURE_DB_TEST=1 POSTGRES_HOST=localhost POSTGRES_PORT=5599 POSTGRES_USER=postgres POSTGRES_PASSWORD=x npm test
 * Dữ liệu thử dùng email *@example.test và được dọn khi xong.
 */
import { test, after } from "node:test"
import assert from "node:assert/strict"

const RUN = process.env.LITERATURE_DB_TEST === "1"

test("DB: cache Postgres (ghi/đọc/hết hạn) và ngữ cảnh cá nhân hoá", { skip: !RUN }, async () => {
  const { query } = await import("../src/lib/db")
  const { pgCache, makeCacheKey, cacheStats, purgeExpiredCache } = await import("../src/lib/literature/cache")
  const { getPersonalContextForSearch } = await import("../src/lib/literature/context")

  // cache
  const key = makeCacheKey("search", { test: "literature-db", n: Date.now() })
  assert.equal(await pgCache.get(key), null)
  await pgCache.set(key, "search", { a: 1 }, { papers: [{ title: "x" }] }, 60_000)
  assert.deepEqual(await pgCache.get(key), { papers: [{ title: "x" }] })
  await pgCache.set(key, "search", { a: 1 }, { papers: [] }, 60_000) // upsert
  assert.deepEqual(await pgCache.get(key), { papers: [] })
  await pgCache.set(key, "search", { a: 1 }, { papers: [1] }, -1000) // đã hết hạn
  assert.equal(await pgCache.get(key), null)
  const st = await cacheStats()
  assert.ok(st.total >= 1)
  await query(`DELETE FROM ai_portal.literature_cache WHERE cache_key = $1`, [key])
  assert.equal(typeof (await purgeExpiredCache()), "number")

  // ngữ cảnh
  const email = `lit-${Date.now()}@example.test`
  const u = await query<{ id: string }>(
    `INSERT INTO ai_portal.users (email, position, settings_json) VALUES ($1, 'Sinh viên', '{"language":"vi"}'::jsonb) RETURNING id`,
    [email]
  )
  const userId = u.rows[0].id
  try {
    const lifecycle = {
      version: 1,
      currentStage: 2,
      stages: ["explore", "review", "design", "analyze", "write", "publish"].map((id, i) => ({
        id,
        status: i < 2 ? "done" : i === 2 ? "doing" : "todo",
        startedAt: null,
        doneAt: null,
        dueDate: null,
        note: "",
        checklist: [],
      })),
    }
    const p = await query<{ id: string }>(
      `INSERT INTO ai_portal.projects (user_id, name, lifecycle, research_context, tags)
       VALUES ($1::uuid, 'Dự án thử', $2::jsonb, $3::jsonb, ARRAY['hồi quy bảng']) RETURNING id`,
      [userId, JSON.stringify(lifecycle), JSON.stringify({ researchQuestion: "Tác động của X lên Y?", keywords: ["learning analytics"], independentVars: ["X"] })]
    )
    await query(
      `INSERT INTO ai_portal.user_interests (user_id, topic_key, label, weight, source, status) VALUES
        ($1::uuid, 'machine learning', 'Machine learning', 0.9, 'declared', 'active'),
        ($1::uuid, 'blockchain', 'Blockchain', 0.99, 'inferred', 'rejected'),
        ($1::uuid, 'da xoa', 'Đã xoá', 0.5, 'declared', 'active')`,
      [userId]
    )
    await query(`UPDATE ai_portal.user_interests SET deleted_at = now() WHERE user_id = $1::uuid AND topic_key = 'da xoa'`, [userId])

    const r = await getPersonalContextForSearch(userId, { projectId: p.rows[0].id })
    assert.equal(r.ctx.role, "student")
    assert.equal(r.ctx.level, "undergrad")
    assert.equal(r.ctx.stage, "design") // giai đoạn hiện tại suy từ lifecycle
    assert.deepEqual(r.ctx.interests.map((i) => i.key), ["machine learning"]) // bỏ rejected + đã xoá mềm
    assert.ok(r.ctx.projectKeywords.includes("learning analytics"))
    assert.ok(r.ctx.projectKeywords.includes("hồi quy bảng"))
    assert.equal(r.projectQuestion, "Tác động của X lên Y?")
    assert.deepEqual(r.ctx.languages, ["vi"])
    assert.equal(r.personalizationOff, false)

    // người dùng tắt cá nhân hoá trong cài đặt
    await query(`UPDATE ai_portal.users SET settings_json = '{"ai":{"personalization":false}}'::jsonb WHERE id = $1::uuid`, [userId])
    assert.equal((await getPersonalContextForSearch(userId)).personalizationOff, true)

    // giai đoạn truyền tường minh thắng giai đoạn của dự án
    assert.equal((await getPersonalContextForSearch(userId, { stage: "write", projectId: p.rows[0].id })).ctx.stage, "write")
  } finally {
    await query(`DELETE FROM ai_portal.users WHERE id = $1::uuid`, [userId]) // cascade dự án + sở thích
  }
})

after(async () => {
  if (!RUN) return
  const { query } = await import("../src/lib/db")
  await query(`DELETE FROM ai_portal.users WHERE email LIKE 'lit-%@example.test'`)
  process.exit(0) // đóng pool
})
