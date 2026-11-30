/**
 * arXiv — https://info.arxiv.org/help/api (kiểm chứng bằng truy vấn thật 30/11/2026 qua https, không khoá).
 * Phản hồi là Atom XML: bóc bằng regex có kiểm soát (không thêm thư viện). Toàn bộ bài là truy cập mở và là bản thảo (preprint).
 * Giới hạn: arXiv đề nghị ≤ 1 yêu cầu / 3 giây → http.minIntervalMs = 3000.
 */
import { decodeEntities, normalizeDoi, queryTokens, stripTags } from "../normalize"
import { httpGetText } from "../http"
import type { LitPaper, LitSource, SourceSearchOptions } from "../types"
import { buildPaper } from "./util"

function pad(n: number, w = 2): string {
  return String(n).padStart(w, "0")
}

export function buildArxivUrl(query: string, opts: SourceSearchOptions): string {
  const toks = queryTokens(query, 6)
  let sq = toks.length ? toks.map((t) => `all:${t}`).join(" AND ") : `all:${query.replace(/[^\p{L}\p{N}]+/gu, " ").trim() || "x"}`
  if (opts.yearFrom || opts.yearTo) {
    const from = `${pad(opts.yearFrom ?? 1991, 4)}01010000`
    const to = `${pad(opts.yearTo ?? 2100, 4)}12312359`
    sq = `(${sq}) AND submittedDate:[${from} TO ${to}]`
  }
  const u = new URL("https://export.arxiv.org/api/query")
  u.searchParams.set("search_query", sq)
  u.searchParams.set("start", "0")
  u.searchParams.set("max_results", String(Math.min(Math.max(opts.limit, 1), 100)))
  u.searchParams.set("sortBy", "relevance")
  u.searchParams.set("sortOrder", "descending")
  return u.toString()
}

function tag(block: string, name: string): string | undefined {
  const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i"))
  return m ? decodeEntities(m[1]).trim() : undefined
}

export function parseArxiv(xml: string): LitPaper[] {
  const out: LitPaper[] = []
  const entries = xml.match(/<entry>[\s\S]*?<\/entry>/g) ?? []
  for (const e of entries) {
    const idUrl = tag(e, "id") ?? ""
    const id = idUrl.replace(/^https?:\/\/arxiv\.org\/abs\//, "").replace(/v\d+$/, "")
    const title = tag(e, "title")
    const authors = [...e.matchAll(/<author>\s*<name>([\s\S]*?)<\/name>/g)].map((m) => stripTags(m[1]))
    const doi = normalizeDoi(tag(e, "arxiv:doi"))
    const pdf = e.match(/<link[^>]*title="pdf"[^>]*href="([^"]+)"/)?.[1] ?? e.match(/<link[^>]*href="([^"]+)"[^>]*title="pdf"/)?.[1]
    const p = buildPaper({
      source: "arxiv",
      id: id || undefined,
      doi,
      title,
      authors,
      year: (tag(e, "published") ?? "").slice(0, 4),
      venue: tag(e, "arxiv:journal_ref") ?? "arXiv",
      abstract: tag(e, "summary"),
      isOpenAccess: true,
      oaUrl: pdf ? decodeEntities(pdf) : id ? `https://arxiv.org/pdf/${id}` : undefined,
      url: id ? `https://arxiv.org/abs/${id}` : undefined,
      knownType: "preprint",
    })
    if (p) out.push(p)
  }
  return out
}

export const arxivSource: LitSource = {
  id: "arxiv",
  label: "arXiv",
  requiresKey: false,
  settingKeys: [],
  isConfigured: () => true,
  async search(query, opts) {
    const { text } = await httpGetText("arxiv", buildArxivUrl(query, opts), { minIntervalMs: 3000 })
    return parseArxiv(text)
  },
}
