"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { AlertOctagon, AlertTriangle, Info, RefreshCw, Search } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useToast } from "@/hooks/use-toast"
import { usePadvText, useIsVi } from "@/lib/padv-text"
import { dismissAdvice, getProjectAdvice, literatureHref, type Advice, type AdviceSeverity } from "@/lib/api/project-context"

interface Props {
  projectId: string
  /** Tăng giá trị này để tải lại gợi ý (ví dụ sau khi lưu bối cảnh). */
  refreshKey?: number
  /** Gọi khi người dùng bấm sang trang khác (ví dụ để đóng hộp thoại chứa panel). */
  onNavigate?: () => void
}

const STYLE: Record<AdviceSeverity, { box: string; Icon: typeof Info; labelKey: string }> = {
  error: { box: "border-red-300 bg-red-50 dark:border-red-900/60 dark:bg-red-950/30", Icon: AlertOctagon, labelKey: "padv.advice.sev.error" },
  warn: { box: "border-amber-300 bg-amber-50 dark:border-amber-900/60 dark:bg-amber-950/30", Icon: AlertTriangle, labelKey: "padv.advice.sev.warn" },
  info: { box: "border-sky-300 bg-sky-50 dark:border-sky-900/60 dark:bg-sky-950/30", Icon: Info, labelKey: "padv.advice.sev.info" },
}

export function ProjectAdvicePanel({ projectId, refreshKey = 0, onNavigate }: Props) {
  const p = usePadvText()
  const isVi = useIsVi()
  const { toast } = useToast()
  const [items, setItems] = useState<Advice[] | null>(null)
  const [dismissedCount, setDismissedCount] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const r = await getProjectAdvice(projectId)
      setItems(r.advice)
      setDismissedCount(r.dismissedCount)
    } catch (e) {
      setItems(null)
      setError((e as Error)?.message || p("padv.advice.loadFailed"))
    } finally {
      setLoading(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId])

  useEffect(() => {
    void load()
  }, [load, refreshKey])

  const dismiss = async (a: Advice) => {
    setBusy(a.id)
    try {
      await dismissAdvice(projectId, a.id)
      setItems((cur) => (cur ? cur.filter((x) => x.id !== a.id) : cur))
      setDismissedCount((n) => n + 1)
    } catch (e) {
      toast({ title: p("padv.advice.dismissFailed"), description: (e as Error)?.message, variant: "destructive" })
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="space-y-3" data-testid="project-advice-panel" aria-live="polite">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold">{p("padv.advice.title")}</h3>
          <p className="mt-1 text-sm text-muted-foreground">{p("padv.advice.subtitle")}</p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={() => void load()} disabled={loading} className="shrink-0 gap-1.5">
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          {p("padv.advice.refresh")}
        </Button>
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}
      {!error && items && items.length === 0 && <p className="rounded-md border border-dashed px-3 py-4 text-sm text-muted-foreground">{p("padv.advice.none")}</p>}

      <ul className="space-y-2">
        {(items ?? []).map((a) => {
          const st = STYLE[a.severity]
          const Icon = st.Icon
          return (
            <li key={a.id} className={`rounded-md border p-3 ${st.box}`} data-advice-id={a.id}>
              <div className="flex items-start gap-2">
                <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wide">{p(st.labelKey)}</span>
                    <span className="text-sm font-medium">{isVi ? a.titleVi : a.titleEn}</span>
                  </div>
                  <p className="mt-1 whitespace-pre-line text-sm text-foreground/80">{isVi ? a.detailVi : a.detailEn}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {a.literatureQuery && (
                      <Button asChild size="sm" variant="outline" className="h-8 gap-1.5">
                        <Link href={literatureHref(a.literatureQuery, projectId)} onClick={() => onNavigate?.()}>
                          <Search className="h-3.5 w-3.5" />
                          {p("padv.advice.findPapers")}
                        </Link>
                      </Button>
                    )}
                    <Button type="button" size="sm" variant="ghost" className="h-8" disabled={busy === a.id} onClick={() => void dismiss(a)}>
                      {p("padv.advice.dismiss")}
                    </Button>
                  </div>
                </div>
              </div>
            </li>
          )
        })}
      </ul>
      {dismissedCount > 0 && <p className="text-xs text-muted-foreground">{p("padv.advice.dismissedN", { n: dismissedCount })}</p>}
    </section>
  )
}
