/** Kho bài báo của chính hệ thống là một nguồn trong ô tìm chung (lib/literature/sources/store.ts). */
import { test, afterEach } from "node:test"
import assert from "node:assert/strict"
import { browseStore, buildStoreUrl, parseStore, storeSource } from "../src/lib/literature/sources/store"
import { setLocalPaperStore } from "../src/lib/literature/local-store"
import { ALL_SOURCES } from "../src/lib/literature/sources"
import { searchLiterature } from "../src/lib/literature/aggregate"
import { dedupePapers } from "../src/lib/literature/dedupe"
import { rankPapers } from "../src/lib/literature/rank"
import { buildPaper } from "../src/lib/literature/sources/util"
import { parseSearchBody } from "../src/routes/literature"
import { setSettingsCache } from "../src/lib/settings"
import { getAllowedKeys } from "../src/lib/runtime-config"
import { LIT_SOURCE_IDS, type LitPaper, type LitSource, type SourceSearchOptions } from "../src/lib/literature/types"
import type { LitCache } from "../src/lib/literature/cache"

const BASE = "http://store.test/api/papers"
const realFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = realFetch
  setLocalPaperStore("")
  setSettingsCache({ LITERATURE_STORE_URL: "", LITERATURE_STORE_LABEL: "" })
})

const row = (stt: number, title: string, authors: string | null = "Nguyễn Văn An; Trần Thị Bình", year = 2024, extra: object = {}) => ({
  stt,
  title,
  authors,
  year,
  file_pdf: "Hoi thao/2024/ky-yeu.pdf",
  authors_missing: false,
  ...extra,
})

function stubStore(byQuery: Record<string, unknown[]>, total?: number) {
  const calls: URL[] = []
  globalThis.fetch = (async (input: unknown) => {
    const u = new URL(String(input))
    calls.push(u)
    const data = byQuery[u.searchParams.get("q") ?? ""] ?? []
    return new Response(JSON.stringify({ success: true, data, pagination: { total_items: total ?? data.length } }), { status: 200 })
  }) as typeof fetch
  return calls
}

test("đọc dòng của kho: tách tác giả, giữ số thứ tự để mở chi tiết, bỏ tác giả rác", () => {
  const [a, b] = parseStore({ data: [row(7, "Chuyển đổi số và hiệu quả doanh nghiệp"), row(8, "Kế toán quản trị tại Việt Nam", "Administrator", 2019, { authors_missing: true })] })
  assert.equal(a.title, "Chuyển đổi số và hiệu quả doanh nghiệp")
  assert.deepEqual(a.authors, ["Nguyễn Văn An", "Trần Thị Bình"])
  assert.equal(a.year, 2024)
  assert.equal(a.key, "store:7")
  assert.equal(a.storeId, "7")
  assert.deepEqual(a.sources, ["store"])
  assert.equal(a.url, undefined, "đường dẫn tệp trong kho không phải địa chỉ web")
  assert.deepEqual(b.authors, [])
  assert.deepEqual(parseStore(null), [])
  assert.deepEqual(parseStore({ data: "x" }), [])
})

test("kho không có tóm tắt nên không đoán bài là «thực nghiệm»; chỉ nhận loại khi tiêu đề nói rõ", () => {
  const [plain, review] = parseStore({ data: [row(1, "Nâng cao vị thế của Việt Nam trong chuỗi cung ứng"), row(2, "Tổng quan về chuyển đổi số trong giáo dục")] })
  assert.deepEqual([plain.type, plain.typeInferred], ["other", undefined])
  assert.deepEqual([review.type, review.typeInferred], ["review", true])
})

test("địa chỉ gọi kho: có câu tìm thì xếp theo liên quan, không có thì bài mới nhất trước", () => {
  const u = new URL(buildStoreUrl(BASE, "thuế & kiểm toán", { pageSize: 50, yearFrom: 2020, yearTo: 2024 }))
  assert.deepEqual(
    ["q", "page", "page_size", "sort_by", "year_from", "year_to"].map((k) => u.searchParams.get(k)),
    ["thuế & kiểm toán", "1", "50", "relevance", "2020", "2024"]
  )
  const latest = new URL(buildStoreUrl(BASE, "", { page: 3, pageSize: 20 }))
  assert.deepEqual([latest.searchParams.get("q"), latest.searchParams.get("page"), latest.searchParams.get("sort_by"), latest.searchParams.get("sort_order")], [null, "3", "year", "desc"])
})

