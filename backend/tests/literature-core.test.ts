import { test, beforeEach } from "node:test"
import assert from "node:assert/strict"
import { dedupePapers, sameWork } from "../src/lib/literature/dedupe"
import {
  bm25Scores,
  citationScore,
  rankPapers,
  recencyScore,
  stemmedTokens,
  STAGE_TYPE_WEIGHTS,
} from "../src/lib/literature/rank"
import {
  breakerSnapshot,
  parseRetryAfter,
  recordFailure,
  recordRateLimited,
  recordSuccess,
  resetBreakers,
  MAX_FAILURES,
} from "../src/lib/literature/circuit"
import { httpGetJson, resetHttpState, SourceError } from "../src/lib/literature/http"
import { makeCacheKey, memoryCache, normalizeQueryForCache, stableStringify } from "../src/lib/literature/cache"
import { searchLiterature } from "../src/lib/literature/aggregate"
import { cleanTranslation, looksVietnamese, translateQuery } from "../src/lib/literature/translate"
import { createLimiter } from "../src/lib/literature/ratelimit"
import { parseSearchBody } from "../src/routes/literature"
import { STAGE_IDS, type PersonalContext } from "../src/lib/personalization/types"
import type { LitPaper, LitSource } from "../src/lib/literature/types"

const NOW_YEAR = 2026

function paper(o: Partial<LitPaper> & { title: string }): LitPaper {
  return { key: o.key ?? `x:${o.title}`, authors: [], isOpenAccess: false, type: "empirical", sources: ["openalex"], ...o }
}

beforeEach(() => {
  resetBreakers()
  resetHttpState()
})

// ---------- dedupe ----------

test("dedupe: cùng DOI (khác nguồn, khác kiểu viết) được gộp, nguồn được liệt kê, metadata tốt nhất được giữ", () => {
  const a = paper({ title: "Learning analytics", doi: "10.1/x", sources: ["crossref"], citationCount: 5, key: "doi:10.1/x" })
  const b = paper({ title: "Learning Analytics", doi: "10.1/x", sources: ["openalex"], abstract: "Có abstract", isOpenAccess: true, oaUrl: "https://oa.test/x.pdf", citationCount: 40, key: "doi:10.1/x" })
  const out = dedupePapers([a, b])
  assert.equal(out.length, 1)
  assert.deepEqual([...out[0].sources].sort(), ["crossref", "openalex"])
  assert.equal(out[0].abstract, "Có abstract")
  assert.equal(out[0].isOpenAccess, true)
  assert.equal(out[0].citationCount, 40)
  assert.equal(out[0].oaUrl, "https://oa.test/x.pdf")
})

test("dedupe: preprint arXiv (không DOI) gộp với bản đã xuất bản theo tiêu đề + tác giả đầu + năm lệch ≤ 1", () => {
  const pre = paper({ title: "Exploring Student Expectations and Confidence in Learning Analytics", authors: ["Hayk Asatryan"], year: 2023, type: "preprint", sources: ["arxiv"], isOpenAccess: true, oaUrl: "https://arxiv.org/pdf/1" })
  const pub = paper({ title: "Exploring student expectations and confidence in learning analytics.", authors: ["Hayk Asatryan", "B"], year: 2024, doi: "10.1145/3636555.3636923", sources: ["crossref"], type: "empirical", venue: "LAK" })
  const out = dedupePapers([pre, pub])
  assert.equal(out.length, 1)
  assert.equal(out[0].doi, "10.1145/3636555.3636923")
  assert.equal(out[0].type, "empirical") // lấy loại bản đã xuất bản
  assert.equal(out[0].isOpenAccess, true)
  assert.equal(out[0].oaUrl, "https://arxiv.org/pdf/1")
})

test("dedupe: không gộp nhầm — khác DOI, khác tác giả đầu, năm cách xa, tiêu đề quá ngắn", () => {
  assert.equal(dedupePapers([paper({ title: "Same title but different DOI work", doi: "10.1/a" }), paper({ title: "Same title but different DOI work", doi: "10.1/b" })]).length, 2)
  assert.equal(dedupePapers([paper({ title: "A long enough shared title here", authors: ["Le An"], year: 2020 }), paper({ title: "A long enough shared title here", authors: ["Tran Binh"], year: 2020 })]).length, 2)
  assert.equal(dedupePapers([paper({ title: "A long enough shared title here", authors: ["Le An"], year: 2010 }), paper({ title: "A long enough shared title here", authors: ["Le An"], year: 2020 })]).length, 2)
  assert.equal(sameWork(paper({ title: "Introduction" }), paper({ title: "Introduction" })), false)
})

