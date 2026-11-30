/**
 * Thư viện Đại học Kinh tế Quốc dân — KHUNG connector, CHỜ TÍCH HỢP (chưa có API; định dạng dưới đây là hợp đồng DỰ KIẾN, chưa xác minh).
 * Mặc định TẮT: chỉ bật khi admin nhập LIBRARY_SEARCH_URL (mẫu có chỗ giữ chỗ {query}, ví dụ https://<máy-chủ>/search?q={query}).
 * Hợp đồng dự kiến của phản hồi JSON: { items: [{ id?, title, authors?: string[], year?, url?, doi?, abstract?, venue?, isOpenAccess?, oaUrl? }] }
 * (hoặc mảng trần các phần tử đó). Có thể bổ sung khoá qua LIBRARY_SEARCH_KEY (gửi header Authorization: Bearer).
 */
import { getSetting } from "../../settings"
import { httpGetJson } from "../http"
import type { LitPaper, LitSource } from "../types"
import { buildPaper } from "./util"

export function buildLibraryUrl(template: string, query: string): string | null {
  if (!/^https?:\/\//i.test(template)) return null
  return template.includes("{query}") ? template.split("{query}").join(encodeURIComponent(query)) : `${template}${template.includes("?") ? "&" : "?"}q=${encodeURIComponent(query)}`
}

export function parseLibrary(json: unknown): LitPaper[] {
  const arr = Array.isArray(json) ? json : (json as { items?: unknown[] } | null)?.items
  if (!Array.isArray(arr)) return []
  const out: LitPaper[] = []
  for (const raw of arr) {
    const r = raw as Record<string, any>
    const p = buildPaper({
      source: "library",
      id: r.id != null ? String(r.id) : undefined,
      doi: r.doi,
      title: r.title,
      authors: Array.isArray(r.authors) ? r.authors : [],
      year: r.year,
      venue: r.venue,
      abstract: r.abstract,
      isOpenAccess: r.isOpenAccess === true,
      oaUrl: r.oaUrl,
      url: r.url,
    })
    if (p) out.push(p)
  }
  return out
}

export const librarySource: LitSource = {
  id: "library",
  label: "Thư viện KTQD (chờ tích hợp)",
  requiresKey: false,
  settingKeys: ["LIBRARY_SEARCH_URL", "LIBRARY_SEARCH_KEY"],
  isConfigured: () => /^https?:\/\//i.test(getSetting("LIBRARY_SEARCH_URL")),
  async search(query, opts) {
    const url = buildLibraryUrl(getSetting("LIBRARY_SEARCH_URL"), query)
    if (!url) return []
    const key = getSetting("LIBRARY_SEARCH_KEY")
    const papers = parseLibrary(await httpGetJson("library", url, key ? { headers: { Authorization: `Bearer ${key}` } } : {}))
    return papers.slice(0, opts.limit)
  },
}
