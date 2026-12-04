// API quyền riêng tư và dữ liệu cá nhân (/api/privacy)
import { API_CONFIG } from "@/lib/config"

const base = () => API_CONFIG.baseUrl.replace(/\/+$/, "")

export type PrivacyState = { behaviorTracking: boolean; eventCount: number; consentAckAt: string | null }

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${base()}/api/privacy${path}`, {
    credentials: "include",
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error((data as { error?: string }).error || `HTTP ${res.status}`)
  return data as T
}

export const getPrivacy = () => call<PrivacyState>("")

export const setPrivacy = (body: { behaviorTracking?: boolean; acknowledge?: boolean }) =>
  call<{ behaviorTracking: boolean; consentAckAt: string | null }>("", { method: "PUT", body: JSON.stringify(body) })

export type LevelId = "identity" | "profile" | "behaviour" | "project"
export type PersonalLevel = {
  id: LevelId
  enabled: boolean
  items: { key: string; labelVi: string; labelEn: string; value: string; valueEn?: string }[]
}

export const getLevels = () => call<{ levels: PersonalLevel[]; completeness: number }>("/levels")

export const setLevel = (level: LevelId, enabled: boolean) =>
  call<{ levels: Record<LevelId, boolean> }>("/levels", { method: "PUT", body: JSON.stringify({ level, enabled }) })

export const resetBehavior =() => call<{ eventsReset: number; interestsReset: number }>("/reset-behavior", { method: "POST" })

/** Tải JSON dữ liệu cá nhân về máy (tạo tệp từ phản hồi). */
export async function downloadMyData(): Promise<void> {
  const res = await fetch(`${base()}/api/privacy/export`, { credentials: "include" })
  if (!res.ok) {
    const data = await res.json().catch(() => ({}))
    throw new Error((data as { error?: string }).error || `HTTP ${res.status}`)
  }
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = `du-lieu-ca-nhan-${new Date().toISOString().slice(0, 10)}.json`
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}