test("kho bật sẵn khi hệ thống có công cụ bài báo; quản trị viên đổi được địa chỉ và tên hiển thị", () => {
  assert.equal(storeSource.isConfigured(), false)
  assert.equal(storeSource.label, "Kho bài báo")
  setLocalPaperStore(BASE)
  assert.equal(storeSource.isConfigured(), true)
  setLocalPaperStore("")
  setSettingsCache({ LITERATURE_STORE_URL: "https://kho.example/api/papers", LITERATURE_STORE_LABEL: "Kho ABC" })
  assert.equal(storeSource.isConfigured(), true)
  assert.equal(storeSource.label, "Kho ABC")
  assert.ok(getAllowedKeys().has("LITERATURE_STORE_URL"))
  assert.ok(getAllowedKeys().has("LITERATURE_STORE_LABEL"))
})

test("tìm trong kho bằng cả câu gốc lẫn bản dịch, không lặp bài", async () => {
  setLocalPaperStore(BASE)
  const calls = stubStore({ "chuyển đổi số": [row(1, "Chuyển đổi số trong ngân hàng")], "digital transformation": [row(1, "Chuyển đổi số trong ngân hàng"), row(2, "Digital transformation of SMEs")] })
  const out = await storeSource.search("chuyển đổi số", { limit: 100, altQuery: "digital transformation" })
  assert.deepEqual(out.map((p) => p.storeId), ["1", "2"])
  assert.equal(calls.length, 2)
})

test("xem kho khi chưa tìm: có phân trang và tổng số bài", async () => {
  setLocalPaperStore(BASE)
  const calls = stubStore({ "": [row(9, "Bài mới nhất trong kho", "An", 2026)] }, 8945)
  const r = await browseStore(2, 20)
  assert.equal(r.total, 8945)
  assert.deepEqual([r.page, r.pageSize, r.items.length], [2, 20, 1])
  assert.equal(calls[0].searchParams.get("page"), "2")
})

test("ô tìm chung gồm kho: kho nhận câu gốc kèm bản dịch, lấy nhiều bài hơn, luôn đọc mới", async () => {
  assert.ok(LIT_SOURCE_IDS.includes("store"))
  assert.equal(ALL_SOURCES[0].id, "store", "kho của hệ thống đứng đầu")
  const seen: { q: string; opts: SourceSearchOptions }[] = []
  const spy: LitSource = {
    ...storeSource,
    label: "Kho",
    isConfigured: () => true,
    search: async (q, opts) => {
      seen.push({ q, opts })
      return []
    },
  }
  let cacheWrites = 0
  const cache: LitCache = { get: async () => null, set: async () => void cacheWrites++ }
  await searchLiterature({ query: "thuế", filters: {}, page: 1, pageSize: 10, arm: "control" }, { sources: [spy], cache, translate: async () => "tax" })
  assert.equal(seen[0].q, "thuế")
  assert.equal(seen[0].opts.altQuery, "tax")
  assert.equal(seen[0].opts.limit, 100)
  assert.equal(cacheWrites, 0, "bài vừa thêm vào kho phải tìm thấy ngay")
})

test("bài trùng giữa kho và nguồn ngoài gộp làm một, vẫn mở được chi tiết trong kho", () => {
  const inStore = parseStore({ data: [row(5, "Digital transformation and firm performance in Vietnam", "An Nguyen", 2023)] })[0]
  const outside = buildPaper({ source: "crossref", doi: "10.1000/x1", title: "Digital transformation and firm performance in Vietnam", authors: ["An Nguyen"], year: 2023, abstract: "Abstract." })!
  const [m] = dedupePapers([outside, inStore])
  assert.equal(m.storeId, "5")
  assert.ok(m.sources.includes("store") && m.sources.includes("crossref"))
})

test("bài trong kho được nâng nhẹ để không chìm dưới nguồn ngoài, ở cả hai nhánh thử nghiệm", async () => {
  const mk = (source: "store" | "openalex", id: string): LitPaper => buildPaper({ source, id, title: "Audit quality in emerging markets", authors: [id], year: 2022 })!
  for (const arm of ["control", "personalized"] as const) {
    const ranked = rankPapers([mk("openalex", "a"), mk("store", "b")], { arm, queries: ["audit quality"], currentYear: 2026 })
    assert.equal(ranked[0].sources[0], "store", arm)
  }
  const [far] = rankPapers([mk("openalex", "a"), buildPaper({ source: "store", id: "c", title: "Du lịch sinh thái", year: 2022 })!], { arm: "control", queries: ["audit quality"], currentYear: 2026 })
  assert.equal(far.sources[0], "openalex", "bài không liên quan thì không vượt lên chỉ vì nằm trong kho")
})

test("yêu cầu tìm chọn đủ mọi nguồn, kể cả kho", () => {
  const p = parseSearchBody({ query: "audit", sources: [...LIT_SOURCE_IDS] })
  assert.ok(!("error" in p))
  assert.equal((p as { sources?: string[] }).sources?.length, LIT_SOURCE_IDS.length)
})
