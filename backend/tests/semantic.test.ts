import { test } from "node:test"
import assert from "node:assert/strict"
import { rankByMeaning, serviceScorer } from "../src/lib/literature/semantic"
import { screenProjectResults } from "../src/lib/literature/project-filter"
import { mergeRecommendations, type Signal } from "../src/lib/literature/recommend"
import type { RankedPaper } from "../src/lib/literature/types"
import { loadRuntimeConfigFromDb } from "../src/lib/runtime-config"
import { getSetting } from "../src/lib/settings"

const paper = (key: string, title: string, score = 1) => ({ key, title, abstract: "", score }) as unknown as RankedPaper
const signal = (over: Partial<Signal>): Signal => ({ kind: "search", ref: "s", text: "personalized learning", label: "học cá nhân hoá", weight: 0.6, ...over })
/** Điểm gần nghĩa giả, tra theo tiêu đề. */
const scoresBy = (table: Record<string, number>, asked: string[] = []) => async (query: string, docs: string[]) => {
  asked.push(query)
  return docs.map((d) => table[d.split(". ")[0]] ?? 0)
}
const four = ["Personalized learning A", "Personalized learning B", "Personalized learning C", "Personalized learning D"]
const lexical = four.map((t, i) => paper(`k${i}`, t, 10 - i))
const table = { "Personalized learning A": 0.4, "Personalized learning B": 0.5, "Personalized learning C": 0.6, "Personalized learning D": 0.45 }

test("so với câu hỏi nghiên cứu thì xếp thuần theo độ gần nghĩa, bỏ qua điểm máy tìm", async () => {
  const out = await rankByMeaning([{ signal: signal({ context: "Hỗ trợ học cá nhân hoá" }), items: lexical }], { score: scoresBy(table) })
  const got = mergeRecommendations(out, {}, 10)
  assert.deepEqual(got.map((p) => p.key), ["k2", "k1", "k3", "k0"])
})

test("chỉ có cụm từ ngắn thì gộp thứ hạng nghĩa với thứ hạng máy tìm, bài tên chung chung không chiếm đầu", async () => {
  const items = [
    paper("review", "Effectiveness of personalized learning on achievement", 1.062),
    paper("steam", "Personalized learning in STEAM", 1.049),
    paper("generic", "Personalized Learning", 1.04),
  ]
  const scores = { "Personalized Learning": 0.75, "Effectiveness of personalized learning on achievement": 0.69, "Personalized learning in STEAM": 0.67 }
  const out = await rankByMeaning([{ signal: signal({}), items }], { score: scoresBy(scores) })
  assert.deepEqual(mergeRecommendations(out, {}, 10).map((p) => p.key), ["review", "generic", "steam"])
})

test("bài không được gợi ý không chiếm chỗ trong thứ hạng gộp", async () => {
  const junk = Array.from({ length: 10 }, (_, i) => paper(`j${i}`, `Coffee export report ${i}`, 100 - i))
  const items = [
    paper("b", "Personalized learning B", 3),
    paper("c", "Personalized learning C", 2),
    paper("a", "Personalized learning A", 1),
    ...junk,
  ]
  const scores = { "Personalized learning A": 0.7, "Personalized learning B": 0.6, "Personalized learning C": 0.5 }
  const out = await rankByMeaning([{ signal: signal({}), items }], { score: scoresBy(scores) })
  assert.deepEqual(mergeRecommendations(out, {}, 10).map((p) => p.key), ["b", "a", "c"])
})

test("bài dùng từ khác nhưng rất gần nghĩa vẫn được gợi ý, bài khác chữ lại xa nghĩa thì không", async () => {
  const items = [...lexical, paper("near", "Adaptive instruction for each student"), paper("far", "Coffee export of Vietnam")]
  const out = await rankByMeaning([{ signal: signal({}), items }], { score: scoresBy({ ...table, "Adaptive instruction for each student": 0.7, "Coffee export of Vietnam": 0.2 }) })
  const got = mergeRecommendations(out, {}, 10)
  assert.ok(got.some((p) => p.key === "near"))
  assert.ok(!got.some((p) => p.key === "far"))
})

