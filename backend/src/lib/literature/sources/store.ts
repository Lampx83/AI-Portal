/**
 * Kho bài báo của chính hệ thống, là một nguồn trong ô tìm chung.
 * Mặc định dùng công cụ bài báo đã gắn trong hệ thống (local-store). Quản trị viên có thể đổi bằng
 * LITERATURE_STORE_URL (API trả { data: [{ stt, title, authors, year, authors_missing }], pagination: { total_items } })
 * và đặt tên hiển thị bằng LITERATURE_STORE_LABEL.
 */
import { getSetting } from "../../settings"
import { httpGetJson } from "../http"
import { getLocalPaperStore } from "../local-store"
import type { LitPaper, LitSource, RankedPaper } from "../types"
import { buildPaper } from "./util"

const DEFAULT_LABEL = "Kho bài báo"
/** Kho ở ngay trong hệ thống nên lấy được nhiều bài hơn mỗi nguồn ngoài. */
export const STORE_LIMIT = 100

function baseUrl(): string {
  const set = getSetting("LITERATURE_STORE_URL")
  return /^https?:\/\//i.test(set) ? set : getLocalPaperStore()
}

export function buildStoreUrl(base: string, query: string, opts: { page?: number; pageSize: number; yearFrom?: number; yearTo?: number }): string {
  const u = new URL(base)
  const p = u.searchParams
  if (query) {
    p.set("q", query)
    p.set("sort_by", "relevance")
  } else {
    p.set("sort_by", "year")
    p.set("sort_order", "desc")
  }
  p.set("page", String(opts.page ?? 1))
  p.set("page_size", String(opts.pageSize))
  if (opts.yearFrom) p.set("year_from", String(opts.yearFrom))
  if (opts.yearTo) p.set("year_to", String(opts.yearTo))
  return u.toString()
}

function splitAuthors(v: unknown): string[] {
  if (typeof v !== "string") return []
  // Có «;» thì đó là dấu ngăn tác giả; một dấu phẩy đơn lẻ có thể là «Họ, Tên».
  const parts = v.includes(";") ? v.split(";") : (v.match(/,/g)?.length ?? 0) >= 2 ? v.split(",") : [v]
  return parts.map((a) => a.trim()).filter(Boolean)
}

export function parseStore(json: unknown): LitPaper[] {
  const data = (json as { data?: unknown } | null)?.data
  if (!Array.isArray(data)) return []
  const out: LitPaper[] = []
  for (const raw of data) {
    const r = (raw ?? {}) as Record<string, unknown>
    const p = buildPaper({
      source: "store",
      id: r.stt != null ? String(r.stt) : undefined,
      title: r.title,
      authors: r.authors_missing === true ? [] : splitAuthors(r.authors),
      year: r.year,
    })
    if (!p) continue
    // Kho không có tóm tắt: không có gì để đoán bài là «thực nghiệm», chỉ giữ loại khi tiêu đề nói rõ.
    if (p.type === "empirical" && p.typeInferred) {
      p.type = "other"
      delete p.typeInferred
    }
    out.push(p)
  }
  return out
}

async function fetchStore(query: string, opts: { page?: number; pageSize: number; yearFrom?: number; yearTo?: number }): Promise<{ papers: LitPaper[]; total: number }> {
  const base = baseUrl()
  if (!base) return { papers: [], total: 0 }
  const json = await httpGetJson("store", buildStoreUrl(base, query, opts))
  const papers = parseStore(json)
  const total = Number((json as { pagination?: { total_items?: unknown } } | null)?.pagination?.total_items)
  return { papers, total: Number.isFinite(total) ? total : papers.length }
}

/** Danh mục kho khi chưa tìm gì: bài mới nhất trước, có phân trang. */
export async function browseStore(page: number, pageSize: number): Promise<{ items: RankedPaper[]; total: number; page: number; pageSize: number; label: string }> {
  const { papers, total } = await fetchStore("", { page, pageSize })
  return { items: papers.map((p) => ({ ...p, score: 0, reasons: [] })), total, page, pageSize, label: storeSource.label }
}

export const storeSource: LitSource = {
  id: "store",
  get label() {
    return getSetting("LITERATURE_STORE_LABEL") || DEFAULT_LABEL
  },
  requiresKey: false,
  settingKeys: [],
  limit: STORE_LIMIT,
  live: true,
  isConfigured: () => !!baseUrl(),
  async search(query, opts) {
    const get = async (q: string) => (await fetchStore(q, { pageSize: opts.limit, yearFrom: opts.yearFrom, yearTo: opts.yearTo })).papers
    // Kho có cả bài tiếng Việt lẫn tiếng Anh nên tìm câu gốc và cả bản dịch.
    const alt = opts.altQuery && opts.altQuery.trim().toLowerCase() !== query.trim().toLowerCase() ? opts.altQuery : undefined
    const [own, translated] = await Promise.all([get(query), alt ? get(alt).catch(() => []) : Promise.resolve([])])
    const seen = new Set<string>()
    return [...own, ...translated].filter((p) => !seen.has(p.key) && !!seen.add(p.key)).slice(0, opts.limit)
  },
}
