/**
 * Rẽ nhánh khảo sát: tính câu hỏi nào đang hiện theo câu trả lời.
 * Câu có show_if = { code, in } chỉ hiện khi câu mang mã `code` đang hiện
 * và câu trả lời của nó (single: option, multi: options) chứa một phương án trong `in`.
 */
export type SurveyShowIf = { code: string; in: string[] }

type Q = { id: string; code?: string | null; show_if?: SurveyShowIf | null }
type A = { option?: string; options?: string[] } | undefined

export function normalizeShowIf(raw: unknown): SurveyShowIf | null {
  if (!raw || typeof raw !== "object") return null
  const r = raw as { code?: unknown; in?: unknown }
  const code = typeof r.code === "string" ? r.code.trim() : ""
  const list = Array.isArray(r.in) ? r.in.map((x) => String(x)).filter(Boolean) : []
  if (!code || list.length === 0) return null
  return { code, in: list }
}

export function normalizeCode(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  const v = raw.trim().slice(0, 50)
  return v || null
}

/**
 * Trả về tập id câu hỏi đang hiện. `questions` phải theo thứ tự hiển thị;
 * câu điều kiện phải đứng trước câu phụ thuộc (tham chiếu ra sau bị coi là ẩn).
 */
export function visibleQuestionIds(questions: Q[], answers: Record<string, A>): Set<string> {
  const visible = new Set<string>()
  const byCode = new Map<string, Q>()
  for (const q of questions) {
    const cond = normalizeShowIf(q.show_if)
    let show = true
    if (cond) {
      const dep = byCode.get(cond.code)
      if (!dep || !visible.has(dep.id)) show = false
      else {
        const a = answers[dep.id]
        const picked = a?.option ? [a.option] : Array.isArray(a?.options) ? a!.options! : []
        show = picked.some((p) => cond.in.includes(p))
      }
    }
    if (show) visible.add(q.id)
    if (q.code) byCode.set(q.code, q)
  }
  return visible
}
