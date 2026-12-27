import { test } from "node:test"
import assert from "node:assert/strict"
import { offTopicNumbers, SCREEN_SYSTEM, screenProjectResults } from "../src/lib/literature/project-filter"
import { buildSignals, type RecommendInput, type Signal } from "../src/lib/literature/recommend"
import type { RankedPaper } from "../src/lib/literature/types"

const empty: RecommendInput = { projects: [], writings: [], searches: [], saved: [], interests: [], maps: [], works: [] }
const paper = (key: string, title: string, abstract = "") => ({ key, title, abstract, score: 1 }) as unknown as RankedPaper
const signal = (over: Partial<Signal>): Signal => ({ kind: "project", ref: "p1", text: "AI personalization", label: "Cá nhân hóa", weight: 0.65, ...over })

test("tín hiệu dự án mang theo câu hỏi nghiên cứu để lọc", () => {
  const [s] = buildSignals({ ...empty, projects: [{ id: "p1", name: "Cá nhân hóa", keywords: ["AI RESEARCH", "Cá nhân hóa"], question: "Dữ liệu cá nhân nào cần thu thập để hỗ trợ nghiên cứu khoa học?", updatedAt: new Date() }] })
  assert.match(s.context!, /Dữ liệu cá nhân nào cần thu thập/)
  assert.match(s.context!, /AI RESEARCH/)
})

test("dự án chưa có câu hỏi nghiên cứu thì không có gì để lọc", () => {
  const [s] = buildSignals({ ...empty, projects: [{ id: "p1", name: "Du lịch", keywords: ["tourism image"], updatedAt: new Date() }] })
  assert.equal(s.context, undefined)
})

test("đọc câu trả lời: mỗi bài một dòng có bối cảnh và kết luận", () => {
  assert.deepEqual(offTopicNumbers("1|giáo dục|GIU\n2|thương mại điện tử|BO\n3|du lịch|BO", 3), [2, 3])
  assert.deepEqual(offTopicNumbers("<think>1|x|BO</think>\n1. | giáo dục | GIỮ\n2|y tế|BỎ.\n3|giáo dục|giu", 3), [2])
  assert.deepEqual(offTopicNumbers("1|a|GIU\n2|b|GIU\n3|c|GIU\n9|d|BO", 3), [])
})

test("câu trả lời lạ hoặc bỏ sót bài thì coi như không trả lời", () => {
  assert.equal(offTopicNumbers("Bài 2 không phù hợp vì nói về tiếp thị 2024", 3), null)
  assert.equal(offTopicNumbers("", 3), null)
  assert.equal(offTopicNumbers("1|a|BO", 3), null)
})

test("mô hình phải nêu bối cảnh từng bài trước khi kết luận", () => assert.match(SCREEN_SYSTEM, /Mỗi bài một dòng/))

test("bài của dự án bị mô hình đánh giá lạc bối cảnh thì bỏ, nguồn khác giữ nguyên", async () => {
  const items = [paper("a", "AI personalization of e-learning"), paper("b", "AI personalization and customer brand loyalty"), paper("c", "AI personalization for research assistants")]
  const asked: string[] = []
  const out = await screenProjectResults(
    [{ signal: signal({ context: "Hỗ trợ nghiên cứu khoa học của sinh viên" }), items }, { signal: signal({ kind: "search", ref: "x" }), items }],
    { complete: async (_system, user) => (asked.push(user), "1|giáo dục|GIU\n2|tiếp thị|BO\n3|nghiên cứu|GIU") }
  )
  assert.deepEqual(out[0].items.map((p) => p.key), ["a", "c"])
  assert.deepEqual(out[1].items.map((p) => p.key), ["a", "b", "c"])
  assert.equal(asked.length, 1)
  assert.match(asked[0], /Hỗ trợ nghiên cứu khoa học của sinh viên/)
  assert.match(asked[0], /2\. AI personalization and customer brand loyalty/)
})

test("chỉ đưa cho mô hình những bài thật sự khớp truy vấn", async () => {
  const items = [paper("x", "Cán cân thương mại hàng hoá"), paper("a", "AI personalization of e-learning")]
  const asked: string[] = []
  await screenProjectResults([{ signal: signal({ context: "Hỗ trợ nghiên cứu" }), items }], { complete: async (_s, user) => (asked.push(user), "1|giáo dục|GIU") })
  assert.match(asked[0], /1\. AI personalization of e-learning/)
  assert.doesNotMatch(asked[0], /Cán cân/)
})

test("không có mô hình, mô hình lỗi hay trả lời lung tung thì giữ nguyên", async () => {
  const items = [paper("a", "AI personalization of e-learning")]
  const results = [{ signal: signal({ context: "Hỗ trợ nghiên cứu" }), items }]
  for (const complete of [async () => null, async () => { throw new Error("hết giờ") }, async () => "Tôi nghĩ bài 1 ổn"]) {
    const out = await screenProjectResults(results, { complete })
    assert.deepEqual(out[0].items.map((p) => p.key), ["a"])
  }
})

test("câu hỏi nghiên cứu nhiều dòng đánh số không lẫn vào danh sách bài", async () => {
  const asked: string[] = []
  await screenProjectResults([{ signal: signal({ context: "Dự án.\n1. Câu một?\n2. Câu hai?" }), items: [paper("a", "AI personalization of e-learning")] }], {
    complete: async (_s, user) => (asked.push(user), "1|giáo dục|GIU"),
  })
  assert.deepEqual(asked[0].split("\n").filter((l) => /^\d+\./.test(l)), ["1. AI personalization of e-learning"])
})
