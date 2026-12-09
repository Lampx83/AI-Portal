/**
 * Rẽ nhánh khảo sát (bản phía trình duyệt, khớp backend/src/lib/survey-visibility.ts).
 * Câu có show_if = { code, in } chỉ hiện khi câu mang mã `code` đang hiện
 * và người trả lời chọn một trong các phương án `in`.
 */
import type { SurveyAnswer, SurveyShowIf } from "@/lib/api/surveys"

type Q = { id: string; code?: string | null; show_if?: SurveyShowIf | null }

export function visibleQuestionIds(questions: Q[], answers: Record<string, SurveyAnswer | undefined>): Set<string> {
  const visible = new Set<string>()
  const byCode = new Map<string, Q>()
  for (const q of questions) {
    const cond = q.show_if
    let show = true
    if (cond && cond.code && Array.isArray(cond.in) && cond.in.length > 0) {
      const dep = byCode.get(cond.code)
      if (!dep || !visible.has(dep.id)) show = false
      else {
        const a = answers[dep.id]
        const picked = a?.option ? [a.option] : a?.options ?? []
        show = picked.some((p) => cond.in.includes(p))
      }
    }
    if (show) visible.add(q.id)
    if (q.code) byCode.set(q.code, q)
  }
  return visible
}