test("dedupe: giữ thứ tự xuất hiện đầu tiên của từng nhóm và chuỗi gộp bắc cầu (A~B theo DOI, B~C theo tiêu đề)", () => {
  const a = paper({ title: "Alpha beta gamma delta epsilon", doi: "10.1/z", key: "a" })
  const x = paper({ title: "Unrelated paper about something else", key: "x" })
  const c = paper({ title: "Alpha beta gamma delta epsilon", authors: ["Q"], key: "c" })
  const out = dedupePapers([a, x, c])
  assert.equal(out.length, 2)
  assert.equal(out[0].doi, "10.1/z")
  assert.equal(out[1].title, "Unrelated paper about something else")
})

// ---------- rank ----------

const REVIEW = paper({ key: "r", title: "A systematic review of learning analytics in higher education", type: "review", year: 2023, citationCount: 400, isOpenAccess: true, abstract: "We conduct a systematic review and meta-analysis of learning analytics.", authors: ["A B"] })
const METHOD = paper({ key: "m", title: "Development and validation of a scale for learning analytics acceptance", type: "method", year: 2022, citationCount: 30, abstract: "Scale development, questionnaire and measurement validation for learning analytics.", authors: ["C D"] })
const EMPIRICAL = paper({ key: "e", title: "Learning analytics and student outcomes: panel data evidence", type: "empirical", year: 2021, citationCount: 50, abstract: "We estimate a panel data regression with Hausman test in Stata on learning analytics.", authors: ["E F"] })
const PAPERS = [REVIEW, METHOD, EMPIRICAL]
const Q = ["learning analytics"]

function ctx(over: Partial<PersonalContext> = {}): PersonalContext {
  return { userId: "u", role: "student", interests: [], projectKeywords: [], languages: [], experience: {}, ...over }
}

test("rank/control: chỉ liên quan văn bản + độ mới — không dùng giai đoạn/hồ sơ dù được truyền vào", () => {
  const withCtx = rankPapers(PAPERS, { arm: "control", queries: Q, stage: "design", personal: ctx({ interests: [{ key: "scale", label: "scale development", weight: 1, source: "declared" }] }), currentYear: NOW_YEAR })
  const without = rankPapers(PAPERS, { arm: "control", queries: Q, currentYear: NOW_YEAR })
  assert.deepEqual(withCtx.map((p) => [p.key, p.score]), without.map((p) => [p.key, p.score]))
  for (const p of withCtx) assert.ok(!p.reasons.some((r) => /giai đoạn|sở thích|từ khoá dự án/i.test(r)), p.reasons.join("|"))
})

test("rank/personalized theo giai đoạn: review ưu tiên bài tổng quan; design ưu tiên bài thang đo; analyze ưu tiên bài phương pháp phân tích", () => {
  const top = (stage: (typeof STAGE_IDS)[number]) => rankPapers(PAPERS, { arm: "personalized", queries: Q, stage, personal: ctx(), currentYear: NOW_YEAR })[0]
  assert.equal(top("review").key, "r")
  assert.equal(top("design").key, "m")
  const analyze = rankPapers(PAPERS, { arm: "personalized", queries: Q, stage: "analyze", personal: ctx(), currentYear: NOW_YEAR })
  const idx = (k: string) => analyze.findIndex((p) => p.key === k)
  assert.ok(idx("e") < idx("r"), "bài có phương pháp phân tích phải trên bài tổng quan ở giai đoạn Phân tích")
  const reasons = rankPapers(PAPERS, { arm: "personalized", queries: Q, stage: "review", personal: ctx(), currentYear: NOW_YEAR })[0].reasons
  assert.ok(reasons.some((r) => r.startsWith("Bài tổng quan") && r.includes("giai đoạn Tổng quan")), reasons.join("|"))
})

test("rank/personalized: bảng trọng số giai đoạn có đủ 6 giai đoạn", () => {
  assert.deepEqual(Object.keys(STAGE_TYPE_WEIGHTS).sort(), [...STAGE_IDS].sort())
})