test("quá ít bài khớp chữ để lấy mốc thì không đưa bài khác chữ vào", async () => {
  const items = [lexical[0], paper("near", "Adaptive instruction")]
  const out = await rankByMeaning([{ signal: signal({}), items }], { score: scoresBy({ ...table, "Adaptive instruction": 0.9 }) })
  assert.deepEqual(mergeRecommendations(out, {}, 10).map((p) => p.key), ["k0"])
})

test("dự án so với câu hỏi nghiên cứu, nguồn khác so với chủ đề của nó, câu chung chung so với câu hỏi nghiên cứu", async () => {
  const asked: string[] = []
  await rankByMeaning(
    [
      { signal: signal({ kind: "project", ref: "p", text: "AI personalization", context: "Hỗ trợ nghiên cứu khoa học" }), items: lexical },
      { signal: signal({}), translated: undefined, items: lexical },
      { signal: signal({ ref: "d", text: "data driven" }), items: lexical },
      { signal: signal({ ref: "v", text: "học cá nhân hoá" }), translated: "personalized learning", items: lexical },
    ],
    { score: scoresBy(table, asked) }
  )
  assert.deepEqual(asked, ["Hỗ trợ nghiên cứu khoa học", "personalized learning", "Hỗ trợ nghiên cứu khoa học", "học cá nhân hoá. personalized learning"])
})

test("không cấu hình dịch vụ, dịch vụ lỗi hoặc trả thiếu điểm thì giữ nguyên", async () => {
  const input = [{ signal: signal({}), items: lexical }]
  for (const score of [null, async () => null, async () => [0.1], async () => { throw new Error("tắt") }]) {
    assert.deepEqual(await rankByMeaning(input, { score }), input)
  }
})

test("bài gần nghĩa của dự án cũng phải qua bước lọc lạc bối cảnh", async () => {
  const items = [...lexical, paper("near", "Adaptive instruction for each student")]
  const ranked = await rankByMeaning(
    [{ signal: signal({ kind: "project", ref: "p", context: "Hỗ trợ học cá nhân hoá" }), items }],
    { score: scoresBy({ ...table, "Adaptive instruction for each student": 0.7 }) }
  )
  const asked: string[] = []
  const out = await screenProjectResults(ranked, { complete: async (_s, user) => (asked.push(user), "0") })
  assert.match(asked[0], /1\. Adaptive instruction for each student/)
  assert.ok(out[0].items.some((p) => p.key === "near"))
})

test("gọi dịch vụ: gửi mô tả và tiêu đề kèm đầu tóm tắt, nhận đúng thứ tự điểm", async () => {
  const sent: { url: string; body: { query: string; documents: string[] } }[] = []
  const fetchFake = (async (url: string, init: RequestInit) => {
    sent.push({ url, body: JSON.parse(String(init.body)) })
    return { ok: true, json: async () => ({ scores: [0.3, 0.8] }) }
  }) as unknown as typeof fetch
  const score = serviceScorer("http://ai.local/ai/", { fetch: fetchFake })!
  assert.deepEqual(await score("mô tả", ["một", "hai"]), [0.3, 0.8])
  assert.equal(sent[0].url, "http://ai.local/ai/similar")
  assert.deepEqual(sent[0].body, { query: "mô tả", documents: ["một", "hai"] })
  const failing = serviceScorer("http://ai.local/ai", { fetch: (async () => ({ ok: false, status: 503 })) as unknown as typeof fetch })!
  assert.equal(await failing("x", ["y"]), null)
  assert.equal(serviceScorer(""), null)
  assert.equal(serviceScorer("off"), null)
})

test("địa chỉ dịch vụ khai trong cấu hình thì backend nạp được", async () => {
  process.env.AI_SERVICE_URL = "http://ai.local/ai"
  try {
    await loadRuntimeConfigFromDb()
    assert.equal(getSetting("AI_SERVICE_URL"), "http://ai.local/ai")
  } finally {
    delete process.env.AI_SERVICE_URL
  }
})
