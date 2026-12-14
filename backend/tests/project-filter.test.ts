import { test } from "node:test"
import assert from "node:assert/strict"
import { offTopicNumbers, screenProjectResults } from "../src/lib/literature/project-filter"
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

test("đọc câu trả lời: chỉ nhận danh sách số, còn lại coi như không trả lời", () => {
  assert.deepEqual(offTopicNumbers("2, 3", 3), [2, 3])
  assert.deepEqual(offTopicNumbers("<think>1 thì được</think>\n3.", 3), [3])
  assert.deepEqual(offTopicNumbers("0", 3), [])
  assert.equal(offTopicNumbers("Bài 2 không phù hợp vì nói về tiếp thị 2024", 3), null)
  assert.equal(offTopicNumbers("", 3), null)
  assert.deepEqual(offTopicNumbers("2, 9", 3), [2])
})

test("bài của dự án bị mô hình đánh giá lạc bối cảnh thì bỏ, nguồn khác giữ nguyên", async () => {
  const items = [paper("a", "AI personalization of e-learning"), paper("b", "AI personalization and customer brand loyalty"), paper("c", "AI personalization for research assistants")]
  const asked: string[] = []
  const out = await screenProjectResults(
    [{ signal: signal({ context: "Hỗ trợ nghiên cứu khoa học của sinh viên" }), items }, { signal: signal({ kind: "search", ref: "x" }), items }],
    { complete: async (_system, user) => (asked.push(user), "2") }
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
  await screenProjectResults([{ signal: signal({ context: "Hỗ trợ nghiên cứu" }), items }], { complete: async (_s, user) => (asked.push(user), "0") })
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
    complete: async (_s, user) => (asked.push(user), "0"),
  })
  assert.deepEqual(asked[0].split("\n").filter((l) => /^\d+\./.test(l)), ["1. AI personalization of e-learning"])
})