test("rank/personalized: khớp sở thích và từ khoá dự án đẩy bài lên và có lý do", () => {
  const base = rankPapers(PAPERS, { arm: "personalized", queries: Q, personal: ctx(), currentYear: NOW_YEAR })
  const boosted = rankPapers(PAPERS, {
    arm: "personalized",
    queries: Q,
    personal: ctx({ interests: [{ key: "hausman test", label: "Hausman test", weight: 1, source: "declared" }], projectKeywords: ["panel data"] }),
    currentYear: NOW_YEAR,
  })
  const eBase = base.find((p) => p.key === "e")!
  const eBoost = boosted.find((p) => p.key === "e")!
  assert.ok(eBoost.score > eBase.score)
  assert.ok(eBoost.reasons.some((r) => r.startsWith("Khớp sở thích: Hausman test")))
  assert.ok(eBoost.reasons.some((r) => r.startsWith("Khớp từ khoá dự án: panel data")))
  assert.equal(boosted.find((p) => p.key === "r")!.reasons.some((r) => r.startsWith("Khớp sở thích")), false)
})

test("rank/personalized: ngôn ngữ ưu tiên cộng điểm và có lý do; người mới được ưu tiên bài tổng quan", () => {
  const vi = paper({ key: "vi", title: "Learning analytics trong giáo dục đại học", language: "vi", year: 2022 })
  const en = paper({ key: "en", title: "Learning analytics trong education higher", language: "en", year: 2022 })
  const none = rankPapers([en, vi], { arm: "personalized", queries: ["learning analytics"], personal: ctx(), currentYear: NOW_YEAR })
  const pref = rankPapers([en, vi], { arm: "personalized", queries: ["learning analytics"], personal: ctx({ languages: ["vi", "en"] }), currentYear: NOW_YEAR })
  const sc = (r: typeof none, k: string) => r.find((p) => p.key === k)!.score
  assert.ok(Math.abs(sc(pref, "vi") - sc(none, "vi") - 0.08) < 1e-3)
  assert.ok(Math.abs(sc(pref, "en") - sc(none, "en") - 0.04) < 1e-3)
  assert.ok(pref.find((p) => p.key === "vi")!.reasons.some((x) => x.startsWith("Ngôn ngữ ưu tiên")))
  const newbie = rankPapers(PAPERS, { arm: "personalized", queries: Q, personal: ctx({ experience: { researchExperience: "none" } }), currentYear: NOW_YEAR })
  assert.ok(newbie.find((p) => p.key === "r")!.reasons.includes("Dễ tiếp cận cho người mới bắt đầu"))
})

test("rank/personalized: giai đoạn Công bố thưởng bài đăng trên tạp chí mục tiêu", () => {
  const a = paper({ key: "a", title: "Learning analytics case", venue: "Computers & Education", year: 2022, abstract: "learning analytics" })
  const b = paper({ key: "b", title: "Learning analytics case study", venue: "Other Journal", year: 2022, abstract: "learning analytics" })
  const r = rankPapers([b, a], { arm: "personalized", queries: Q, stage: "publish", targetVenue: "Computers and Education", personal: ctx(), currentYear: NOW_YEAR })
  assert.equal(r[0].key, "a")
  assert.ok(r[0].reasons.some((x) => x.startsWith("Đăng trên tạp chí mục tiêu")))
})

test("rank: sắp xếp ổn định (hoà điểm → khoá), danh sách rỗng và truy vấn rỗng không lỗi", () => {
  assert.deepEqual(rankPapers([], { arm: "personalized", queries: Q }), [])
  const two = [paper({ key: "b", title: "same words here" }), paper({ key: "a", title: "same words here" })]
  assert.deepEqual(rankPapers(two, { arm: "control", queries: [""], currentYear: NOW_YEAR }).map((p) => p.key), ["a", "b"])
})

test("rank: BM25 ưu tiên tài liệu khớp tiêu đề, độ mới/trích dẫn đúng thang", () => {
  const docs = [
    { title: stemmedTokens("learning analytics"), body: [] },
    { title: stemmedTokens("cooking recipes"), body: stemmedTokens("learning analytics once") },
    { title: stemmedTokens("cooking recipes"), body: [] },
  ]
  const s = bm25Scores(stemmedTokens("learning analytics"), docs)
  assert.ok(s[0] > s[1] && s[1] > s[2] && s[2] === 0)
  assert.ok(recencyScore(2026, 2026) > recencyScore(2016, 2026))
  assert.equal(citationScore(0), 0)
  assert.ok(citationScore(1000) > citationScore(10) && citationScore(1e9) <= 1)
})

// ---------- mạch ngắt + HTTP ----------

