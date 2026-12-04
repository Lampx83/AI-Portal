/**
 * Thư viện của đơn vị triển khai. Mặc định TẮT: chỉ bật khi quản trị viên nhập LIBRARY_SEARCH_URL
 * (mẫu có chỗ giữ chỗ {query}, ví dụ https://<máy-chủ>/api/search?q={query}).
 * Đọc được hai dạng phản hồi JSON:
 *   1. công cụ «Tra cứu tài liệu thư viện»: { results: [{ "Nhan đề", "Tác giả", "Năm XB", "Link", "Tóm tắt", _source_id, _source_name, _category }] }
 *   2. dạng chung: { items: [{ id?, title, authors?, year?, url?, doi?, abstract?, venue?, isOpenAccess?, oaUrl? }] } (hoặc mảng trần).
 * LIBRARY_SEARCH_KEY (nếu API cần) gửi ở header Authorization: Bearer. LIBRARY_SEARCH_LABEL là tên hiện trên tab.
 */
import { getSetting } from "../../settings"
import { httpGetJson } from "../http"
import type { LitPaper, LitSource } from "../types"
import { buildPaper } from "./util"

export function buildLibraryUrl(template: string, query: string): string | null {
  if (!/^https?:\/\//i.test(template)) return null
  return template.includes("{query}") ? template.split("{query}").join(encodeURIComponent(query)) : `${template}${template.includes("?") ? "&" : "?"}q=${encodeURIComponent(query)}`
}

type Row = Record<string, unknown>

const DEFAULT_LABEL = "Thư viện"

const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "")
const firstOf = (r: Row, ...keys: string[]): string => keys.map((k) => text(r[k])).find(Boolean) ?? ""
const yearsIn = (v: string): string[] => v.match(/\b(?:19|20)\d{2}\b/g) ?? []

/** Một dòng của công cụ tra cứu thư viện (tên cột tiếng Việt, mỗi bộ dữ liệu thiếu/đủ khác nhau). */
function fromCatalogueRow(r: Row): LitPaper | null {
  const category = text(r._category)
  // Sách in thường không có cột năm riêng, năm nằm cuối cột «Xuất bản».
  const year = yearsIn(firstOf(r, "Năm XB", "Năm xuất bản", "Publication Year"))[0] ?? yearsIn(text(r["Xuất bản"])).pop()
  const localId = firstOf(r, "Barcode", "eISBN13", "ISBN13", "pISBN13", "Book Code", "Link", "URL").split(";")[0].replace(/"/g, "")
  const link = firstOf(r, "Link", "URL")
  const open = category.startsWith("Học liệu mở")
  return buildPaper({
    source: "library",
    id: localId ? `${text(r._source_id)}:${localId}` : undefined,
    title: firstOf(r, "Nhan đề", "Tên sách", "Title"),
    authors: firstOf(r, "Tác giả", "Author/Editor").split(/;|\|\|/).map((a) => a.replace(/"/g, "").trim()).filter(Boolean),
    year,
    venue: text(r._source_name),
    abstract: text(r["Tóm tắt"]),
    url: link,
    isOpenAccess: open,
    oaUrl: open ? link : undefined,
    isBook: category === "Sách in" || category.startsWith("Ebook"),
  })
}

/** API xếp theo loại (sách in trước, đủ mới tới loại sau) nên lấy xen kẽ, để cắt theo giới hạn không mất luận án, ebook. */
function interleaveByCategory(rows: Row[]): Row[] {
  const groups = new Map<string, Row[]>()
  for (const r of rows) {
    const k = text(r._category)
    const g = groups.get(k)
    if (g) g.push(r)
    else groups.set(k, [r])
  }
  const lists = [...groups.values()]
  const out: Row[] = []
  for (let i = 0; out.length < rows.length; i++) for (const g of lists) if (i < g.length) out.push(g[i])
  return out
}

export function parseLibrary(json: unknown): LitPaper[] {
  const results = (json as { results?: unknown } | null)?.results
  if (Array.isArray(results)) {
    return interleaveByCategory(results.filter((r): r is Row => !!r && typeof r === "object"))
      .map(fromCatalogueRow)
      .filter((p): p is LitPaper => p !== null)
  }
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
  get label() {
    return getSetting("LIBRARY_SEARCH_LABEL") || DEFAULT_LABEL
  },
  requiresKey: false,
  settingKeys: ["LIBRARY_SEARCH_URL", "LIBRARY_SEARCH_KEY", "LIBRARY_SEARCH_LABEL"],
  isConfigured: () => /^https?:\/\//i.test(getSetting("LIBRARY_SEARCH_URL")),
  async search(query, opts) {
    const url = buildLibraryUrl(getSetting("LIBRARY_SEARCH_URL"), query)
    if (!url) return []
    const key = getSetting("LIBRARY_SEARCH_KEY")
    const papers = parseLibrary(await httpGetJson("library", url, key ? { headers: { Authorization: `Bearer ${key}` } } : {}))
    // Công cụ thư viện không nhận khoảng năm nên lọc trước khi cắt theo giới hạn.
    const inRange = papers.filter((x) => (!opts.yearFrom || (x.year ?? 0) >= opts.yearFrom) && (!opts.yearTo || (x.year ?? Infinity) <= opts.yearTo))
    return inRange.slice(0, opts.limit)
  },
}
