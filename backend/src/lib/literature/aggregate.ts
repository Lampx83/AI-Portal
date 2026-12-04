/**
 * Tra cứu nhiều nguồn: dịch truy vấn → gọi song song các nguồn bật (có cache + mạch ngắt) → loại trùng → lọc → xếp hạng → phân trang.
 * Mỗi nguồn lấy tối đa PER_SOURCE_LIMIT kết quả (kho của hệ thống lấy nhiều hơn); phân trang diễn ra trên tập đã gộp (trang sau lấy từ cache nên không gọi lại nguồn).
 */
import { makeCacheKey, normalizeQueryForCache, pgCache, SEARCH_TTL_MS, type LitCache } from "./cache"
import { dedupePapers } from "./dedupe"
import { enabledSources } from "./disabled"
import { friendlyError } from "./http"
import { rankPapers } from "./rank"
import { ALL_SOURCES } from "./sources"
import { translateQuery } from "./translate"
import type { LitPaper, LitSource, SearchRequest, SearchResponse, SourceStatus } from "./types"

export const PER_SOURCE_LIMIT = 30
export const MAX_PAGE_SIZE = 50
export const EXPORT_LIMIT = 500

export interface AggregateDeps {
  sources?: LitSource[]
  cache?: LitCache
  translate?: (q: string) => Promise<string | null>
  currentYear?: number
}

function cap<T>(arr: T[], n: number): T[] {
  return arr.length > n ? arr.slice(0, n) : arr
}

/** Gọi một nguồn (qua cache); luôn trả trạng thái, không ném lỗi. */
export async function runSource(
  src: LitSource,
  query: string,
  filters: { yearFrom?: number; yearTo?: number; oaOnly?: boolean; altQuery?: string },
  cache: LitCache,
  bypassCache = false
): Promise<{ status: SourceStatus; papers: LitPaper[] }> {
  const base: Pick<SourceStatus, "source" | "label"> = { source: src.id, label: src.label }
  if (!src.isConfigured()) {
    if (src.requiresKey) return { status: { ...base, ok: false, count: 0, code: "needs_key", error: `${src.label}: cần khoá API (${src.settingKeys.join(", ")})` }, papers: [] }
    return { status: { ...base, ok: false, count: 0, code: "disabled", error: `${src.label}: chưa bật` }, papers: [] }
  }
  const limit = src.limit ?? PER_SOURCE_LIMIT
  const key = makeCacheKey("search", { source: src.id, q: normalizeQueryForCache(query), ...filters, limit })
  if (!bypassCache && !src.live) {
    const hit = await cache.get<{ papers: LitPaper[] }>(key)
    if (hit && Array.isArray(hit.papers)) return { status: { ...base, ok: true, count: hit.papers.length, cached: true }, papers: hit.papers }
  }
  const t0 = Date.now()
  try {
    const papers = cap(await src.search(query, { limit, ...filters }), limit)
    if (!src.live) await cache.set(key, "search", { source: src.id, q: normalizeQueryForCache(query), ...filters }, { papers }, SEARCH_TTL_MS)
    return { status: { ...base, ok: true, count: papers.length, ms: Date.now() - t0 }, papers }
  } catch (e) {
    const fe = friendlyError(src.label, e, src.settingKeys.length ? `Admin → Settings: ${src.settingKeys[0]}` : undefined)
    return { status: { ...base, ok: false, count: 0, code: fe.code, error: fe.message, ms: Date.now() - t0 }, papers: [] }
  }
}

export async function searchLiterature(req: SearchRequest, deps: AggregateDeps = {}): Promise<SearchResponse> {
  const cache = deps.cache ?? pgCache
  // Hệ thống không có kho bài báo thì không nhắc tới nguồn này.
  const all = enabledSources(deps.sources ?? ALL_SOURCES).filter((s) => s.id !== "store" || s.isConfigured())
  const wanted = req.sources && req.sources.length ? all.filter((s) => req.sources!.includes(s.id)) : all
  const pageSize = Math.min(Math.max(1, Math.floor(req.pageSize) || 20), MAX_PAGE_SIZE)
  const page = Math.max(1, Math.floor(req.page) || 1)
  const f = req.filters

  const translated = await (deps.translate ?? ((q: string) => translateQuery(q)))(req.query).catch(() => null)
  const searchQuery = translated ?? req.query
  const srcFilters = { yearFrom: f.yearFrom, yearTo: f.yearTo, oaOnly: f.oaOnly }

  // Kho của hệ thống và thư viện có nhiều tài liệu tiếng Việt nên nhận câu gốc; kho nhận thêm bản dịch.
  const settled = await Promise.allSettled(
    wanted.map((s) => {
      if (s.id === "store") return runSource(s, req.query, { ...srcFilters, ...(translated ? { altQuery: translated } : {}) }, cache)
      return runSource(s, s.id === "library" ? req.query : searchQuery, srcFilters, cache)
    })
  )
  const statuses: SourceStatus[] = []
  let pool: LitPaper[] = []
  settled.forEach((r, i) => {
    if (r.status === "fulfilled") {
      statuses.push(r.value.status)
      pool = pool.concat(r.value.papers)
    } else {
      statuses.push({ source: wanted[i].id, label: wanted[i].label, ok: false, count: 0, code: "network", error: `${wanted[i].label}: lỗi không xác định` })
    }
  })

  let merged = dedupePapers(pool)
  if (f.oaOnly) merged = merged.filter((p) => p.isOpenAccess)
  if (f.yearFrom || f.yearTo) merged = merged.filter((p) => p.year !== undefined && (!f.yearFrom || p.year >= f.yearFrom) && (!f.yearTo || p.year <= f.yearTo))
  if (f.types && f.types.length) merged = merged.filter((p) => f.types!.includes(p.type))

  const ranked = rankPapers(merged, {
    arm: req.arm,
    queries: translated ? [req.query, translated] : [req.query],
    stage: req.stage,
    personal: req.personal,
    targetVenue: req.targetVenue,
    currentYear: deps.currentYear,
  })

  const start = (page - 1) * pageSize
  return {
    items: req.everything ? ranked.slice(0, EXPORT_LIMIT) : ranked.slice(start, start + pageSize),
    total: ranked.length,
    page,
    pageSize,
    arm: req.arm,
    sourceStatus: statuses,
    ...(translated ? { translatedQuery: translated } : {}),
  }
}