test("mạch ngắt: 429 mở mạch theo Retry-After, thành công đóng lại; lỗi liên tiếp mở mạch ngắn", () => {
  const t0 = 1_000_000
  recordRateLimited("core", 90_000, t0)
  assert.equal(breakerSnapshot("core", t0 + 1000).open, true)
  assert.equal(breakerSnapshot("core", t0 + 91_000).open, false)
  recordRateLimited("core", 99 * 60_000, t0)
  assert.ok(breakerSnapshot("core", t0).retryInMs <= 10 * 60_000) // trần 10 phút
  recordSuccess("core")
  assert.equal(breakerSnapshot("core", t0).open, false)
  for (let i = 0; i < MAX_FAILURES; i++) recordFailure("arxiv", t0)
  assert.equal(breakerSnapshot("arxiv", t0 + 1).open, true)
  assert.equal(parseRetryAfter("30"), 30_000)
  assert.equal(parseRetryAfter("Thu, 01 Jan 1970 00:00:10 GMT", 0), 10_000)
  assert.equal(parseRetryAfter("abc"), undefined)
})

function fakeResponse(status: number, body = "{}", headers: Record<string, string> = {}): Response {
  return new Response(body, { status, headers })
}

test("httpGetJson: 429 → SourceError rate_limited + mở mạch; lần gọi sau bị chặn KHÔNG chạm mạng", async () => {
  let calls = 0
  const fetchFn = (async () => {
    calls++
    return fakeResponse(429, "{}", { "retry-after": "120" })
  }) as unknown as typeof fetch
  await assert.rejects(httpGetJson("core", "https://api.example.test/x?api_key=SECRET", {}, { fetchFn }), (e: any) => e instanceof SourceError && e.code === "rate_limited" && !String(e.message).includes("SECRET"))
  await assert.rejects(httpGetJson("core", "https://api.example.test/x", {}, { fetchFn }), (e: any) => e.code === "circuit_open")
  assert.equal(calls, 1)
})

test("httpGetJson: 401 → needs_key; 500 → http; JSON hỏng → parse; thành công trả dữ liệu; timeout → timeout", async () => {
  const mk = (r: () => Response | Promise<Response>) => ((async () => r()) as unknown as typeof fetch)
  await assert.rejects(httpGetJson("semanticscholar", "https://x.test/", {}, { fetchFn: mk(() => fakeResponse(403)) }), (e: any) => e.code === "needs_key")
  resetBreakers()
  await assert.rejects(httpGetJson("crossref", "https://x.test/", {}, { fetchFn: mk(() => fakeResponse(500)) }), (e: any) => e.code === "http" && e.status === 500)
  resetBreakers()
  await assert.rejects(httpGetJson("crossref", "https://x.test/", {}, { fetchFn: mk(() => fakeResponse(200, "<html>")) }), (e: any) => e.code === "parse")
  resetBreakers()
  assert.deepEqual(await httpGetJson("crossref", "https://x.test/", {}, { fetchFn: mk(() => fakeResponse(200, '{"a":1}')) }), { a: 1 })
  const hang = ((_u: string, init: RequestInit) => new Promise((_res, rej) => init.signal!.addEventListener("abort", () => rej(Object.assign(new Error("a"), { name: "AbortError" }))))) as unknown as typeof fetch
  await assert.rejects(httpGetJson("crossref", "https://x.test/", { timeoutMs: 20 }, { fetchFn: hang }), (e: any) => e.code === "timeout")
})

// ---------- cache ----------

test("khoá cache ổn định: bất biến theo thứ tự khoá, chữ hoa/thường và khoảng trắng của truy vấn", () => {
  assert.equal(stableStringify({ b: 1, a: [2, { d: 1, c: undefined }] }), '{"a":[2,{"d":1}],"b":1}')
  const k1 = makeCacheKey("search", { source: "openalex", q: normalizeQueryForCache("  Learning   Analytics "), oaOnly: true })
  const k2 = makeCacheKey("search", { oaOnly: true, q: normalizeQueryForCache("learning analytics"), source: "openalex" })
  assert.equal(k1, k2)
  assert.notEqual(k1, makeCacheKey("search", { source: "crossref", q: "learning analytics", oaOnly: true }))
  assert.notEqual(k1, makeCacheKey("search", { source: "openalex", q: "learning analytics", oaOnly: false }))
  assert.match(k1, /^search:[0-9a-f]{64}$/)
})

// ---------- dịch truy vấn ----------

