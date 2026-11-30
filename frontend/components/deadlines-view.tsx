"use client"

import { useEffect, useState } from "react"
import { CalendarClock, ExternalLink } from "lucide-react"
import { Button } from "@/components/ui/button"
import { usePadvText } from "@/lib/padv-text"
import { formatDueDate } from "@/lib/project-lifecycle"
import { getMyDeadlines, type MyDeadline } from "@/lib/api/deadlines"

function daysText(p: ReturnType<typeof usePadvText>, d: number): string {
  if (d === 0) return p("padv.dl.today")
  if (d === 1) return p("padv.dl.tomorrow")
  if (d > 1) return p("padv.dl.inDays", { n: d })
  return p("padv.dl.overdueDays", { n: Math.abs(d) })
}

function badgeClass(d: number): string {
  if (d < 0) return "bg-red-100 text-red-800 dark:bg-red-950/50 dark:text-red-200"
  if (d <= 1) return "bg-amber-100 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200"
  if (d <= 7) return "bg-sky-100 text-sky-900 dark:bg-sky-950/50 dark:text-sky-200"
  return "bg-muted text-muted-foreground"
}

function Row({ d, p }: { d: MyDeadline; p: ReturnType<typeof usePadvText> }) {
  const scope = d.scope === "school" ? p("padv.dl.scope.school") : d.unitLabel ? p("padv.dl.scope.unit", { unit: d.unitLabel }) : p("padv.dl.scope.unitGeneric")
  return (
    <li className="flex flex-col gap-2 rounded-lg border bg-card p-4 sm:flex-row sm:items-start sm:justify-between" data-testid="deadline-row">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{d.title}</span>
          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${badgeClass(d.daysLeft)}`}>{daysText(p, d.daysLeft)}</span>
        </div>
        <div className="mt-1 text-sm text-muted-foreground">
          {p("padv.dl.dueOn", { date: formatDueDate(d.dueDate) })} · {scope}
        </div>
        {d.description && <p className="mt-2 whitespace-pre-line text-sm text-foreground/80">{d.description}</p>}
      </div>
      {d.linkUrl && (
        <Button asChild size="sm" variant="outline" className="shrink-0 gap-1.5">
          <a href={d.linkUrl} target="_blank" rel="noopener noreferrer">
            <ExternalLink className="h-3.5 w-3.5" />
            {p("padv.dl.openLink")}
          </a>
        </Button>
      )}
    </li>
  )
}

export function DeadlinesView() {
  const p = usePadvText()
  const [items, setItems] = useState<MyDeadline[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    getMyDeadlines(14)
      .then((r) => alive && setItems(r.deadlines))
      .catch((e) => alive && setError((e as Error)?.message || p("padv.dl.loadFailed")))
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const upcoming = (items ?? []).filter((d) => d.daysLeft >= 0)
  const past = (items ?? []).filter((d) => d.daysLeft < 0).sort((a, b) => b.daysLeft - a.daysLeft)

  return (
    <div className="space-y-6">
      <header>
        <h1 className="flex items-center gap-2 text-2xl font-semibold">
          <CalendarClock className="h-6 w-6" aria-hidden />
          {p("padv.dl.title")}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">{p("padv.dl.subtitle")}</p>
      </header>

      {error && <p className="text-sm text-red-600">{error}</p>}
      {!error && items === null && <p className="text-sm text-muted-foreground">{p("padv.loading")}</p>}
      {!error && items !== null && upcoming.length === 0 && past.length === 0 && (
        <p className="rounded-md border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">{p("padv.dl.empty")}</p>
      )}

      {upcoming.length > 0 && (
        <section aria-label={p("padv.dl.upcoming")} className="space-y-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">{p("padv.dl.upcoming")}</h2>
          <ul className="space-y-2">
            {upcoming.map((d) => (
              <Row key={d.id} d={d} p={p} />
            ))}
          </ul>
        </section>
      )}

      {past.length > 0 && (
        <section aria-label={p("padv.dl.recentPast")} className="space-y-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">{p("padv.dl.recentPast")}</h2>
          <ul className="space-y-2 opacity-80">
            {past.map((d) => (
              <Row key={d.id} d={d} p={p} />
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
