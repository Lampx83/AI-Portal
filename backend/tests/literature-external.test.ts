/** Liên kết «Tìm tiếp ở» của trang tra cứu (frontend/lib/literature-external.ts — thuần TypeScript, thử được bằng node). */
import { test } from "node:test"
import assert from "node:assert/strict"
import { externalSearchLinks, scholarTitleUrl } from "../../frontend/lib/literature-external"

const byId = (q: string, en?: string) => Object.fromEntries(externalSearchLinks(q, en).map((x) => [x.id, new URL(x.url)]))

test("truy vấn tiếng Việt: Google Scholar giữ nguyên, trang tiếng Anh dùng từ khoá đã dịch", () => {
  const l = byId("cá nhân hoá học tập", "personalized learning")
  assert.equal(l.scholar.searchParams.get("q"), "cá nhân hoá học tập")
  assert.equal(l.s2.searchParams.get("q"), "personalized learning")
  assert.equal(l.connectedpapers.searchParams.get("q"), "personalized learning")
})

test("không có bản dịch thì mọi trang dùng truy vấn đã gõ; ký tự đặc biệt được mã hoá", () => {
  const l = byId("R&D #1?")
  assert.equal(l.s2.searchParams.get("q"), "R&D #1?")
  assert.equal(l.scholar.searchParams.get("q"), "R&D #1?")
  assert.equal(l.researchrabbit.search, "", "ResearchRabbit không nhận từ khoá qua liên kết")
})

test("tìm đúng tên bài: đặt tên trong ngoặc kép", () => {
  assert.equal(new URL(scholarTitleUrl("A & B")).searchParams.get("q"), '"A & B"')
})
