// API bài báo đã lưu (/api/saved-papers). Dùng cả bởi trang tra cứu (nút Lưu / «Đã lưu»).
import { API_CONFIG } from "@/lib/config"

const base = () => API_CONFIG.baseUrl.replace(/\/+$/, "")

export type SavedPaper = {
  id: string
  key: string
  doi?: string
  title: string
  authors: string[]
  year?: number
  venue?: string
  url?: string
  oaUrl?: string
  abstract?: string
  source?: string
  projectId?: string
  note?: string
  tags: string[]
  /** false = thành viên khác lưu vào dự án chung (chỉ xem) */
  isMine?: boolean
  savedBy?: string
  createdAt: string
  updatedAt: string
}

/** Tối thiểu để lưu một bài (khớp PaperRef ở backend, thêm abstract/nguồn). */
export type SavePaperInput = {
  paper: {
    key: string
    doi?: string
    title: string
    authors?: string[]
    year?: number
    venue?: string
    url?: string
    oaUrl?: string
  }
  abstract?: string
  source?: string
  note?: string
  tags?: string[]
  projectId?: string
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${base()}/api/saved-papers${path}`, {
    credentials: "include",
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error((data as { error?: string }).error || `HTTP ${res.status}`)
  return data as T
}

export function listSavedPapers(params: { projectId?: string; q?: string; limit?: number; offset?: number } = {}) {
  const sp = new URLSearchParams()
  if (params.projectId) sp.set("projectId", params.projectId)
  if (params.q) sp.set("q", params.q)
  if (params.limit) sp.set("limit", String(params.limit))
  if (params.offset) sp.set("offset", String(params.offset))
  const qs = sp.toString()
  return call<{ items: SavedPaper[]; total: number }>(qs ? `?${qs}` : "")
}

export const savePaper = (input: SavePaperInput) => call<{ item: SavedPaper }>("", { method: "POST", body: JSON.stringify(input) }).then((d) => d.item)

export const updateSavedPaper = (id: string, body: { note?: string | null; tags?: string[]; projectId?: string | null }) =>
  call<{ item: SavedPaper }>(`/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(body) }).then((d) => d.item)

export const removeSavedPaper = (id: string) => call<{ ok: boolean }>(`/${encodeURIComponent(id)}`, { method: "DELETE" })

/** Khoá nào đã lưu (tối đa 100/lần). Lỗi → mảng rỗng (giao diện ẩn nút «Đã lưu», không vỡ trang). */
export async function checkSaved(keys: string[]): Promise<{ saved: string[]; ids: Record<string, string> }> {
  try {
    return await call<{ saved: string[]; ids: Record<string, string> }>("/check", { method: "POST", body: JSON.stringify({ keys: keys.slice(0, 100) }) })
  } catch {
    return { saved: [], ids: {} }
  }
}
