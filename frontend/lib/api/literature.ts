// API tra cứu bài báo nhiều nguồn (/api/literature) + quản trị (/api/admin/literature).
import { API_CONFIG } from "@/lib/config"
import { adminJson } from "@/lib/api/admin"

const base = () => API_CONFIG.baseUrl.replace(/\/+$/, "")

export type LitType = "review" | "empirical" | "method" | "preprint" | "book" | "other"
export const LIT_TYPES: LitType[] = ["review", "empirical", "method", "preprint", "book", "other"]
export type LitSourceId = "store" | "openalex" | "crossref" | "europepmc" | "arxiv" | "semanticscholar" | "core" | "library"
export const LIT_SOURCES: LitSourceId[] = ["store", "openalex", "crossref", "europepmc", "arxiv", "semanticscholar", "core", "library"]
export type StageId = "explore" | "review" | "design" | "analyze" | "write" | "publish"
export const STAGE_IDS: StageId[] = ["explore", "review", "design", "analyze", "write", "publish"]

export type LitPaper = {
  key: string
  doi?: string
  title: string
  authors: string[]
  year?: number
  venue?: string
  abstract?: string
  keywords?: string[]
  citationCount?: number
  isOpenAccess: boolean
  oaUrl?: string
  url?: string
  type: LitType
  typeInferred?: boolean
  language?: string
  sources: LitSourceId[]
  /** Số thứ tự trong kho bài báo của hệ thống. */
  storeId?: string
  score: number
  reasons: string[]
}

export type SourceStatus = {
  source: LitSourceId
  label: string
  ok: boolean
  count: number
  error?: string
  code?: string
  cached?: boolean
  ms?: number
}

export type LitSearchBody = {
  query: string
  stage?: StageId
  projectId?: string
  oaOnly?: boolean
  yearFrom?: number
  yearTo?: number
  types?: LitType[]
  sources?: LitSourceId[]
  page?: number
  pageSize?: number
}

export type LitSearchResult = {
  items: LitPaper[]
  total: number
  page: number
  pageSize: number
  arm: "control" | "personalized"
  stage: StageId | null
  sourceStatus: SourceStatus[]
  translatedQuery?: string
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${base()}/api/literature${path}`, {
    credentials: "include",
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const err = new Error((data as { error?: string }).error || `HTTP ${res.status}`) as Error & { status?: number }
    err.status = res.status
    throw err
  }
  return data as T
}

export const searchPapers = (body: LitSearchBody) => call<LitSearchResult>("/search", { method: "POST", body: JSON.stringify(body) })

/** Trọn kết quả của một câu tìm (tối đa 500 bài) để chuyển sang công cụ phân tích. */
export const exportPapers = (body: LitSearchBody) => call<{ items: LitPaper[]; total: number }>("/export", { method: "POST", body: JSON.stringify(body) })

export type StorePage = { items: LitPaper[]; total: number; page: number; pageSize: number; label: string }
/** Danh mục kho bài báo của hệ thống khi chưa tìm gì. */
export const browseStore = (page: number, pageSize: number) => call<StorePage>(`/store?page=${page}&pageSize=${pageSize}`)

/** «Nên đọc ở giai đoạn này» của một dự án. */
export type StageReading = {
  stage: StageId
  currentStage: StageId
  questions: { vi: string; en: string }[]
  /** query = câu đã dùng để tìm nhóm bài, lấy từ từ khoá, phương pháp hay tạp chí đích của dự án. */
  groups: { id: string; query: string; papers: (LitPaper & { match?: PaperMatch })[] }[]
  guides: { title: string; url: string; why: { vi: string; en: string } }[]
  /** Tài liệu riêng của đơn vị, do quản trị khai. */
  resources: { title: string; url: string; note?: string }[]
  tools: { alias: string; name: string }[]
  reason?: "no_topic"
}
export const getStageReading = (projectId: string, stage?: StageId) =>
  call<StageReading>(`/stage-reading?projectId=${encodeURIComponent(projectId)}${stage ? `&stage=${stage}` : ""}`)

export type SignalKind = "project" | "writing" | "search" | "saved" | "interest" | "map" | "work"
/** Nguồn khiến một bài được gợi ý. ref = mã dự án, hoặc câu chữ của nguồn. */
export type RecBecause = { kind: SignalKind; ref: string; label: string; /** Mục ghim thứ hai, khi bài nói về cả hai. */ with?: RecBecause }
/** Cụm từ của câu truy vấn thấy được trong bài. */
export type PaperMatch = { terms: string[]; inTitle: boolean }
export type Recommendation = { items: (LitPaper & { because?: RecBecause; match?: PaperMatch })[]; arm: "control" | "personalized"; basedOn?: RecBecause[]; reason?: string }
export const getRecommendations = (projectId?: string) => call<Recommendation>(projectId ? `/recommend?projectId=${encodeURIComponent(projectId)}` : "/recommend")

/** Một nguồn đang tạo gợi ý, hoặc đã bị người dùng tắt. used = đang được dùng để tìm bài. */
export type SignalEntry = { id: string; kind: SignalKind; ref: string; label: string; muted: boolean; pinned: boolean; used: boolean; /** Đã ghim nhưng không còn dữ liệu nên không tạo gợi ý. */ inactive?: boolean }
export const getSignals = (projectId?: string) => call<{ signals: SignalEntry[] }>(projectId ? `/signals?projectId=${encodeURIComponent(projectId)}` : "/signals")
export const setSignalMuted = (body: { id: string; label: string; muted: boolean }) => call<{ muted: unknown }>("/signals", { method: "PUT", body: JSON.stringify(body) })
export const setSignalPinned = (body: { id: string; label: string; pinned: boolean }) => call<{ pinned: unknown }>("/signals", { method: "PUT", body: JSON.stringify(body) })
export const forgetSearchSignal = (ref: string) => call<{ removed: number }>(`/signals/search?ref=${encodeURIComponent(ref)}`, { method: "DELETE" })

export type PublicSourceInfo = { id: LitSourceId; label: string; requiresKey: boolean; configured: boolean; available: boolean; note: string }
export const getSources = () => call<{ sources: PublicSourceInfo[] }>("/sources")

// ---- Quản trị ----

export type AdminSourceInfo = {
  id: LitSourceId
  label: string
  requiresKey: boolean
  configured: boolean
  settingKeys: string[]
  turnedOff?: boolean
  paused: boolean
  pausedReason: string | null
  retryInSeconds: number
}
export type AdminLiteratureStatus = { sources: AdminSourceInfo[]; cache: { total: number; expired: number; byKind: Record<string, number> } }
export type SourceTestResult = { ok: boolean; status?: number | null; ms: number; count: number; error?: string; code?: string }

export const getLiteratureStatus = () => adminJson<AdminLiteratureStatus>("/api/admin/literature/status")
export const testLiteratureSource = (id: LitSourceId) => adminJson<SourceTestResult>(`/api/admin/literature/test/${encodeURIComponent(id)}`, { method: "POST" })
