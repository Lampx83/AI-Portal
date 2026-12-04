// Tab trong công cụ tra cứu bài báo: «kho bài báo» (app nhúng), «tất cả nguồn» ngoài, và mỗi nguồn một tab có dấu ✓ bật/tắt.
// Thuần TypeScript (chỉ import kiểu) để thử được bằng node: backend/tests/paper-tabs.test.ts.
import type { LitSourceId } from "./api/literature"

export const PAPER_TOOL_ALIAS = "paperfinder"
const SOURCE_IDS: readonly LitSourceId[] = ["openalex", "crossref", "europepmc", "arxiv", "semanticscholar", "core", "library"]

/** «store» = kho bài báo của hệ thống (khác nguồn ngoài tên «library» là thư viện). */
export type PaperTab = "store" | "all" | LitSourceId

const isSource = (v: string): v is LitSourceId => (SOURCE_IDS as readonly string[]).includes(v)

/** Giá trị `?tab=`. Kho bài báo là mặc định. */
export function parsePaperTab(value: string | null | undefined): PaperTab {
  if (value === "all") return "all"
  return value && isSource(value) ? value : "store"
}

/** Hàng nguồn ngoài (tab từng nguồn, dấu ✓, khoá API) chỉ hiện khi đang ở phần nguồn ngoài cho đỡ rối ở kho bài báo. */
export const showSourceControls = (tab: PaperTab): boolean => tab !== "store"

export function paperToolHref(tab: PaperTab, opts: { projectId?: string; q?: string } = {}): string {
  const base = `/tools/${PAPER_TOOL_ALIAS}`
  if (tab === "store") return base
  const p = new URLSearchParams({ tab })
  if (opts.projectId) p.set("projectId", opts.projectId)
  if (opts.q) p.set("q", opts.q)
  return `${base}?${p.toString()}`
}

/** Liên kết /literature (menu, bài đã lưu, dấu trang cũ) mở tab «tất cả nguồn» trong công cụ. */
export function literatureRedirect(search: { get: (k: string) => string | null }): string {
  return paperToolHref("all", { q: search.get("q") ?? undefined, projectId: search.get("projectId") ?? undefined })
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
    .filter((s) => isSource(s.id))
    .map((s) => ({ id: s.id as LitSourceId, label: s.label, blocked: s.configured ? null : s.requiresKey ? "needs_key" : "off" }))
}

/** Nguồn được tìm trong «tất cả nguồn»: mọi nguồn dùng được trừ những nguồn người dùng đã tắt. */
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
