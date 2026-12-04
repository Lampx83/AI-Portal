"use client"

import { useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { useLanguage } from "@/contexts/language-context"
import { usePadvText } from "@/lib/padv-text"
import { updateSavedPaper, type SavedPaper } from "@/lib/api/saved-papers"
import { createAutosaver, type Autosaver, type SaveState } from "@/lib/project-autosave"

type Body = { note: string | null; tags: string[] }

const parseTags = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean)

/** Ghi chú và thẻ của một bài đã lưu: gõ là tự lưu. */
export function SavedPaperNotes({ paper, onSaved, onError }: { paper: SavedPaper; onSaved: (p: SavedPaper) => void; onError: (e: unknown) => void }) {
  const { t } = useLanguage()
  const p = usePadvText()
  const [draft, setDraft] = useState({ note: paper.note ?? "", tags: paper.tags.join(", ") })
  const [state, setState] = useState<SaveState>("idle")
  const draftRef = useRef(draft)
  const savedRef = useRef<Body>({ note: paper.note?.trim() || null, tags: paper.tags })
  const callbacks = useRef({ onSaved, onError })
  callbacks.current = { onSaved, onError }
  const saverRef = useRef<Autosaver | null>(null)
  if (!saverRef.current) {
    saverRef.current = createAutosaver<Body>({
      delayMs: 800,
      next: () => {
        const body: Body = { note: draftRef.current.note.trim() || null, tags: parseTags(draftRef.current.tags) }
        if (JSON.stringify(body) === JSON.stringify(savedRef.current)) return null
        return { patch: body, commit: () => void (savedRef.current = body) }
      },
      send: async (body) => callbacks.current.onSaved(await updateSavedPaper(paper.id, body)),
      onState: (s, e) => {
        setState(s)
        if (e) callbacks.current.onError(e)
      },
    })
  }
  const saver = saverRef.current

  // Rời trang hay đổi bộ lọc khi đang gõ dở: gửi nốt phần còn lại.
  useEffect(() => () => void saver.flush(), [saver])

  const unsaved = state === "pending" || state === "saving" || state === "error"
  useEffect(() => {
    if (!unsaved) return
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ""
    }
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [unsaved])

  const change = (patch: Partial<typeof draft>) => {
    draftRef.current = { ...draftRef.current, ...patch }
    setDraft(draftRef.current)
    saver.schedule()
  }

  return (
    <div className="space-y-2">
      <label className="block text-xs font-medium">
        {t("pdata.saved.note")}
        <Textarea className="mt-1 resize-y" rows={3} maxLength={2000} value={draft.note} onChange={(e) => change({ note: e.target.value })} onBlur={() => void saver.flush()} />
      </label>
      <label className="block text-xs font-medium">
        {t("pdata.saved.tags")}
        <Input className="mt-1" value={draft.tags} maxLength={400} placeholder={t("pdata.saved.tagsPlaceholder")} onChange={(e) => change({ tags: e.target.value })} onBlur={() => void saver.flush()} />
      </label>
      <p role="status" className="flex min-h-4 items-center gap-2 text-xs text-muted-foreground">
        {state === "idle" && p("padv.auto.hint")}
        {(state === "pending" || state === "saving") && p("padv.auto.saving")}
        {state === "saved" && `✓ ${p("padv.auto.saved")}`}
        {state === "error" && (
          <>
            <span className="text-red-600">{p("padv.auto.failed")}</span>
            <Button type="button" size="sm" variant="outline" className="h-6 px-2 text-xs" onClick={() => void saver.flush()}>
              {p("padv.auto.retry")}
            </Button>
          </>
        )}
      </p>
    </div>
  )
}
