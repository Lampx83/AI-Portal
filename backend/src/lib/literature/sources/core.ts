/**
 * CORE API v3 — https://api.core.ac.uk/docs/v3
 * CHƯA kiểm chứng bằng khoá thật: viết theo tài liệu công khai (không khoá thì trả 429, nên không gọi khi thiếu CORE_API_KEY).
 * Khoá gửi qua header `Authorization: Bearer`. Mọi kết quả CORE đều là văn bản truy cập mở.
 */
import { getSetting } from "../../settings"
import { httpGetJson } from "../http"
import { queryTokens } from "../normalize"
import type { LitPaper, LitSource, SourceSearchOptions } from "../types"
import { buildPaper } from "./util"

export function buildCoreUrl(query: string, opts: SourceSearchOptions): string {
  const toks = queryTokens(query, 10)
  let q = toks.length ? toks.join(" ") : query.replace(/[^\p{L}\p{N} ]+/gu, " ").trim()
  if (opts.yearFrom) q += ` AND yearPublished>=${opts.yearFrom}`
  if (opts.yearTo) q += ` AND yearPublished<=${opts.yearTo}`
  const u = new URL("https://api.core.ac.uk/v3/search/works/") // thiếu dấu / cuối thì CORE trả 301
  u.searchParams.set("q", q)
  u.searchParams.set("limit", String(Math.min(Math.max(opts.limit, 1), 100)))
  return u.toString()
}

export function parseCore(json: unknown): LitPaper[] {
  const results = (json as { results?: unknown[] } | null)?.results
  if (!Array.isArray(results)) return []
  const out: LitPaper[] = []
  for (const raw of results) {
    const r = raw as Record<string, any>
    const links: any[] = Array.isArray(r.links) ? r.links : []
    const download = r.downloadUrl ?? links.find((l) => l?.type === "download")?.url
    const display = links.find((l) => l?.type === "display")?.url
    const dt = typeof r.documentType === "string" ? r.documentType.toLowerCase() : ""
    const p = buildPaper({
      source: "core",
      id: r.id != null ? String(r.id) : undefined,
      doi: r.doi,
      title: r.title,
      authors: Array.isArray(r.authors) ? r.authors.map((a: any) => a?.name) : [],
      year: r.yearPublished ?? r.publishedDate,
      venue: r.journals?.[0]?.title ?? r.publisher,
      abstract: r.abstract,
      citationCount: r.citationCount,
      isOpenAccess: true,
      oaUrl: download,
      url: display ?? (r.id != null ? `https://core.ac.uk/works/${r.id}` : undefined),
      isBook: dt === "book",
      sourceType: dt,
      language: typeof r.language?.code === "string" ? r.language.code.slice(0, 2).toLowerCase() : undefined,
    })
    if (p) out.push(p)
  }
  return out
}

export const coreSource: LitSource = {
  id: "core",
  label: "CORE",
  requiresKey: true,
  settingKeys: ["CORE_API_KEY"],
  // CORE trả lời chậm theo số bài: 30 bài mất 3–10 giây (quá hạn chờ), 10 bài mất 2–3 giây.
  limit: 10,
  isConfigured: () => !!getSetting("CORE_API_KEY"),
  async search(query, opts) {
    return parseCore(await httpGetJson("core", buildCoreUrl(query, opts), { headers: { Authorization: `Bearer ${getSetting("CORE_API_KEY")}` } }))
  },
}
