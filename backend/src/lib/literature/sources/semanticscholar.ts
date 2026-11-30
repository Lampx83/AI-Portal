/**
 * Semantic Scholar Graph API — https://api.semanticscholar.org/api-docs/graph
 * CHƯA kiểm chứng bằng khoá thật: viết theo tài liệu công khai (không khoá thì nguồn trả 429, nên không gọi khi thiếu SEMANTIC_SCHOLAR_API_KEY).
 * Khoá gửi qua header `x-api-key`.
 */
import { getSetting } from "../../settings"
import { httpGetJson } from "../http"
import type { LitPaper, LitSource, SourceSearchOptions } from "../types"
import { buildPaper } from "./util"

const FIELDS = "title,abstract,year,venue,authors,externalIds,citationCount,isOpenAccess,openAccessPdf,publicationTypes,url"

export function buildSemanticScholarUrl(query: string, opts: SourceSearchOptions): string {
  const u = new URL("https://api.semanticscholar.org/graph/v1/paper/search")
  u.searchParams.set("query", query)
  u.searchParams.set("limit", String(Math.min(Math.max(opts.limit, 1), 100)))
  u.searchParams.set("fields", FIELDS)
  if (opts.yearFrom || opts.yearTo) u.searchParams.set("year", `${opts.yearFrom ?? ""}-${opts.yearTo ?? ""}`)
  let s = u.toString()
  if (opts.oaOnly) s += "&openAccessPdf" // cờ không giá trị theo tài liệu
  return s
}

export function parseSemanticScholar(json: unknown): LitPaper[] {
  const data = (json as { data?: unknown[] } | null)?.data
  if (!Array.isArray(data)) return []
  const out: LitPaper[] = []
  for (const raw of data) {
    const r = raw as Record<string, any>
    const types: string[] = Array.isArray(r.publicationTypes) ? r.publicationTypes : []
    const venue = typeof r.venue === "string" ? r.venue : ""
    const oaPdf = r.openAccessPdf?.url
    const p = buildPaper({
      source: "semanticscholar",
      id: r.paperId,
      doi: r.externalIds?.DOI,
      title: r.title,
      authors: Array.isArray(r.authors) ? r.authors.map((a: any) => a?.name) : [],
      year: r.year,
      venue,
      abstract: r.abstract,
      citationCount: r.citationCount,
      isOpenAccess: r.isOpenAccess === true || !!oaPdf,
      oaUrl: oaPdf,
      url: r.url,
      knownType: types.includes("Review") ? "review" : undefined,
      isPreprint: /^arxiv/i.test(venue) && !r.externalIds?.DOI,
      isBook: types.includes("Book") || types.includes("BookSection"),
    })
    if (p) out.push(p)
  }
  return out
}

export const semanticScholarSource: LitSource = {
  id: "semanticscholar",
  label: "Semantic Scholar",
  requiresKey: true,
  settingKeys: ["SEMANTIC_SCHOLAR_API_KEY"],
  isConfigured: () => !!getSetting("SEMANTIC_SCHOLAR_API_KEY"),
  async search(query, opts) {
    return parseSemanticScholar(
      await httpGetJson("semanticscholar", buildSemanticScholarUrl(query, opts), { headers: { "x-api-key": getSetting("SEMANTIC_SCHOLAR_API_KEY") } })
    )
  },
}
