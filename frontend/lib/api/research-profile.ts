// API hồ sơ nghiên cứu (mảng P): hồ sơ của chính mình + quản trị đồng bộ HRM
import { API_CONFIG } from "@/lib/config"
import { adminJson } from "@/lib/api/admin"

const base = () => API_CONFIG.baseUrl.replace(/\/+$/, "")

export type ProfileRole = "student" | "lecturer" | "unknown"
export type FieldType = "single" | "multi" | "text" | "number"

export interface CatalogOption {
  value: string
  labelVi: string
  labelEn: string
}

export interface CatalogField {
  id: string
  section: string
  type: FieldType
  options?: CatalogOption[]
  labelVi: string
  labelEn: string
  helpVi?: string
  helpEn?: string
  required?: boolean
  appliesTo?: "student" | "lecturer"
  maxLength?: number
  min?: number
  max?: number
}

export interface CatalogSection {
  id: string
  labelVi: string
  labelEn: string
}

export interface Catalog {
  version: number
  sections: CatalogSection[]
  fields: CatalogField[]
}

export type DeclaredValue = string | string[] | number
export type DeclaredProfile = Record<string, DeclaredValue>

export interface ImportedWork {
  kind: "article" | "conference" | "project" | "book"
  title: string
  venue?: string
  year?: number
}

export interface ImportedProfile {
  role: ProfileRole
  source: string
  unit?: string
  academicRank?: string
  academicDegree?: string
  publications?: { periodFrom: string; periodTo: string; count: number; q1q2: number }
  works?: ImportedWork[]
  worksTotal?: number
  student?: Record<string, string>
}

/** Lý do một mục được hệ thống tự điền. */
export interface AutoBasis {
  vi: string
  en: string
}

export interface Completeness {
  percent: number
  filled: number
  total: number
  missing: string[]
  missingRequired: string[]
}

export interface MyResearchProfile {
  catalogVersion: number
  role: ProfileRole
  imported: ImportedProfile | null
  importedSource: string | null
  importedAt: string | null
  declared: DeclaredProfile
  /** Các mục trong declared do hệ thống tự điền (người dùng sửa được). */
  autoFields?: string[]
  autoBasis?: Record<string, AutoBasis>
  declaredUpdatedAt: string | null
  completeness: Completeness
  userUnit: string | null
  ignored?: string[]
}

export class ProfileApiError extends Error {
  status: number
  errors?: { field: string; code: string }[]
  constructor(message: string, status: number, errors?: { field: string; code: string }[]) {
    super(message)
    this.status = status
    this.errors = errors
  }
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${base()}${path}`, {
    ...init,
    credentials: "include",
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const d = data as { error?: string; message?: string; errors?: { field: string; code: string }[] }
    throw new ProfileApiError(d.message || d.error || `HTTP ${res.status}`, res.status, d.errors)
  }
  return data as T
}

export const getCatalog = () => req<Catalog>("/api/research-profile/catalog")
export const getMyResearchProfile = () => req<MyResearchProfile>("/api/research-profile/me")
/** Gửi bản vá: trường có giá trị null/rỗng sẽ bị xoá khỏi hồ sơ. */
export const saveMyDeclared = (declared: Record<string, DeclaredValue | null>) =>
  req<MyResearchProfile>("/api/research-profile/me", { method: "PUT", body: JSON.stringify({ declared }) })

// ───────────── quản trị đồng bộ HRM ─────────────

export type StudentApiState = "not_configured" | "pending_docs" | "ready"

export interface SyncStats {
  staff: number
  withEmail: number
  ambiguousEmails: number
  trinhDoMatched: number
  nckhMatched: number
  nckhNameMismatch: number
  nckhFetched: boolean
  matched: number
  upserted: number
  usersUpdated: number
  students: { state: StudentApiState; candidates: number; matched: number; notFound: number; errors: number }
  durationMs: number
}

export interface SyncSummary {
  status: "ok" | "error" | "not_configured" | "locked"
  trigger: string
  startedAt: string
  finishedAt: string
  stats?: SyncStats
  error?: { code: string; message: string }
}

export interface SyncStatus {
  configured: boolean
  enabled: boolean
  running: boolean
  studentApi: StudentApiState
  directoryLoadedAt: string | null
  profilesImported: number
  lastRun: { startedAt: string; finishedAt: string | null; trigger: string; status: string; stats: Partial<SyncStats> | null; error: string | null } | null
}

export interface HrmTestResult {
  configured: boolean
  ok: boolean
  endpoint?: string
  status?: number | null
  latencyMs?: number
  count?: number
  code?: string
  message?: string
}

export type HrmTestEndpoint = "donvi" | "vienchuc" | "trinhdo" | "nckh"

export const getProfileSyncStatus = () => adminJson<SyncStatus>("/api/admin/profile-sync/status")
export const runProfileSync = () =>
  adminJson<SyncSummary | { running: true; message?: string }>("/api/admin/profile-sync/run", { method: "POST", body: "{}" })
export const testHrmConnection = (endpoint: HrmTestEndpoint) =>
  adminJson<HrmTestResult>("/api/admin/profile-sync/test", { method: "POST", body: JSON.stringify({ endpoint }) })
