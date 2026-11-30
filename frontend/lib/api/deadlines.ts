// API lịch hạn: người dùng (/api/deadlines) và quản trị (/api/admin/deadlines)
import { API_CONFIG } from "@/lib/config"

const base = () => API_CONFIG.baseUrl.replace(/\/+$/, "")

export type DeadlineScope = "school" | "faculty" | "department"

/** Hạn áp dụng cho người dùng hiện tại. daysLeft âm = đã quá hạn. */
export interface MyDeadline {
  id: string
  title: string
  description: string | null
  dueDate: string
  daysLeft: number
  scope: DeadlineScope
  unitLabel: string | null
  projectType: string | null
  linkUrl: string | null
}

/** Hàng quản trị (theo cột DB). */
export interface AdminDeadline {
  id: string
  title: string
  description: string | null
  due_date: string
  scope: DeadlineScope
  unit_key: string | null
  project_type: string | null
  link_url: string | null
  created_at: string
  updated_at: string
  archived_at: string | null
}

export interface AdminDeadlineInput {
  title: string
  description?: string | null
  due_date: string
  scope: DeadlineScope
  unit_key?: string | null
  project_type?: string | null
  link_url?: string | null
}

function apiError(data: unknown, status: number): string {
  const d = (data ?? {}) as { error?: string; message?: string }
  return d.error || d.message || `HTTP ${status}`
}

async function json<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(apiError(data, res.status))
  return data as T
}

export async function getMyDeadlines(pastDays = 14): Promise<{ today: string; deadlines: MyDeadline[] }> {
  const res = await fetch(`${base()}/api/deadlines/mine?pastDays=${pastDays}`, { credentials: "include", cache: "no-store" })
  if (res.status === 401) return { today: "", deadlines: [] }
  const d = await json<{ today?: string; deadlines?: MyDeadline[] }>(res)
  return { today: d.today ?? "", deadlines: Array.isArray(d.deadlines) ? d.deadlines : [] }
}

export async function adminListDeadlines(includeArchived: boolean): Promise<AdminDeadline[]> {
  const res = await fetch(`${base()}/api/admin/deadlines?includeArchived=${includeArchived ? 1 : 0}`, { credentials: "include", cache: "no-store" })
  const d = await json<{ deadlines?: AdminDeadline[] }>(res)
  return d.deadlines ?? []
}

export async function adminCreateDeadline(body: AdminDeadlineInput): Promise<AdminDeadline> {
  const res = await fetch(`${base()}/api/admin/deadlines`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  return (await json<{ deadline: AdminDeadline }>(res)).deadline
}

export async function adminUpdateDeadline(id: string, body: Partial<AdminDeadlineInput>): Promise<AdminDeadline> {
  const res = await fetch(`${base()}/api/admin/deadlines/${encodeURIComponent(id)}`, {
    method: "PATCH",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  return (await json<{ deadline: AdminDeadline }>(res)).deadline
}

export async function adminArchiveDeadline(id: string, archived: boolean): Promise<AdminDeadline> {
  const res = await fetch(`${base()}/api/admin/deadlines/${encodeURIComponent(id)}/${archived ? "archive" : "restore"}`, {
    method: "POST",
    credentials: "include",
  })
  return (await json<{ deadline: AdminDeadline }>(res)).deadline
}
