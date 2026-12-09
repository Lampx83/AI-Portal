"use client"

import { useMemo, useState } from "react"
import { X, Loader2, Check } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { useToast } from "@/hooks/use-toast"
import {
  submitSurveyResponse,
  logSurveyImpression,
  type ActiveSurvey,
  type SurveyAnswer,
} from "@/lib/api/surveys"
import { markCompleted, markDismissed } from "@/lib/survey-storage"
import { useLanguage } from "@/contexts/language-context"
import { visibleQuestionIds } from "@/lib/survey-visibility"

/** Thang Likert: phương án có id đúng "1".."n" (n = 5 hoặc 7) → hiện thành một hàng ngang. */
function isScaleQuestion(options: { id: string }[]): boolean {
  if (options.length !== 5 && options.length !== 7) return false
  return options.every((o, i) => o.id === String(i + 1))
}

/** Danh sách dài (vd tỉnh/thành) hiện bằng ô chọn thả xuống cho gọn. */
const SELECT_THRESHOLD = 12

interface Props {
  survey: ActiveSurvey
  onClose: (reason: "dismissed" | "completed") => void
}

export function SurveyPopup({ survey, onClose }: Props) {
  const { toast } = useToast()
  const { t } = useLanguage()
  const [answers, setAnswers] = useState<Record<string, SurveyAnswer>>({})
  const [submitting, setSubmitting] = useState(false)
  // Câu đang báo thiếu: viền đỏ + cuộn tới để người trả lời dễ tìm.
  const [errorQid, setErrorQid] = useState<string | null>(null)
  // Nhắc lỗi hiện ngay trong popup (toast có thể bị lớp nền mờ của popup che).
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  const setOption = (qid: string, optionId: string) => {
    if (qid === errorQid) {
      setErrorQid(null)
      setErrorMsg(null)
    }
    setAnswers((a) => ({ ...a, [qid]: { option: optionId, text: a[qid]?.text } }))
  }
  const setText = (qid: string, text: string) =>
    setAnswers((a) => ({ ...a, [qid]: { ...a[qid], text } }))
  const toggleMultiOption = (qid: string, optionId: string, checked: boolean) =>
    setAnswers((a) => {
      const cur = a[qid]?.options ?? []
      const next = checked ? [...new Set([...cur, optionId])] : cur.filter((x) => x !== optionId)
      return { ...a, [qid]: { ...a[qid], options: next } }
    })

  // Rẽ nhánh: chỉ hiện (và chỉ kiểm tra, chỉ gửi) các câu thoả điều kiện show_if.
  const visibleIds = useMemo(() => visibleQuestionIds(survey.questions, answers), [survey.questions, answers])
  const visibleQuestions = survey.questions.filter((q) => visibleIds.has(q.id))

  const dc = survey.display_config || {}
  const position = dc.position ?? "center"
  const dismissible = dc.dismissible !== false

  const handleDismiss = () => {
    markDismissed(survey.id)
    logSurveyImpression(survey.id, "dismissed")
    onClose("dismissed")
  }

  const handleSubmit = async () => {
    // validate required (chỉ các câu đang hiện)
    for (const [qi, q] of visibleQuestions.entries()) {
      // Số thứ tự hiển thị (trùng số đầu câu trên popup) + tên câu, để dễ dò tìm.
      const label = `${qi + 1}. ${q.title}`
      const fail = (title: string) => {
        toast({ title, variant: "destructive" })
        setErrorQid(q.id)
        setErrorMsg(title)
        document.getElementById(`survey-q-${q.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" })
      }
      const ans = answers[q.id]
      if (q.type === "text") {
        if (q.is_required && !ans?.text?.trim()) {
          fail(`${t("survey.pleaseAnswer")}: ${label}`)
          return
        }
        continue
      }
      if (q.type === "multi_choice") {
        const sel = ans?.options ?? []
        if (q.is_required && sel.length === 0) {
          fail(`${t("survey.pleaseSelectAtLeast")}: ${label}`)
          return
        }
        const needsText = sel.some((oid) => q.options.find((o) => o.id === oid)?.allow_text)
        if (needsText && !ans?.text?.trim() && q.is_required) {
          fail(`${t("survey.pleaseFillOtherOption")}: ${label}`)
          return
        }
        continue
      }
      if (q.is_required && !ans?.option) {
        fail(`${t("survey.pleaseAnswer")}: ${label}`)
        return
      }
      if (ans?.option) {
        const opt = q.options.find((o) => o.id === ans.option)
        if (opt?.allow_text && !ans?.text?.trim() && q.is_required) {
          fail(`${t("survey.pleaseFillContentForOption")} "${opt.label}" ${t("survey.forQuestion")}: ${label}`)
          return
        }
      }
    }
    setErrorQid(null)
    setErrorMsg(null)
    setSubmitting(true)
    try {
      const visibleAnswers: Record<string, SurveyAnswer> = {}
      for (const q of visibleQuestions) if (answers[q.id]) visibleAnswers[q.id] = answers[q.id]
      await submitSurveyResponse(survey.id, visibleAnswers)
      markCompleted(survey.id)
      setDone(true)
      logSurveyImpression(survey.id, "completed")
      // Tự đóng sau 1.8s
      setTimeout(() => onClose("completed"), 1800)
    } catch (e: any) {
      toast({ title: t("survey.submitFailed"), description: e?.message, variant: "destructive" })
    } finally {
      setSubmitting(false)
    }
  }

  const containerClass = (() => {
    switch (position) {
      case "bottom_right":
        return "fixed bottom-4 right-4 z-[100] w-[380px] max-w-[calc(100vw-2rem)] max-h-[80vh] rounded-xl bg-background shadow-2xl border flex flex-col animate-in fade-in slide-in-from-bottom-4"
      case "bottom_bar":
        return "fixed bottom-0 left-0 right-0 z-[100] bg-background shadow-2xl border-t max-h-[60vh] flex flex-col animate-in fade-in slide-in-from-bottom-4"
      case "top_bar":
        return "fixed top-0 left-0 right-0 z-[100] bg-background shadow-2xl border-b max-h-[60vh] flex flex-col animate-in fade-in slide-in-from-top-4"
      case "center":
      default:
        return ""
    }
  })()

  if (done) {
    const message = survey.thank_you_message || t("survey.defaultThankYou")
    if (position === "center") {
      return (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4 animate-in fade-in">
          <div className="bg-background rounded-xl shadow-2xl p-6 max-w-sm text-center">
            <Check className="h-12 w-12 mx-auto text-green-600 mb-2" />
            <p className="text-sm">{message}</p>
          </div>
        </div>
      )
    }
    return (
      <div className={containerClass}>
        <div className="p-4 text-center flex items-center justify-center gap-2">
          <Check className="h-5 w-5 text-green-600" />
          <span className="text-sm">{message}</span>
        </div>
      </div>
    )
  }

  const content = (
    <>
      <div className="flex items-start justify-between p-4 pb-2 border-b">
        <div className="min-w-0 flex-1">
          <h3 className="font-semibold text-base truncate">{survey.name}</h3>
          {survey.description && (
            <p className="text-xs text-muted-foreground mt-0.5">{survey.description}</p>
          )}
        </div>
        {dismissible && (
          <Button
            size="icon"
            variant="ghost"
            className="h-7 w-7 -mr-1 -mt-1 flex-shrink-0"
            onClick={handleDismiss}
            aria-label={t("chat.close")}
          >
            <X className="h-4 w-4" />
          </Button>
        )}
      </div>

      <div className="flex-1 overflow-auto p-4 space-y-4">
        {visibleQuestions.map((q, qi) => {
          const ans = answers[q.id]
          return (
            <div
              key={q.id}
              id={`survey-q-${q.id}`}
              className={`space-y-2 ${errorQid === q.id ? "rounded-md ring-2 ring-destructive ring-offset-2" : ""}`}
            >
              <div className="text-base font-semibold text-primary border-l-4 border-primary pl-3 py-1 bg-primary/5 rounded-r">
                {qi + 1}. {q.title}
                {q.is_required && <span className="text-destructive ml-1">*</span>}
              </div>
              {q.description && (
                <div className="text-xs text-muted-foreground">{q.description}</div>
              )}
              {q.type === "text" ? (
                <Textarea
                  value={ans?.text ?? ""}
                  onChange={(e) => setText(q.id, e.target.value)}
                  placeholder={t("survey.answerPlaceholder")}
                  rows={3}
                />
              ) : q.type === "multi_choice" ? (
                <div className="space-y-1.5">
                  <div className="text-xs text-muted-foreground italic">{t("survey.multiChoiceHint")}</div>
                  {q.options.map((opt) => {
                    const sel = ans?.options ?? []
                    const checked = sel.includes(opt.id)
                    return (
                      <div key={opt.id}>
                        <label
                          className={`flex items-center gap-2 p-2 rounded-md border cursor-pointer transition-colors ${
                            checked ? "border-primary bg-primary/5" : "hover:bg-muted/50"
                          }`}
                        >
                          <input
                            type="checkbox"
                            value={opt.id}
                            checked={checked}
                            onChange={(e) => toggleMultiOption(q.id, opt.id, e.target.checked)}
                            className="accent-primary"
                          />
                          <span className="text-sm">{opt.label}</span>
                        </label>
                        {checked && opt.allow_text && (
                          <Textarea
                            value={ans?.text ?? ""}
                            onChange={(e) => setText(q.id, e.target.value)}
                            placeholder={t("survey.pleaseSpecifyPlaceholder")}
                            rows={2}
                            className="mt-1.5 ml-6 w-[calc(100%-1.5rem)]"
                          />
                        )}
                      </div>
                    )
                  })}
                </div>
              ) : isScaleQuestion(q.options) ? (
                <div
                  role="radiogroup"
                  className="grid gap-1.5"
                  style={{ gridTemplateColumns: `repeat(${q.options.length}, minmax(0, 1fr))` }}
                >
                  {q.options.map((opt) => {
                    const checked = ans?.option === opt.id
                    return (
                      <label
                        key={opt.id}
                        className={`flex flex-col items-center gap-1 p-1.5 rounded-md border cursor-pointer text-center transition-colors ${
                          checked ? "border-primary bg-primary/10" : "hover:bg-muted/50"
                        }`}
                      >
                        <input
                          type="radio"
                          name={`q_${q.id}`}
                          value={opt.id}
                          checked={checked}
                          onChange={() => setOption(q.id, opt.id)}
                          className="accent-primary"
                        />
                        <span className="text-sm font-semibold">{opt.id}</span>
                        <span className="text-[11px] leading-tight text-muted-foreground">{opt.label}</span>
                      </label>
                    )
                  })}
                </div>
              ) : q.options.length > SELECT_THRESHOLD && !q.options.some((o) => o.allow_text) ? (
                <select
                  value={ans?.option ?? ""}
                  onChange={(e) => setOption(q.id, e.target.value)}
                  className="w-full rounded-md border bg-background p-2 text-sm"
                >
                  <option value="" disabled>
                    —
                  </option>
                  {q.options.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="space-y-1.5">
                  {q.options.map((opt) => {
                    const checked = ans?.option === opt.id
                    return (
                      <div key={opt.id}>
                        <label
                          className={`flex items-center gap-2 p-2 rounded-md border cursor-pointer transition-colors ${
                            checked ? "border-primary bg-primary/5" : "hover:bg-muted/50"
                          }`}
                        >
                          <input
                            type="radio"
                            name={`q_${q.id}`}
                            value={opt.id}
                            checked={checked}
                            onChange={() => setOption(q.id, opt.id)}
                            className="accent-primary"
                          />
                          <span className="text-sm">{opt.label}</span>
                        </label>
                        {checked && opt.allow_text && (
                          <Textarea
                            value={ans?.text ?? ""}
                            onChange={(e) => setText(q.id, e.target.value)}
                            placeholder={t("survey.pleaseSpecifyPlaceholder")}
                            rows={2}
                            className="mt-1.5 ml-6 w-[calc(100%-1.5rem)]"
                          />
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )
        })}
      </div>

      <div className="p-4 pt-2 border-t flex items-center justify-end gap-2">
        {errorMsg && (
          <button
            type="button"
            role="alert"
            onClick={() =>
              errorQid &&
              document.getElementById(`survey-q-${errorQid}`)?.scrollIntoView({ behavior: "smooth", block: "center" })
            }
            className="mr-auto min-w-0 text-left text-sm font-medium text-destructive line-clamp-2"
          >
            {errorMsg}
          </button>
        )}
        {dismissible && (
          <Button variant="ghost" size="sm" onClick={handleDismiss} disabled={submitting}>
            {t("survey.later")}
          </Button>
        )}
        <Button onClick={handleSubmit} disabled={submitting} className="gap-1">
          {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
          {t("survey.submitAnswers")}
        </Button>
      </div>
    </>
  )

  if (position === "center") {
    return (
      <div
        className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4 animate-in fade-in"
        onClick={(e) => {
          if (dismissible && e.target === e.currentTarget) handleDismiss()
        }}
      >
        <div className="bg-background rounded-xl shadow-2xl w-full max-w-3xl max-h-[85vh] flex flex-col animate-in fade-in zoom-in-95">
          {content}
        </div>
      </div>
    )
  }

  return <div className={containerClass}>{content}</div>
}