test("translate: nhận diện tiếng Việt (có dấu / không dấu), làm sạch đầu ra LLM", () => {
  assert.equal(looksVietnamese("ảnh hưởng của AI đến học tập"), true)
  assert.equal(looksVietnamese("anh huong cua mang xa hoi"), true)
  assert.equal(looksVietnamese("learning analytics"), false)
  assert.equal(cleanTranslation('Keywords: "artificial intelligence, student learning"\nGhi chú', "ảnh hưởng của AI"), "artificial intelligence, student learning")
  assert.equal(cleanTranslation("<think>x</think>ai impact on learning", "tác động"), "ai impact on learning")
  assert.equal(cleanTranslation("vẫn còn tiếng Việt", "tác động"), null)
  assert.equal(cleanTranslation("", "x"), null)
})

test("translate: dùng LLM một lần rồi cache; không có LLM / lỗi → null; truy vấn tiếng Anh không gọi LLM", async () => {
  const cache = memoryCache()
  let calls = 0
  const complete = async () => (calls++, "artificial intelligence student learning")
  assert.equal(await translateQuery("ảnh hưởng của trí tuệ nhân tạo đến học tập", { complete, cache }), "artificial intelligence student learning")
  assert.equal(await translateQuery("ảnh hưởng của trí tuệ nhân tạo đến học tập", { complete, cache }), "artificial intelligence student learning")
  assert.equal(calls, 1)
  assert.equal(await translateQuery("learning analytics", { complete, cache }), null)
  assert.equal(calls, 1)
  assert.equal(await translateQuery("tác động của AI", { complete: async () => null, cache: memoryCache() }), null)
  assert.equal(await translateQuery("tác động của AI", { complete: async () => { throw new Error("x") }, cache: memoryCache() }), null)
})

// ---------- tổng hợp nhiều nguồn ----------

function fakeSource(id: LitSource["id"], papers: LitPaper[] | Error, opts: Partial<LitSource> = {}): LitSource & { calls: number } {
  const s = {
    id,
    label: id,
    requiresKey: false,
    settingKeys: [],
    isConfigured: () => true,
    calls: 0,
    async search() {
      s.calls++
      if (papers instanceof Error) throw papers
      return papers
    },
    ...opts,
  }
  return s as LitSource & { calls: number }
}

test("aggregate: gộp + loại trùng + trạng thái từng nguồn (lỗi một nguồn không làm hỏng cả lượt) + cache + phân trang", async () => {
  const cache = memoryCache()
  const s1 = fakeSource("openalex", [paper({ key: "doi:10.1/a", doi: "10.1/a", title: "Learning analytics overview", year: 2024, sources: ["openalex"] }), paper({ key: "k2", title: "Learning analytics dashboards", year: 2020 })])
  const s2 = fakeSource("crossref", [paper({ key: "doi:10.1/a", doi: "10.1/a", title: "Learning analytics overview", year: 2024, abstract: "abs", isOpenAccess: true, sources: ["crossref"] })])
  const s3 = fakeSource("arxiv", new SourceError("rate_limited", "x", 429))
  const s4 = fakeSource("core", [], { requiresKey: true, isConfigured: () => false, settingKeys: ["CORE_API_KEY"] })
  const s5 = fakeSource("library", [], { isConfigured: () => false })
  const req = { query: "learning analytics", filters: {}, page: 1, pageSize: 1, arm: "control" as const }
  const deps = { sources: [s1, s2, s3, s4, s5], cache, translate: async () => null, currentYear: NOW_YEAR }
  const out = await searchLiterature(req, deps)
  assert.equal(out.total, 2)
  assert.equal(out.items.length, 1)
  assert.deepEqual(new Set(out.items[0].sources), new Set(["openalex", "crossref"]))
  const st = Object.fromEntries(out.sourceStatus.map((x) => [x.source, x]))
  assert.equal(st.openalex.ok, true)
  assert.equal(st.arxiv.ok, false)
  assert.equal(st.arxiv.code, "rate_limited")
  assert.equal(st.core.code, "needs_key")
  assert.match(st.core.error!, /CORE_API_KEY/)
  assert.equal(st.library.code, "disabled")
  // trang 2 lấy từ cache: các nguồn thành công không bị gọi lại
  const p2 = await searchLiterature({ ...req, page: 2 }, deps)
  assert.equal(p2.items.length, 1)
  assert.equal(s1.calls, 1)
  assert.equal(s2.calls, 1)
  assert.equal(p2.sourceStatus.find((x) => x.source === "openalex")!.cached, true)
})

