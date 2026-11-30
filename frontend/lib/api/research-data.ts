/** Admin API: dữ liệu nghiên cứu (tổng hợp sự kiện, thử nghiệm đối chứng, xuất CSV ẩn danh). */
import { adminFetch, adminJson } from "@/lib/api/admin"

export type ResearchSummary = {
  range: { from: string; to: string }
  experiment: { key: string; enabled: boolean; ratio: number; assignments: { arm: string; users: number }[] }
  totals: { events: number; users: number }
  byType: { type: string; events: number; users: number }[]
  byDay: { day: string; events: number; users: number }[]
  byArm: {
    arm: string
    events: number
    users: number
    searches: number
    likes: number
    dislikes: number
    saves: number
    opens: number
    ratedCount: number
    likeRate: number | null
  }[]
}

export const getResearchSummary = (days = 30) => adminJson<ResearchSummary>(`/api/admin/research-data/summary?days=${encodeURIComponent(String(days))}`)

export const saveExperiment = (body: { enabled?: boolean; ratio?: number }) =>
  adminJson<{ key: string; enabled: boolean; ratio: number }>("/api/admin/research-data/experiment", { method: "PUT", body: JSON.stringify(body) })

/** Tải CSV ẩn danh (user_id băm HMAC; câu truy vấn chỉ khi includeQueries). */
export async function downloadResearchCsv(days: number, includeQueries: boolean): Promise<void> {
  const qs = `days=${encodeURIComponent(String(days))}${includeQueries ? "&includeQueries=1" : ""}`
  const res = await adminFetch(`/api/admin/research-data/export.csv?${qs}`)
  if (!res.ok) {
    const data = await res.json().catch(() => ({}))
    throw new Error((data as { error?: string }).error || `HTTP ${res.status}`)
  }
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = `su-kien-an-danh-${days}-ngay.csv`
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}
