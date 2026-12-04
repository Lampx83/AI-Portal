"use client"

import { useState } from "react"
import { HelpCircle, Pencil } from "lucide-react"
import { Button } from "@/components/ui/button"
import { usePadvText } from "@/lib/padv-text"
import type { Project } from "@/types"

/** Dài hơn mức này thì thu gọn, bấm để xem hết. */
const CLAMP_CHARS = 420

/** Câu hỏi nghiên cứu hiện ngay ở màn hình chính của dự án, mọi thành viên đều thấy. */
export function ProjectResearchQuestionCard({ project }: { project: Project }) {
  const p = usePadvText()
  const [open, setOpen] = useState(false)
  const question = project.research_context?.researchQuestion?.trim() ?? ""
  const canEdit = (project.my_role ?? (project.is_shared ? "viewer" : "owner")) !== "viewer"
  const long = question.length > CLAMP_CHARS || question.split("\n").length > 6

  const openContext = () => window.dispatchEvent(new CustomEvent("open-project-context", { detail: project }))

  if (!question && !canEdit) return null

  return (
    <section className="mb-4 w-full max-w-2xl rounded-xl border border-gray-200 bg-white/50 p-4 text-left dark:border-gray-700 dark:bg-gray-800/30" data-testid="project-rq-card">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-gray-100">
          <HelpCircle className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
          {p("padv.rqCard.title")}
        </h2>
        <Button type="button" variant="ghost" size="sm" className="h-7 shrink-0 gap-1.5 px-2 text-xs" onClick={openContext}>
          <Pencil className="h-3.5 w-3.5" />
          {p(!canEdit ? "padv.rqCard.view" : question ? "padv.rqCard.edit" : "padv.rqCard.add")}
        </Button>
      </div>
      {question ? (
        <>
          <p className={`mt-2 whitespace-pre-line break-words text-sm leading-relaxed text-gray-700 dark:text-gray-300 ${long && !open ? "line-clamp-6" : ""}`}>{question}</p>
          {long && (
            <button type="button" className="mt-1 text-xs font-medium text-primary hover:underline" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
              {p(open ? "padv.rqCard.less" : "padv.rqCard.more")}
            </button>
          )}
        </>
      ) : (
        <p className="mt-2 text-sm text-muted-foreground">{p("padv.rqCard.empty")}</p>
      )}
    </section>
  )
}
