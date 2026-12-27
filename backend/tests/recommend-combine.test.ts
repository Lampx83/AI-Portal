import { test } from "node:test"
import assert from "node:assert/strict"
import { adoptProjectContext, buildSignals, combinePinned, listSignals, mergeRecommendations, pickQueries, poolCombined, type RecommendInput, type Signal } from "../src/lib/literature/recommend"
import type { RankedPaper } from "../src/lib/literature/types"

const now = new Date("2026-12-27T00:00:00Z")
const empty: RecommendInput = { now, projects: [], writings: [], searches: [], saved: [], interests: [], maps: [], works: [] }
const paper = (key: string, title: string, score = 1, abstract = "") => ({ key, title, abstract, score }) as unknown as RankedPaper
const sig = (over: Partial<Signal>): Signal => ({ kind: "search", ref: over.text ?? "x", text: "x", label: over.text ?? "x", weight: 1, ...over })
const project = { id: "p1", name: "Cá nhân hóa", keywords: ["AI RESEARCH", "Cá nhân hóa"], question: "Dữ liệu cá nhân nào giúp trợ lý AI hỗ trợ sinh viên nghiên cứu?", updatedAt: now }

const marketing = sig({ text: "digital marketing", weight: 1.9, pinned: true })
const personal = sig({ kind: "project", ref: "p1", text: "AI RESEARCH Cá nhân hóa", label: "Cá nhân hóa", weight: 1.6, pinned: true })

test("ghim hai mục thì có thêm một câu tìm ghép cả hai", () => {
  const both = combinePinned([marketing, personal, sig({ text: "blended learning" })])!
  assert.equal(both.text, "digital marketing AI RESEARCH Cá nhân hóa")
  assert.deepEqual(both.parts!.map((p) => p.ref), ["digital marketing", "p1"])
  assert.equal(combinePinned([marketing, sig({ text: "blended learning" })]), null)
  assert.equal(combinePinned([sig({ text: "green finance", pinned: true }), sig({ text: "green finance banks", pinned: true })]), null, "hai mục gần trùng thì ghép không thêm gì")
})

test("bài nói về cả hai chủ đề ghim đứng đầu, sau đó mới tới bài riêng từng chủ đề", () => {
  const both = combinePinned([marketing, personal])!
  const results = poolCombined([
    { signal: both, translated: "digital marketing AI research personalization", items: [paper("x", "Personalized content in digital marketing"), paper("y", "AI research in digital marketing")] },
    { signal: marketing, items: [paper("m1", "Digital marketing fundamentals", 5), paper("m2", "Personalization and purchase intention in digital marketing", 2)] },
    { signal: personal, translated: "AI research personalization", items: [paper("p1", "Personalization of AI research assistants", 5)] },
  ])
  const out = mergeRecommendations(results, {}, 10)
  assert.deepEqual(out.slice(0, 2).map((p) => p.key).sort(), ["m2", "x"], "«AI research» chung chung không tính là khớp chủ đề thứ hai")
  assert.deepEqual(out.slice(2).map((p) => p.key).sort(), ["m1", "p1"])
  assert.deepEqual(out[0].because, { kind: "search", ref: "digital marketing", label: "digital marketing", with: { kind: "project", ref: "p1", label: "Cá nhân hóa" } })
  assert.equal(out[2].because.with, undefined)
})

test("bài ghép không chiếm hết chỗ của bài riêng từng chủ đề", () => {
  const a = sig({ text: "digital marketing", pinned: true })
  const b = sig({ text: "personalization", pinned: true })
  const many = Array.from({ length: 12 }, (_, i) => paper(`c${i}`, `Personalization in digital marketing ${i}`))
  const out = mergeRecommendations([{ signal: combinePinned([a, b])!, items: many }, { signal: a, items: Array.from({ length: 6 }, (_, i) => paper(`a${i}`, `Digital marketing ${i}`)) }, { signal: b, items: [] }], {}, 10)
  assert.equal(out.filter((p) => p.because.with).length, 6)
  assert.equal(out.length, 10)
})

