/**
 * Crossref — https://api.crossref.org (kiểm chứng bằng truy vấn thật 30/11/2026, không khoá).
 * "Polite pool": LITERATURE_CONTACT_EMAIL (tham số mailto) — không nhúng email vào mã.
 * Cờ truy cập mở: chỉ khi có `license` là giấy phép mở (Creative Commons / public domain); giấy phép TDM của nhà xuất bản KHÔNG tính.
 */
import { getSetting } from "../../settings"
import { httpGetJson } from "../http"
import type { LitPaper, LitSource, LitType, SourceSearchOptions } from "../types"
import { buildPaper } from "./util"

const SELECT = "DOI,title,author,issued,container-title,abstract,type,license,is-referenced-by-count,URL"

export function buildCrossrefUrl(query: string, opts: SourceSearchOptions, mailto = ""): string {
  const u = new URL("https://api.crossref.org/works")
  u.searchParams.set("query", query)
  u.searchParams.set("rows", String(Math.min(Math.max(opts.limit, 1), 100)))
  u.searchParams.set("select", SELECT)
  const filters: string[] = []
  if (opts.yearFrom) filters.push(`from-pub-date:${opts.yearFrom}`)
  if (opts.yearTo) filters.push(`until-pub-date:${opts.yearTo}`)
  if (opts.oaOnly) filters.push("has-license:true")
  if (filters.length) u.searchParams.set("filter", filters.join(","))
  if (mailto) u.searchParams.set("mailto", mailto)
  return u.toString()
}

const KNOWN_TYPE: Record<string, LitType> = {
  "posted-content": "preprint",
  book: "book",
  monograph: "book",
  "edited-book": "book",
  "book-chapter": "book",
  "reference-book": "book",
  dataset: "other",
  component: "other",
  "peer-review": "other",
  report: "other",
  standard: "other",
  other: "other",
}

export function isOpenLicense(licenses: unknown): boolean {
  if (!Array.isArray(licenses)) return false
  return licenses.some((l) => typeof (l as { URL?: unknown })?.URL === "string" && /creativecommons\.org|publicdomain/i.test((l as { URL: string }).URL))
}

export function parseCrossref(json: unknown): LitPaper[] {
  const items = (json as { message?: { items?: unknown[] } } | null)?.message?.items
  if (!Array.isArray(items)) return []
  const out: LitPaper[] = []
  for (const raw of items) {
    const r = raw as Record<string, any>
    const typ = typeof r.type === "string" ? r.type : ""
    const authors = Array.isArray(r.author)
      ? r.author.map((a: any) => (a?.name ? String(a.name) : [a?.given, a?.family].filter(Boolean).join(" ")))
      : []
    const p = buildPaper({
      source: "crossref",
      doi: r.DOI,
      title: Array.isArray(r.title) ? r.title[0] : r.title,
      authors,
      year: r.issued?.["date-parts"]?.[0]?.[0],
      venue: Array.isArray(r["container-title"]) ? r["container-title"][0] : undefined,
      abstract: r.abstract,
      citationCount: r["is-referenced-by-count"],
      isOpenAccess: isOpenLicense(r.license),
      url: r.URL,
      knownType: KNOWN_TYPE[typ],
      sourceType: typ,
    })
    if (p) out.push(p)
  }
  return out
}

export const crossrefSource: LitSource = {
  id: "crossref",
  label: "Crossref",
  requiresKey: false,
  settingKeys: ["LITERATURE_CONTACT_EMAIL"],
  isConfigured: () => true,
  async search(query, opts) {
    return parseCrossref(await httpGetJson("crossref", buildCrossrefUrl(query, opts, getSetting("LITERATURE_CONTACT_EMAIL"))))
  },
}
