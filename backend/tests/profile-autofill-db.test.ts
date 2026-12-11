/**
 * SQL thật của phần tự điền. Chỉ chạy khi có DB thử:
 *   LITERATURE_DB_TEST=1 POSTGRES_HOST=localhost POSTGRES_PORT=5599 POSTGRES_USER=postgres POSTGRES_PASSWORD=x npm test
 */
import { test, after } from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"

const RUN = process.env.LITERATURE_DB_TEST === "1"

test("DB: tự điền, người dùng sửa/xoá được giữ, AI chỉ được hỏi lại khi công trình đổi", { skip: !RUN }, async () => {
  const { query } = await import("../src/lib/db")
  const { getResearchProfile, saveDeclaredPatch } = await import("../src/lib/profile/store")
  const { refreshTopicSuggestions } = await import("../src/lib/profile/autofill-ai")
  await query(fs.readFileSync(path.join(__dirname, "../migrations/034_profile_autofill.sql"), "utf8"))
  const id = (
    await query<{ id: string }>(`INSERT INTO ai_portal.users (email, sso_provider) VALUES ($1, 'azure-ad') RETURNING id`, [`af${Date.now()}@example.test`])
  ).rows[0].id
  const imported = {
    role: "lecturer",
    source: "hrm",
    record: { projects: 1, projectsLed: 1, indexed: 2, international: 2, domestic: 0, firstYear: 2015 },
    works: [{ kind: "article", title: "Học máy trong giáo dục" }],
  }
  await query(`INSERT INTO ai_portal.user_research_profiles (user_id, imported, imported_source, imported_at) VALUES ($1::uuid, $2::jsonb, 'hrm', now())`, [id, JSON.stringify(imported)])

  let p = (await getResearchProfile(id))!
  assert.equal(p.declared.research_experience, "led")
  assert.ok(p.autoFields!.includes("published_before"))

  // xoá một mục và sửa một mục
  const saved = await saveDeclaredPatch(id, { published_before: null, research_experience: "joined_1" })
  assert.ok(saved.ok)
  p = (await getResearchProfile(id))!
  assert.equal(p.declared.published_before, undefined)
  assert.equal(p.declared.research_experience, "joined_1")
  assert.ok(!p.autoFields!.includes("research_experience"))
  // khai lại mục đã xoá
  await saveDeclaredPatch(id, { published_before: "domestic" })
  p = (await getResearchProfile(id))!
  assert.equal(p.declared.published_before, "domestic")

  let asked = 0
  const ai = async () => (asked++, '{"fields":["education"],"topics":["học máy"],"objects":[]}')
  assert.deepEqual(await refreshTopicSuggestions([id], ai), { asked: 1, saved: 1, errors: 0 })
  assert.deepEqual(await refreshTopicSuggestions([id], ai), { asked: 0, saved: 0, errors: 0 })
  assert.equal(asked, 1)
  p = (await getResearchProfile(id))!
  assert.equal(p.declared.interest_topics, "học máy")

  // xoá chữ do CHÍNH MÌNH gõ thì gợi ý hiện lại; xoá tiếp gợi ý thì mới thôi hẳn
  await saveDeclaredPatch(id, { interest_topics: "gõ thử" })
  await saveDeclaredPatch(id, { interest_topics: null })
  p = (await getResearchProfile(id))!
  assert.equal(p.declared.interest_topics, "học máy")
  assert.ok(p.autoFields!.includes("interest_topics"))
  await saveDeclaredPatch(id, { interest_topics: null })
  p = (await getResearchProfile(id))!
  assert.equal(p.declared.interest_topics, undefined)

  await query(`DELETE FROM ai_portal.users WHERE id = $1::uuid`, [id])
})

after(async () => {
  if (!RUN) return
  const { closePool } = await import("../src/lib/db")
  await closePool()
})
