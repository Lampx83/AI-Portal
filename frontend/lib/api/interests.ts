// API sở thích nghiên cứu của chính người dùng (/api/interests)
import { API_CONFIG } from "@/lib/config"

const base = () => API_CONFIG.baseUrl.replace(/\/+$/, "")

export type InterestStatus = "active" | "confirmed" | "rejected"

export type Interest = {
  id: string
  topicKey: string
  label: string
  weight: number
  source: "declared" | "inferred"
  status: InterestStatus
  /** Lý do ngắn («tìm kiếm "..." 3 lần»). */
  evidence: string[]
  updatedAt: string
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${base()}/api/interests${path}`, {
    credentials: "include",
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error((data as { error?: string }).error || `HTTP ${res.status}`)
  return data as T
}

export const listInterests = () => call<{ items: Interest[] }>("").then((d) => d.items ?? [])
export const refreshInterests = () => call<{ inferred: number; items: Interest[] }>("/refresh", { method: "POST" })
export const addInterest = (label: string) => call<{ item: Interest }>("", { method: "POST", body: JSON.stringify({ label }) }).then((d) => d.item)
export type InterestPriority = "high" | "medium" | "low"
/** Cùng ngưỡng với backend/src/lib/interests/priority.ts. */
export const priorityOf = (weight: number): InterestPriority => (weight >= 0.95 ? "high" : weight >= 0.5 ? "medium" : "low")

export const updateInterest = (id: string, body: { label?: string; status?: InterestStatus; priority?: InterestPriority }) =>
  call<{ item: Interest }>(`/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(body) }).then((d) => d.item)
export const deleteInterest = (id: string) => call<{ ok: boolean }>(`/${encodeURIComponent(id)}`, { method: "DELETE" })
