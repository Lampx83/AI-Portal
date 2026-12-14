import { test } from "node:test"
import assert from "node:assert/strict"
import { buildSignals, explainMatch, listSignals, matchesTopic, matchingSearchIds, mergeRecommendations, mutedSignals, updateMuted, type RecommendInput } from "../src/lib/literature/recommend"
import { rankPapers } from "../src/lib/literature/rank"
import type { LitPaper, RankedPaper } from "../src/lib/literature/types"
import { reasonSource } from "../../frontend/lib/reason-source"

const now = new Date("2026-12-04T00:00:00Z")
const input: RecommendInput = {
  now,
  currentProjectId: "p1",
  projects: [{ id: "p1", name: "Dự án A", keywords: ["green finance"], updatedAt: now }],
  writings: [{ title: "teacher burnout draft", updatedAt: now }],
  searches: [{ query: "supply chain resilience", createdAt: now }],
  saved: [],
  interests: [{ key: "x", label: "supply chain resilience", weight: 0.9, source: "declared" }],
  maps: [],
  works: [],
}

test("mỗi tín hiệu biết mình đến từ đâu: dự án theo mã, còn lại theo chính câu chữ", () => {
  const s = buildSignals(input)
  assert.equal(s.find((x) => x.kind === "project")!.ref, "p1")
  assert.equal(s.find((x) => x.kind === "writing")!.ref, "teacher burnout draft")
})

test("tắt một nguồn thì nguồn đó thôi tạo gợi ý, nguồn khác trùng chữ vẫn còn", () => {
  const without = buildSignals({ ...input, muted: ["project:p1", "interest:supply chain resilience"] })
  assert.ok(!without.some((x) => x.kind === "project" || x.kind === "interest"))
  assert.ok(without.some((x) => x.kind === "search" && x.ref === "supply chain resilience"))
})

test("bảng nguồn gợi ý liệt kê cả nguồn đang tắt, đánh dấu nguồn đang được dùng", () => {
  const list = listSignals(input, [{ id: "project:p1", label: "Dự án A" }, { id: "saved:cu", label: "Bài cũ đã xoá" }])
  assert.deepEqual(list.find((x) => x.id === "project:p1"), { id: "project:p1", kind: "project", ref: "p1", label: "Dự án A", muted: true, pinned: false, used: false })
  assert.equal(list.find((x) => x.kind === "writing")!.used, true)
  // Nguồn đã tắt mà dữ liệu gốc không còn vẫn hiện để bật lại được.
  assert.deepEqual(list.find((x) => x.id === "saved:cu"), { id: "saved:cu", kind: "saved", ref: "cu", label: "Bài cũ đã xoá", muted: true, pinned: false, used: false })
})

test("danh sách nguồn đã tắt đọc từ cài đặt, thêm bớt được, bỏ dữ liệu sai", () => {
  assert.deepEqual(mutedSignals(null), [])
  assert.deepEqual(mutedSignals({ personalization: { mutedSignals: [{ id: "search:a", label: "A" }, { id: "bogus:1", label: "x" }, { id: "search:b" }, 5] } }), [{ id: "search:a", label: "A" }])
  const one = updateMuted([], { id: "search:a", label: "A" }, true)
  assert.deepEqual(updateMuted(one, { id: "search:a", label: "A mới" }, true), [{ id: "search:a", label: "A mới" }])
  assert.deepEqual(updateMuted(one, { id: "search:a", label: "A" }, false), [])
  let many: { id: string; label: string }[] = []
  for (let i = 0; i < 210; i++) many = updateMuted(many, { id: `search:${i}`, label: "x" }, true)
  assert.equal(many.length, 200)
})

test("xoá một nguồn «đã tìm» thì gom đúng mọi lượt tìm cùng câu, không đụng câu khác", () => {
  const ref = buildSignals(input).find((x) => x.kind === "search" || x.kind === "interest")!.ref
  const rows = [
    { id: "1", query: "supply chain resilience" },
    { id: "2", query: "Supply  Chain Resilience" },
    { id: "3", query: "supply chain finance" },
    { id: "4", query: null },
  ]
  assert.deepEqual(matchingSearchIds(rows, ref), ["1", "2"])
  assert.deepEqual(matchingSearchIds(rows, ""), [])
})

test("bài gợi ý chỉ đúng nguồn gây ra nó", () => {
  const out = mergeRecommendations([{ signal: buildSignals(input)[0], items: [{ key: "a", title: "Green finance", authors: [], isOpenAccess: false, type: "other", sources: ["openalex"], score: 1, reasons: [] } as RankedPaper] }], {})
  assert.deepEqual(out[0].because, { kind: "project", ref: "p1", label: "Dự án A" })
})

test("mỗi lý do xếp hạng dẫn tới đúng chỗ sửa", () => {
  const paper: LitPaper = { key: "a", title: "Systematic review of green finance", authors: [], year: 2026, venue: "Journal of Banking", abstract: "green finance literature review research gap", isOpenAccess: true, citationCount: 500, type: "review", language: "vi", sources: ["store"] }
  const [ranked] = rankPapers([paper], {
    arm: "personalized",
    queries: ["green finance"],
    stage: "review",
    targetVenue: "Journal of Banking",
    currentYear: 2026,
    personal: { userId: "u", role: "student", interests: [{ key: "g", label: "green finance", weight: 1, source: "declared" }], projectKeywords: ["green finance"], languages: ["vi"], experience: { researchExperience: "none" }, stage: "review" },
  })
  const found = new Set(ranked.reasons.map((r) => reasonSource(r)))
  for (const s of ["interest", "projectContext", "lifecycle", "profile"]) assert.ok(found.has(s as never), `${s}: ${ranked.reasons.join(" | ")}`)
  assert.equal(reasonSource("Truy cập mở"), null)
  assert.equal(reasonSource("Mới (2026)"), null)
})

test("tiếng Việt: trùng âm tiết rời rạc hay khác dấu thì không tính là khớp chủ đề", () => {
  const p = (title: string) => ({ title }) as RankedPaper
  const buddhism = p("Đề án của Giáo hội Phật giáo Việt Nam nhiệm kỳ 2022-2027: triển vọng phát triển")
  assert.equal(matchesTopic(buddhism, "lạm phát 2027"), false)
  assert.equal(matchesTopic(p("Phật giáo và việc làm"), "lạm phát"), false)
  assert.equal(matchesTopic(p("Dự báo lạm phát tại Việt Nam"), "lạm phát 2027"), true)
  // Hai cách đặt dấu «hóa/hoá» là một.
  assert.equal(matchesTopic(p("Cá nhân hoá lộ trình học tập"), "cá nhân hóa"), true)
})

test("năm đứng một mình không làm nên sự trùng chủ đề", () => {
  const p = (title: string) => ({ title }) as RankedPaper
  assert.equal(matchesTopic(p("Vietnam inflation outlook"), "inflation 2027"), true)
  assert.equal(matchesTopic(p("National strategy 2027"), "inflation 2027"), false)
  assert.deepEqual(explainMatch(p("Lạm phát và kế hoạch 2027"), "lạm phát 2027"), { terms: ["lạm phát"], inTitle: true })
})
