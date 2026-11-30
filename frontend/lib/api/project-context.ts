// API bối cảnh nghiên cứu của dự án + trợ lý phát hiện điểm bất hợp lý (backend: /api/project-context)
import { API_CONFIG } from "@/lib/config"

const base = () => API_CONFIG.baseUrl.replace(/\/+$/, "")

export type DataType = "cross_section" | "time_series" | "panel" | "text" | "image_audio" | "experiment" | "mixed" | "other"
export type DependentType = "continuous" | "binary" | "categorical" | "ordinal" | "count"

/** Khớp ProjectResearchContext ở backend (cột projects.research_context). */
export interface ProjectResearchContext {
  researchQuestion?: string
  independentVars?: string[]
  dependentVars?: string[]
  dataType?: DataType
  dependentType?: DependentType
  methods?: string[]
  plannedData?: string
  keywords?: string[]
  sampleSize?: number
}

export interface MethodInfo {
  code: string
  labelVi: string
  labelEn: string
  group: string
}

export interface MethodsCatalog {
  methods: MethodInfo[]
  groups: Record<string, { vi: string; en: string }>
  dataTypes: Record<string, { vi: string; en: string }>
  dependentTypes: Record<string, { vi: string; en: string }>
}

export type AdviceSeverity = "info" | "warn" | "error"

export interface Advice {
  id: string
  severity: AdviceSeverity
  titleVi: string
  titleEn: string
  detailVi: string
  detailEn: string
  literatureQuery?: string
  toolAlias?: string
}

function apiError(data: unknown, status: number): string {
  const d = (data ?? {}) as { error?: string; message?: string }
  return d.error || d.message || `HTTP ${status}`
}

let catalogPromise: Promise<MethodsCatalog> | null = null

/** Danh mục phương pháp/loại dữ liệu (tĩnh; nhớ trong bộ nhớ trình duyệt). */
export function getMethodsCatalog(): Promise<MethodsCatalog> {
  if (!catalogPromise) {
    catalogPromise = fetch(`${base()}/api/project-context/methods`, { credentials: "include" })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(apiError(data, res.status))
        return data as MethodsCatalog
      })
      .catch((e) => {
        catalogPromise = null
        throw e
      })
  }
  return catalogPromise
}

export async function getProjectAdvice(projectId: string): Promise<{ advice: Advice[]; dismissedCount: number }> {
  const res = await fetch(`${base()}/api/project-context/${encodeURIComponent(projectId)}/advice`, { credentials: "include", cache: "no-store" })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(apiError(data, res.status))
  const d = data as { advice?: Advice[]; dismissedCount?: number }
  return { advice: Array.isArray(d.advice) ? d.advice : [], dismissedCount: d.dismissedCount ?? 0 }
}

export async function dismissAdvice(projectId: string, ruleId: string): Promise<void> {
  const res = await fetch(`${base()}/api/project-context/${encodeURIComponent(projectId)}/advice/dismiss`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ruleId }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(apiError(data, res.status))
}

/** Đường dẫn trang tra cứu bài báo với truy vấn gợi ý (trang /literature do mảng tra cứu cung cấp). */
export function literatureHref(query: string, projectId?: string): string {
  const qs = new URLSearchParams({ q: query })
  if (projectId) qs.set("projectId", projectId)
  return `/literature?${qs.toString()}`
}