test("đã ghim thì mục không ghim chỉ lấp chỗ trống", () => {
  const items = (p: string, n: number) => Array.from({ length: n }, (_, i) => paper(`${p}${i}`, `${p} topic ${i}`))
  const pinned = sig({ text: "alpha topic", pinned: true, weight: 0.4 })
  const other = sig({ text: "gamma topic", weight: 2 })
  const full = mergeRecommendations([{ signal: other, items: items("gamma", 5) }, { signal: pinned, items: items("alpha", 5) }], {}, 4)
  assert.ok(full.every((p) => p.key.startsWith("alpha")))
  const short = mergeRecommendations([{ signal: other, items: items("gamma", 5) }, { signal: pinned, items: items("alpha", 2) }], {}, 4)
  assert.deepEqual(short.map((p) => p.key), ["alpha0", "alpha1", "gamma0", "gamma1"])
})

test("chủ đề là mảnh của một chủ đề cụ thể hơn thì không dùng làm câu tìm", () => {
  const interests = [{ key: "ca nhan", label: "cá nhân", weight: 1, source: "declared" as const }, { key: "giao duc", label: "giáo dục", weight: 0.5, source: "declared" as const }]
  const signals = buildSignals({ ...empty, projects: [project], interests })
  const picked = pickQueries(signals).map((s) => s.text)
  assert.ok(!picked.includes("cá nhân"), picked.join(" | "))
  assert.ok(picked.includes("giáo dục"))
  assert.ok(pickQueries(buildSignals({ ...empty, interests })).some((s) => s.text === "cá nhân"), "không có chủ đề cụ thể hơn thì vẫn dùng")
  assert.ok(pickQueries(buildSignals({ ...empty, projects: [project], interests, pinned: ["interest:ca nhan"] })).some((s) => s.text === "cá nhân"), "người dùng đã ghim thì tôn trọng")
})

test("câu tìm nằm trong chủ đề dự án thì lọc theo bối cảnh dự án, câu khác chủ đề thì không", () => {
  const p = { signal: { ...personal, context: "Cá nhân hóa. AI RESEARCH. Dữ liệu cá nhân nào hỗ trợ sinh viên nghiên cứu?" }, translated: "AI research personalization", items: [] }
  const out = adoptProjectContext([p, { signal: sig({ text: "personalization" }), items: [] }, { signal: sig({ text: "digital marketing" }), items: [] }])
  assert.equal(out[1].signal.context, p.signal.context)
  assert.equal(out[2].signal.context, undefined)
  const none = adoptProjectContext([{ signal: personal, items: [] }, { signal: sig({ text: "personalization" }), items: [] }])
  assert.equal(none[1].signal.context, undefined, "dự án chưa có câu hỏi nghiên cứu thì không lọc")
})

test("câu tìm ghép không bị lọc theo bối cảnh dự án", () => {
  const p = { signal: { ...personal, context: "Cá nhân hóa trong nghiên cứu" }, translated: "personalization", items: [] }
  const both = combinePinned([sig({ text: "personalization", pinned: true }), p.signal]) ?? combinePinned([marketing, p.signal])!
  const out = adoptProjectContext([{ signal: both, items: [] }, p])
  assert.equal(out[0].signal.context, undefined)
})

test("mục ghim không còn dữ liệu thì được đánh dấu để người dùng biết", () => {
  const rows = listSignals({ ...empty, interests: [{ key: "rag", label: "RAG", weight: 1, source: "declared" }] }, [], [{ id: "interest:rag", label: "RAG" }, { id: "search:digital marketing", label: "digital marketing" }])
  assert.equal(rows.find((r) => r.id === "search:digital marketing")!.inactive, true)
  assert.equal(rows.find((r) => r.id === "interest:rag")!.inactive, undefined)
})
