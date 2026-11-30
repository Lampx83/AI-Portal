/**
 * Europe PMC — https://europepmc.org/RestfulWebService (kiểm chứng bằng truy vấn thật 30/11/2026, không khoá).
 * Cờ truy cập mở: isOpenAccess = "Y" hoặc inEPMC = "Y".
 */
import { httpGetJson } from "../http"
import { queryTokens, shortLang } from "../normalize"
import type { LitPaper, LitSource, SourceSearchOptions } from "../types"
import { buildPaper } from "./util"

export function buildEuropePmcUrl(query: string, opts: SourceSearchOptions): string {
  const toks = queryTokens(query)
  let q = toks.length ? toks.join(" ") : query.replace(/[^\p{L}\p{N} ]+/gu, " ").trim()
  if (opts.yearFrom || opts.yearTo) q += ` AND (PUB_YEAR:[${opts.yearFrom ?? 1900} TO ${opts.yearTo ?? 2100}])`
  if (opts.oaOnly) q += " AND (OPEN_ACCESS:y)"
  const u = new URL("https://www.ebi.ac.uk/europepmc/webservices/rest/search")
  u.searchParams.set("query", q)
  u.searchParams.set("format", "json")
  u.searchParams.set("resultType", "core")
  u.searchParams.set("pageSize", String(Math.min(Math.max(opts.limit, 1), 100)))
  return u.toString()
}

export function parseEuropePmc(json: unknown): LitPaper[] {
  const results = (json as { resultList?: { result?: unknown[] } } | null)?.resultList?.result
  if (!Array.isArray(results)) return []
  const out: LitPaper[] = []
  for (const raw of results) {
    const r = raw as Record<string, any>
    const types: string[] = Array.isArray(r.pubTypeList?.pubType) ? r.pubTypeList.pubType.map((x: unknown) => String(x).toLowerCase()) : []
    const isOa = r.isOpenAccess === "Y" || r.inEPMC === "Y"
    const urls: any[] = Array.isArray(r.fullTextUrlList?.fullTextUrl) ? r.fullTextUrlList.fullTextUrl : []
    const free = urls.find((u) => u?.availabilityCode === "OA") ?? urls.find((u) => u?.availabilityCode === "F")
    const authors: string[] = Array.isArray(r.authorList?.author)
      ? r.authorList.author.map((a: any) => a?.fullName)
      : typeof r.authorString === "string"
        ? r.authorString.replace(/\.$/, "").split(/,\s*/)
        : []
    const isPreprint = r.source === "PPR" || types.includes("preprint")
    const p = buildPaper({
      source: "europepmc",
      id: r.source && r.id ? `${r.source}/${r.id}` : undefined,
      doi: r.doi,
      title: r.title,
      authors,
      year: r.pubYear ?? r.bookOrReportDetails?.yearOfPublication,
      venue: r.journalInfo?.journal?.title ?? r.bookOrReportDetails?.publisher,
      abstract: r.abstractText,
      citationCount: r.citedByCount,
      isOpenAccess: isOa,
      oaUrl: isOa ? free?.url : undefined,
      url: r.source && r.id ? `https://europepmc.org/article/${r.source}/${r.id}` : undefined,
      isPreprint,
      knownType: types.some((t) => t.includes("review") && !t.includes("peer")) ? "review" : undefined,
      isBook: types.includes("book") || r.hasBook === "Y",
      language: shortLang(r.language),
    })
    if (p) out.push(p)
  }
  return out
}

export const europepmcSource: LitSource = {
  id: "europepmc",
  label: "Europe PMC",
  requiresKey: false,
  settingKeys: [],
  isConfigured: () => true,
  async search(query, opts) {
    return parseEuropePmc(await httpGetJson("europepmc", buildEuropePmcUrl(query, opts)))
  },
}
