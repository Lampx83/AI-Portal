import { test } from "node:test"
import assert from "node:assert/strict"
import { buildSignals, listSignals, MAX_PINNED, mergeRecommendations, pickQueries, pinnedSignals, updatePinned, type RecommendInput, type Signal } from "../src/lib/literature/recommend"
import type { RankedPaper } from "../src/lib/literature/types"

const now = new Date("2026-12-14T00:00:00Z")
const ago = (n: number) => new Date(now.getTime() - n * 86_400_000).toISOString()
const input: RecommendInput = {
  now,
  projects: [{ id: "p1", name: "Du lịch", keywords: ["destination loyalty"], updatedAt: ago(1) }],
  writings: [{ title: "teacher burnout", updatedAt: ago(1) }],
  searches: [{ query: "green finance", createdAt: ago(1) }, { query: "supply chain resilience", createdAt: ago(1) }, { query: "auditor independence", createdAt: ago(1) }],
  saved: [],
  interests: [{ key: "learning analytics", label: "learning analytics", weight: 0.3, source: "inferred" }],
  maps: [],
  works: [],
}

test("nguồn đã ghim đứng đầu và luôn được dùng, dù vốn nhẹ nhất", () => {
  const signals = buildSignals({ ...input, pinned: ["interest:learning analytics"] })
  assert.equal(signals[0].text, "learning analytics")
  assert.equal(signals[0].pinned, true)
  const picked = pickQueries(signals).map((s) => s.text)
  assert.ok(picked.includes("learning analytics"), picked.join(" | "))
  assert.ok(pickQueries(signals).some((s) => s.kind === "project"), "dự án vẫn giữ chỗ")
})

test("hai nguồn ghim gần trùng chữ vẫn được dùng cả hai", () => {
  const signals = buildSignals({ ...input, searches: [{ query: "green finance", createdAt: ago(1) }, { query: "green finance banks", createdAt: ago(1) }], pinned: ["search:green finance", "search:green finance banks"] })
  assert.deepEqual(pickQueries(signals).slice(0, 2).map((s) => s.text).sort(), ["green finance", "green finance banks"])
})

test("chủ đề ghim được dùng hết trước, chủ đề khác chỉ lấp chỗ trống", () => {
  const paper = (key: string, title: string) => ({ key, title, abstract: "", score: 1 }) as unknown as RankedPaper
  const sig = (text: string, weight: number, pinned?: boolean): Signal => ({ kind: "search", ref: text, text, label: text, weight, ...(pinned ? { pinned } : {}) })
  const out = mergeRecommendations(
    [
      { signal: sig("green finance", 1.0), items: [paper("g1", "green finance one"), paper("g2", "green finance two")] },
      { signal: sig("learning analytics", 1.4, true), items: [paper("l1", "learning analytics one"), paper("l2", "learning analytics two"), paper("l3", "learning analytics three")] },
    ],
    {},
    4
  )
  assert.deepEqual(out.map((p) => p.key), ["l1", "l2", "l3", "g1"])
})

test("ghim tối đa hai nguồn, bỏ ghim thì có chỗ", () => {
  assert.equal(MAX_PINNED, 2)
  let list = updatePinned([], { id: "search:a b", label: "a b" }, true)!
  list = updatePinned(list, { id: "search:c d", label: "c d" }, true)!
  assert.equal(updatePinned(list, { id: "search:e f", label: "e f" }, true), null)
  assert.equal(updatePinned(list, { id: "search:a b", label: "a b" }, true)!.length, 2)
  assert.deepEqual(updatePinned(list, { id: "search:a b", label: "a b" }, false)!.map((x) => x.id), ["search:c d"])
})

test("đọc danh sách ghim từ cài đặt, bỏ dòng hỏng", () => {
  const list = pinnedSignals({ personalization: { pinnedSignals: [{ id: "search:a b", label: "a b" }, { id: "bậy", label: "x" }, null] } })
  assert.deepEqual(list, [{ id: "search:a b", label: "a b" }])
  assert.deepEqual(pinnedSignals(null), [])
})

test("bảng nguồn đánh dấu mục đã ghim, kể cả mục không còn tín hiệu để còn bỏ ghim được", () => {
  const rows = listSignals(input, [], [{ id: "search:green finance", label: "green finance" }, { id: "search:đã cũ", label: "đã cũ" }])
  assert.equal(rows.find((r) => r.id === "search:green finance")!.pinned, true)
  const gone = rows.find((r) => r.id === "search:đã cũ")!
  assert.deepEqual([gone.pinned, gone.used, gone.muted], [true, false, false])
  assert.equal(rows.find((r) => r.id === "writing:teacher burnout")!.pinned, false)
})
