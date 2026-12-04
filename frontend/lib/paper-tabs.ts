// Công cụ tra cứu bài báo: một ô tìm chung cho kho của hệ thống và các nguồn ngoài, thêm màn quản lý kho (app nhúng).
// Thuần TypeScript (chỉ import kiểu) để thử được bằng node: backend/tests/paper-tabs.test.ts.
import type { LitSourceId } from "./api/literature"

export const PAPER_TOOL_ALIAS = "paperfinder"
const SOURCE_IDS: readonly LitSourceId[] = ["store", "openalex", "crossref", "europepmc", "arxiv", "semanticscholar", "core", "library"]

/** «search» = ô tìm chung (mặc định); «store» = màn xem và quản lý kho bài báo. */
export type PaperView = "search" | "store"

const isSource = (v: string): v is LitSourceId => (SOURCE_IDS as readonly string[]).includes(v)

/** Giá trị `?tab=`. Liên kết cũ (?tab=all, ?tab=<nguồn>) mở ô tìm chung. */
export const parsePaperView = (value: string | null | undefined): PaperView => (value === "store" ? "store" : "search")

export function paperToolHref(view: PaperView, opts: { projectId?: string; q?: string } = {}): string {
  const base = `/tools/${PAPER_TOOL_ALIAS}`
  if (view === "store") return `${base}?tab=store`
  const p = new URLSearchParams()
  if (opts.projectId) p.set("projectId", opts.projectId)
  if (opts.q) p.set("q", opts.q)
  const query = p.toString()
  return query ? `${base}?${query}` : base
}

/** Liên kết /literature (menu, bài đã lưu, dấu trang cũ) mở ô tìm chung trong công cụ. */
export function literatureRedirect(search: { get: (k: string) => string | null }): string {
  return paperToolHref("search", { q: search.get("q") ?? undefined, projectId: search.get("projectId") ?? undefined })
}

export interface SourceInfo {
  id: string
  label: string
  configured: boolean
  requiresKey: boolean
}

export interface SourceTab {
  id: LitSourceId
  label: string
  /** null = dùng được; needs_key = chờ khoá API; off = chưa tích hợp. */
  blocked: "needs_key" | "off" | null
}

export function sourceTabs(sources: SourceInfo[]): SourceTab[] {
  return sources
    // Hệ thống không có kho bài báo thì không nhắc tới nguồn này.
    .filter((s) => isSource(s.id) && (s.id !== "store" || s.configured))
    .map((s) => ({ id: s.id as LitSourceId, label: s.label, blocked: s.configured ? null : s.requiresKey ? "needs_key" : "off" }))
}

/** Nguồn được tìm: mọi nguồn dùng được trừ những nguồn người dùng đã tắt. */
export function activeSources(tabs: SourceTab[], off: string[]): LitSourceId[] {
  const usable = tabs.filter((t) => !t.blocked).map((t) => t.id)
  const on = usable.filter((id) => !off.includes(id))
  return on.length ? on : usable
}

/** Bật/tắt một nguồn; trả về danh sách nguồn đã tắt. Luôn giữ ít nhất một nguồn bật. */
export function toggleSource(tabs: SourceTab[], off: string[], id: LitSourceId): string[] {
  if (!tabs.some((t) => t.id === id && !t.blocked)) return off
  if (off.includes(id)) return off.filter((x) => x !== id)
  const next = [...off, id]
  return tabs.some((t) => !t.blocked && !next.includes(t.id)) ? next : off
}
