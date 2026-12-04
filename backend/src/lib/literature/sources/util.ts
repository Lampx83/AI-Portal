import { classifyType, cleanText, detectLanguageCode, makeKey, normalizeDoi, parseCount, parseYear, stripTags } from "../normalize"
import type { LitPaper, LitSourceId, LitType } from "../types"

export interface RawPaper {
  source: LitSourceId
  id?: string
  doi?: unknown
  title: unknown
  authors?: unknown[]
  year?: unknown
  venue?: unknown
  abstract?: unknown
  keywords?: unknown[]
  citationCount?: unknown
  isOpenAccess?: boolean
  oaUrl?: unknown
  url?: unknown
  sourceType?: string
  /** Loại đã biết chắc từ nguồn (không phải suy đoán). */
  knownType?: LitType
  isPreprint?: boolean
  isBook?: boolean
  language?: unknown
}

const MAX_AUTHORS = 30
const MAX_KEYWORDS = 15

function httpUrl(v: unknown): string | undefined {
  return typeof v === "string" && /^https?:\/\//i.test(v.trim()) ? v.trim().slice(0, 1000) : undefined
}

/** Dựng LitPaper chuẩn từ dữ liệu thô đã bóc từ một nguồn; trả null nếu thiếu tiêu đề. */
export function buildPaper(r: RawPaper): LitPaper | null {
  const title = cleanText(r.title, 600)
  if (!title) return null
  const doi = normalizeDoi(r.doi)
  const year = parseYear(r.year)
  const authors = (r.authors ?? [])
    .map((a) => (typeof a === "string" ? stripTags(a) : ""))
    .filter(Boolean)
    .slice(0, MAX_AUTHORS)
  const abstract = cleanText(r.abstract)
  const cls = r.knownType
    ? { type: r.knownType, inferred: false }
    : classifyType({ title, abstract, sourceType: r.sourceType, isPreprint: r.isPreprint, isBook: r.isBook })
  const oaUrl = httpUrl(r.oaUrl)
  const paper: LitPaper = {
    key: makeKey(doi, r.source, r.id, title, year),
    title,
    authors,
    isOpenAccess: !!r.isOpenAccess,
    type: cls.type,
    sources: [r.source],
  }
  if (doi) paper.doi = doi
  if (r.source === "store" && r.id) paper.storeId = r.id
  if (year) paper.year = year
  const venue = cleanText(r.venue, 300)
  if (venue) paper.venue = venue
  if (abstract) paper.abstract = abstract
  const keywords = (r.keywords ?? []).map((k) => (typeof k === "string" ? cleanText(k, 80) : "")).filter((k): k is string => !!k).slice(0, MAX_KEYWORDS)
  if (keywords.length) paper.keywords = keywords
  const cc = parseCount(r.citationCount)
  if (cc !== undefined) paper.citationCount = cc
  if (oaUrl) paper.oaUrl = oaUrl
  const url = httpUrl(r.url) ?? (doi ? `https://doi.org/${doi}` : undefined)
  if (url) paper.url = url
  if (cls.inferred) paper.typeInferred = true
  const lang = typeof r.language === "string" && r.language ? r.language : detectLanguageCode(title)
  if (lang) paper.language = lang
  return paper
}
