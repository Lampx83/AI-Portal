/**
 * OpenAlex — https://docs.openalex.org (kiểm chứng bằng truy vấn thật 30/11/2026, không khoá: chạy, dùng chung ngân sách theo IP).
 * Khoá tuỳ chọn: OPENALEX_API_KEY (tham số api_key). Email lịch sự: LITERATURE_CONTACT_EMAIL (tham số mailto).
 */
import { getSetting } from "../../settings"
import { abstractFromInvertedIndex } from "../normalize"
import { httpGetJson } from "../http"
import type { LitPaper, LitSource, SourceSearchOptions, LitType } from "../types"
import { buildPaper } from "./util"

const SELECT = "id,doi,title,display_name,publication_year,type,cited_by_count,open_access,primary_location,authorships,abstract_inverted_index,language,keywords"

export function buildOpenAlexUrl(query: string, opts: SourceSearchOptions, key = "", mailto = ""): string {
  const u = new URL("https://api.openalex.org/works")
  u.searchParams.set("search", query)
  u.searchParams.set("per-page", String(Math.min(Math.max(opts.limit, 1), 100)))
  u.searchParams.set("select", SELECT)
  const filters: string[] = []
  if (opts.yearFrom) filters.push(`from_publication_date:${opts.yearFrom}-01-01`)
  if (opts.yearTo) filters.push(`to_publication_date:${opts.yearTo}-12-31`)
  if (opts.oaOnly) filters.push("is_oa:true")
  if (filters.length) u.searchParams.set("filter", filters.join(","))
  if (key) u.searchParams.set("api_key", key)
  if (mailto) u.searchParams.set("mailto", mailto)
  return u.toString()
}

const KNOWN_TYPE: Record<string, LitType> = { review: "review", preprint: "preprint", book: "book", "book-chapter": "book", monograph: "book", dataset: "other", editorial: "other", erratum: "other", letter: "other", paratext: "other", retraction: "other", other: "other" }

export function parseOpenAlex(json: unknown): LitPaper[] {
  const results = (json as { results?: unknown[] } | null)?.results
  if (!Array.isArray(results)) return []
  const out: LitPaper[] = []
  for (const raw of results) {
    const r = raw as Record<string, any>
    const loc = r.primary_location ?? {}
    const oa = r.open_access ?? {}
    const typ = typeof r.type === "string" ? r.type : ""
    const p = buildPaper({
      source: "openalex",
      id: typeof r.id === "string" ? r.id.replace(/^https?:\/\/openalex\.org\//, "") : undefined,
      doi: r.doi,
      title: r.display_name ?? r.title,
      authors: Array.isArray(r.authorships) ? r.authorships.map((a: any) => a?.author?.display_name) : [],
      year: r.publication_year,
      venue: loc.source?.display_name,
      abstract: abstractFromInvertedIndex(r.abstract_inverted_index),
      keywords: Array.isArray(r.keywords) ? r.keywords.map((k: any) => k?.display_name) : [],
      citationCount: r.cited_by_count,
      isOpenAccess: oa.is_oa === true,
      oaUrl: oa.oa_url ?? loc.pdf_url,
      url: loc.landing_page_url,
      knownType: KNOWN_TYPE[typ],
      sourceType: typ,
      language: r.language,
    })
    if (p) out.push(p)
  }
  return out
}

export const openalexSource: LitSource = {
  id: "openalex",
  label: "OpenAlex",
  requiresKey: false,
  settingKeys: ["OPENALEX_API_KEY", "LITERATURE_CONTACT_EMAIL"],
  isConfigured: () => true,
  async search(query, opts) {
    const url = buildOpenAlexUrl(query, opts, getSetting("OPENALEX_API_KEY"), getSetting("LITERATURE_CONTACT_EMAIL"))
    return parseOpenAlex(await httpGetJson("openalex", url))
  },
}
