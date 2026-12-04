/** Chuyển toàn bộ kết quả tìm sang công cụ trắc lượng thư mục (frontend/lib/bibliomap-handoff.ts). */
import { test } from "node:test"
import assert from "node:assert/strict"
import { EXPORT_LIMIT, searchLiterature } from "../src/lib/literature/aggregate"
import { memoryCache } from "../src/lib/literature/cache"
import { dedupePapers } from "../src/lib/literature/dedupe"
import { buildOpenAlexUrl, parseOpenAlex } from "../src/lib/literature/sources/openalex"
import { buildPaper } from "../src/lib/literature/sources/util"
import type { LitSource } from "../src/lib/literature/types"
import { BIBLIOMAP_IMPORT_KEY, buildBibliomapImport } from "../../frontend/lib/bibliomap-handoff"

const many = (n: number): LitSource => ({
  id: "openalex",
  label: "OpenAlex",
  requiresKey: false,
  settingKeys: [],
  limit: n,
  isConfigured: () => true,
  search: async () => Array.from({ length: n }, (_, i) => buildPaper({ source: "openalex", id: `W${i}`, title: `Tourism loyalty study number ${i} of the series`, year: 2020 })!),
})

test("lấy trọn kết quả để phân tích, không chỉ một trang, nhưng có trần", async () => {
  const ask = { query: "tourism loyalty", filters: {}, page: 1, pageSize: 20, arm: "control" as const }
  const page = await searchLiterature(ask, { sources: [many(130)], cache: memoryCache(), translate: async () => null })
  assert.equal(page.items.length, 20)
  const all = await searchLiterature({ ...ask, everything: true }, { sources: [many(130)], cache: memoryCache(), translate: async () => null })
  assert.equal(all.items.length, 130)
  const capped = await searchLiterature({ ...ask, everything: true }, { sources: [many(EXPORT_LIMIT + 40)], cache: memoryCache(), translate: async () => null })
  assert.equal(capped.items.length, EXPORT_LIMIT)
})

test("OpenAlex cho từ khoá chỉ mục để vẽ được bản đồ từ khoá; gộp bài trùng không làm mất", () => {
  assert.ok(new URL(buildOpenAlexUrl("x", { limit: 5 })).searchParams.get("select")!.split(",").includes("keywords"))
  const [p] = parseOpenAlex({ results: [{ id: "https://openalex.org/W1", display_name: "Destination loyalty of tourists in Vietnam", doi: "10.1/a", keywords: [{ display_name: "tourist loyalty" }, { display_name: "destination image" }, {}] }] })
  assert.deepEqual(p.keywords, ["tourist loyalty", "destination image"])
  const other = buildPaper({ source: "crossref", doi: "10.1/a", title: "Destination loyalty of tourists in Vietnam", abstract: "Long abstract.", authors: ["A"], year: 2020 })!
  assert.deepEqual(dedupePapers([other, p])[0].keywords, ["tourist loyalty", "destination image"])
})

test("gói gửi sang BiblioMap: đủ trường phân tích, tên dự án theo câu tìm, bỏ bài không có tiêu đề", () => {
  const pack = buildBibliomapImport(
    "  chuyển đổi số trong giáo dục đại học ",
    [
      { title: "Bài A", authors: ["An", "Bình"], year: 2024, venue: "Tạp chí X", doi: "10.1/a", abstract: "Tóm tắt", keywords: ["số hoá"], citationCount: 7, sources: ["openalex", "crossref"] },
      { title: "Bài B", authors: [], sources: ["store"] },
      { title: "  ", authors: [], sources: ["core"] },
    ],
    (id) => ({ openalex: "OpenAlex", crossref: "Crossref", store: "Kho" })[id as "store"] ?? id,
    "2026-12-04T15:00:00.000Z"
  )
  assert.equal(BIBLIOMAP_IMPORT_KEY, "portal:bibliomap-import")
  assert.deepEqual([pack.v, pack.name, pack.topic, pack.createdAt], [1, "chuyển đổi số trong giáo dục đại học", "chuyển đổi số trong giáo dục đại học", "2026-12-04T15:00:00.000Z"])
  assert.equal(pack.papers.length, 2)
  assert.deepEqual(pack.papers[0], { title: "Bài A", authors: ["An", "Bình"], year: 2024, journal: "Tạp chí X", doi: "10.1/a", abstract: "Tóm tắt", indexKeywords: ["số hoá"], citations: 7, source: "OpenAlex, Crossref" })
  assert.deepEqual(pack.papers[1], { title: "Bài B", authors: [], year: 0, indexKeywords: [], citations: 0, source: "Kho" })
})