test("aggregate: bộ lọc OA/năm/loại áp dụng SAU khi gộp (OA của nguồn khác vẫn được tính)", async () => {
  const a = paper({ key: "doi:10.1/a", doi: "10.1/a", title: "Learning analytics survey of dashboards", year: 2020, type: "review", sources: ["openalex"] })
  const aOa = { ...a, isOpenAccess: true, sources: ["crossref" as const] }
  const b = paper({ key: "b", title: "Learning analytics old paper about dashboards", year: 2005, type: "empirical" })
  const src1 = fakeSource("openalex", [a, b])
  const src2 = fakeSource("crossref", [aOa])
  const base = { query: "learning analytics", page: 1, pageSize: 20, arm: "control" as const }
  const deps = { sources: [src1, src2], cache: memoryCache(), translate: async () => null }
  assert.equal((await searchLiterature({ ...base, filters: { oaOnly: true } }, deps)).total, 1)
  assert.equal((await searchLiterature({ ...base, filters: { yearFrom: 2010 } }, deps)).total, 1)
  assert.equal((await searchLiterature({ ...base, filters: { types: ["empirical"] } }, deps)).total, 1)
  assert.equal((await searchLiterature({ ...base, filters: {} }, deps)).total, 2)
})

test("aggregate: truy vấn tiếng Việt được dịch cho các nguồn quốc tế, nguồn thư viện nhận truy vấn gốc", async () => {
  const seen: Record<string, string> = {}
  const mk = (id: LitSource["id"]) => fakeSource(id, [], { async search(q: string) { seen[id] = q; return [] } })
  const out = await searchLiterature(
    { query: "ảnh hưởng của AI", filters: {}, page: 1, pageSize: 10, arm: "personalized" },
    { sources: [mk("openalex"), mk("library")], cache: memoryCache(), translate: async () => "impact of ai" }
  )
  assert.equal(out.translatedQuery, "impact of ai")
  assert.equal(seen.openalex, "impact of ai")
  assert.equal(seen.library, "ảnh hưởng của AI")
})

test("aggregate: chọn nguồn con và giới hạn pageSize", async () => {
  const s1 = fakeSource("openalex", [paper({ title: "Learning analytics alpha", key: "1" })])
  const s2 = fakeSource("crossref", [paper({ title: "Learning analytics beta", key: "2" })])
  const out = await searchLiterature({ query: "learning analytics", filters: {}, sources: ["crossref"], page: 1, pageSize: 9999, arm: "control" }, { sources: [s1, s2], cache: memoryCache(), translate: async () => null })
  assert.equal(s1.calls, 0)
  assert.equal(out.sourceStatus.length, 1)
  assert.equal(out.pageSize, 50)
})

// ---------- route: kiểm tra đầu vào + giới hạn tốc độ ----------

test("parseSearchBody: kiểm tra độ dài, năm, loại, nguồn, projectId; chuẩn hoá khoảng trắng", () => {
  const ok = parseSearchBody({ query: "  learning   analytics ", yearFrom: "2015", yearTo: 2020, types: ["review", "bad"], sources: ["openalex", "nope"], oaOnly: true, stage: "review", page: 2, pageSize: 10 })
  assert.ok(!("error" in ok))
  if (!("error" in ok)) {
    assert.equal(ok.query, "learning analytics")
    assert.deepEqual(ok.filters, { oaOnly: true, yearFrom: 2015, yearTo: 2020, types: ["review"] })
    assert.deepEqual(ok.sources, ["openalex"])
    assert.equal(ok.stage, "review")
    assert.equal(ok.page, 2)
  }
  assert.ok("error" in parseSearchBody({ query: "a" }))
  assert.ok("error" in parseSearchBody({ query: "x".repeat(301) }))
  assert.ok("error" in parseSearchBody({ query: "ok query", yearFrom: 2020, yearTo: 2010 }))
  assert.ok("error" in parseSearchBody({ query: "ok query", projectId: "../../etc" }))
  assert.ok("error" in parseSearchBody({ query: "bad\u0000query" }))
  assert.ok("error" in parseSearchBody(null))
})

test("giới hạn tốc độ theo người: 20 lượt/phút, người khác không bị ảnh hưởng, hết cửa sổ thì mở lại", () => {
  const l = createLimiter(20, 60_000)
  for (let i = 0; i < 20; i++) assert.equal(l.take("u1", 1000), true)
  assert.equal(l.take("u1", 1000), false)
  assert.equal(l.take("u2", 1000), true)
  assert.equal(l.take("u1", 61_001), true)
})
