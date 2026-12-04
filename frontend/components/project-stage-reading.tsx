"use client"

import Link from "next/link"
import { useCallback, useEffect, useState } from "react"
import { Bookmark, BookmarkCheck, BookOpen, ChevronDown, ChevronUp, ExternalLink, Loader2, Search, ThumbsDown } from "lucide-react"
import { MatchText, ReasonChips, type ProjectDialog } from "@/components/suggestion-why"
import { Button } from "@/components/ui/button"
import { useLanguage } from "@/contexts/language-context"
import { useToast } from "@/hooks/use-toast"
import { useTools } from "@/hooks/use-tools"
import { getStageReading, STAGE_IDS, type LitPaper, type StageId, type StageReading } from "@/lib/api/literature"
import { literatureHref } from "@/lib/api/project-context"
import { savePaper } from "@/lib/api/saved-papers"
import { trackEvent } from "@/lib/events"
import { reasonSource } from "@/lib/reason-source"
import { cn } from "@/lib/utils"
import type { Project } from "@/types"

const OPEN_KEY = "stage-reading-open"

/**
 * Thẻ «Nên đọc ở giai đoạn này» ở trang dự án: câu hỏi cần trả lời khi đọc, vài nhóm bài theo chủ đề và phương pháp,
 * tài liệu hướng dẫn không phải bài báo, tài liệu riêng của đơn vị và công cụ của giai đoạn. Thu gọn mặc định, mở mới tải.
 */
export function ProjectStageReading({ project }: { project: Project }) {
  const { t, locale, toolNames } = useLanguage()
  const { toast } = useToast()
  const { tools } = useTools()
  const projectId = project?.id != null ? String(project.id) : ""
  const [open, setOpen] = useState(false)
  const [stage, setStage] = useState<StageId | undefined>(undefined)
  const [data, setData] = useState<StageReading | null>(null)
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const [saved, setSaved] = useState<Record<string, boolean>>({})
  const [hidden, setHidden] = useState<Record<string, boolean>>({})
  const vi = String(locale) === "vi"

  // localStorage chỉ để nhớ thẻ đang mở trên máy này.
  useEffect(() => {
    try {
      setOpen(localStorage.getItem(OPEN_KEY) === "1")
    } catch {
      /* bỏ qua */
    }
  }, [])

  useEffect(() => {
    setStage(undefined)
    setData(null)
    setSaved({})
    setHidden({})
  }, [projectId, project.lifecycle, project.research_context])

  const load = useCallback(() => {
    if (!projectId) return () => {}
    let off = false
    setLoading(true)
    setFailed(false)
    getStageReading(projectId, stage)
      .then((r) => !off && setData(r))
      .catch(() => !off && setFailed(true))
      .finally(() => !off && setLoading(false))
    return () => {
      off = true
    }
  }, [projectId, stage])

  useEffect(() => {
    if (!open) return
    return load()
    // project.lifecycle/research_context đổi thì tải lại
  }, [open, load, project.lifecycle, project.research_context])

  const toggle = () => {
    const next = !open
    setOpen(next)
    try {
      localStorage.setItem(OPEN_KEY, next ? "1" : "0")
    } catch {
      /* bỏ qua */
    }
  }

  const save = async (p: LitPaper) => {
    try {
      await savePaper({
        paper: { key: p.key, doi: p.doi, title: p.title, authors: p.authors, year: p.year, venue: p.venue, url: p.url, oaUrl: p.oaUrl },
        abstract: p.abstract,
        source: p.sources[0],
        projectId,
      })
      setSaved((s) => ({ ...s, [p.key]: true }))
    } catch {
      toast({ title: t("lit.saveFailed"), variant: "destructive" })
    }
  }

  const dismiss = (p: LitPaper) => {
    setHidden((h) => ({ ...h, [p.key]: true }))
    trackEvent({ type: "suggestion_feedback", objectType: "paper", objectId: p.key, payload: { value: -1, surface: "stage_reading" } })
    toast({ title: t("sread.hidden") })
  }
  const edit = (event: ProjectDialog) => window.dispatchEvent(new CustomEvent(event, { detail: project }))

  const groups = (data?.groups ?? []).map((g) => ({ ...g, papers: g.papers.filter((p) => !hidden[p.key]) })).filter((g) => g.papers.length)
  const shownStage = stage ?? data?.stage
  const stageTools = (data?.tools ?? []).filter((x) => tools.some((y) => y.alias === x.alias))
  const heading = "mb-1 text-sm font-semibold"

  return (
    <section aria-label={t("sread.title")} className="mb-5 w-full rounded-xl border border-gray-200 bg-white/60 p-4 text-left shadow-sm dark:border-gray-700 dark:bg-gray-800/30">
      <button type="button" className="flex w-full items-center justify-between gap-2" aria-expanded={open} onClick={toggle}>
        <span className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-gray-700 dark:text-gray-300">
          <BookOpen className="h-4 w-4" aria-hidden />
          {t("sread.title")}
        </span>
        {open ? <ChevronUp className="h-4 w-4" aria-hidden /> : <ChevronDown className="h-4 w-4" aria-hidden />}
      </button>

      {open && (
        <div className="mt-3 space-y-4">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("lit.stage")}>
            {STAGE_IDS.map((id) => (
              <button
                key={id}
                type="button"
                aria-pressed={shownStage === id}
                onClick={() => setStage(id)}
                className={cn("rounded-full border px-3 py-1 text-xs", shownStage === id ? "border-primary bg-primary/10 font-medium text-primary" : "hover:border-primary/50")}
              >
                {t(`lifecycle.stage.${id}.short`)}
                {data?.currentStage === id ? ` · ${t("sread.current")}` : ""}
              </button>
            ))}
          </div>

          {loading && (
            <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              {t("sread.loading")}
            </p>
          )}
          {failed && (
            <p role="alert" className="text-sm text-destructive">
              {t("sread.error")}{" "}
              <button type="button" className="underline" onClick={() => void load()}>
                {t("sread.retry")}
              </button>
            </p>
          )}

          {data && !loading && (
            <>
              <div>
                <h3 className={heading}>{t("sread.questions")}</h3>
                <ul className="list-disc space-y-0.5 pl-5 text-sm">
                  {data.questions.map((x) => (
                    <li key={x.en}>{vi ? x.vi : x.en}</li>
                  ))}
                </ul>
              </div>

              {data.reason === "no_topic" && <p className="text-sm text-muted-foreground">{t("sread.noTopic")}</p>}
              {data.reason !== "no_topic" && groups.length === 0 && <p className="text-sm text-muted-foreground">{t("sread.noPapers")}</p>}

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                <span className="text-muted-foreground">{t("sread.basis")}</span>
                <button type="button" className="font-medium text-primary underline underline-offset-2" onClick={() => edit("open-project-context")}>
                  {t("sread.editKeywords")}
                </button>
                <button type="button" className="font-medium text-primary underline underline-offset-2" onClick={() => edit("open-project-lifecycle")}>
                  {t("sread.editStage")}
                </button>
              </div>

              {groups.map((g) => (
                <div key={g.id}>
                  <h3 className="text-sm font-semibold">{t(`sread.group.${g.id}`)}</h3>
                  <p className="mb-1 text-xs text-muted-foreground">{t("sread.query").split("{q}").join(g.query)}</p>
                  <ul className="space-y-2">
                    {g.papers.map((p) => {
                      const href = p.oaUrl || p.url
                      return (
                        <li key={p.key} className="flex items-start gap-2 text-sm">
                          <div className="min-w-0 flex-1">
                            {href ? (
                              <a
                                href={href}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="font-medium hover:underline"
                                onClick={() => trackEvent({ type: "paper_open", objectType: "paper", objectId: p.key, payload: { title: p.title, surface: "stage_reading" } })}
                              >
                                {p.title}
                              </a>
                            ) : (
                              <span className="font-medium">{p.title}</span>
                            )}
                            <p className="text-xs text-muted-foreground">
                              {[
                                p.authors.slice(0, 3).join(", ") + (p.authors.length > 3 ? "…" : ""),
                                p.year,
                                p.venue,
                                p.citationCount ? t("sread.cited").split("{n}").join(String(p.citationCount)) : "",
                                p.isOpenAccess ? t("sread.openAccess") : "",
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            </p>
                            {p.match && (
                              <p className="text-xs text-muted-foreground">
                                <MatchText match={p.match} />
                              </p>
                            )}
                            <ReasonChips reasons={p.reasons.filter((r) => reasonSource(r))} projectId={projectId} />
                          </div>
                          <Button type="button" variant="ghost" size="icon" className="h-8 w-8 shrink-0" disabled={saved[p.key]} onClick={() => void save(p)} aria-label={t("sread.save")} title={t("sread.save")}>
                            {saved[p.key] ? <BookmarkCheck className="h-4 w-4 text-primary" /> : <Bookmark className="h-4 w-4" />}
                          </Button>
                          <Button type="button" variant="ghost" size="icon" className="h-8 w-8 shrink-0" onClick={() => dismiss(p)} aria-label={t("sread.hide")} title={t("sread.hide")}>
                            <ThumbsDown className="h-4 w-4" />
                          </Button>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              ))}

              <div>
                <h3 className={heading}>{t("sread.guides")}</h3>
                <ul className="space-y-1 text-sm">
                  {[...data.resources.map((r) => ({ title: r.title, url: r.url, note: r.note ?? "" })), ...data.guides.map((g) => ({ title: g.title, url: g.url, note: vi ? g.why.vi : g.why.en }))].map((r) => (
                    <li key={r.url}>
                      <a href={r.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium hover:underline">
                        {r.title}
                        <ExternalLink className="h-3 w-3" aria-hidden />
                      </a>
                      {r.note && <span className="text-muted-foreground"> · {r.note}</span>}
                    </li>
                  ))}
                </ul>
              </div>

              <div className="flex flex-wrap gap-2">
                <Button asChild size="sm" variant="outline" className="h-8 gap-1.5">
                  <Link href={literatureHref("", projectId)}>
                    <Search className="h-3.5 w-3.5" />
                    {t("sread.searchMore")}
                  </Link>
                </Button>
                {stageTools.map((x) => (
                  <Button key={x.alias} asChild size="sm" variant="outline" className="h-8">
                    <Link href={`/tools/${encodeURIComponent(x.alias)}?rid=${encodeURIComponent(projectId)}`}>{toolNames[x.alias] ?? t(`lifecycle.tool.${x.alias}`)}</Link>
                  </Button>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">{t("sread.disclaimer")}</p>
            </>
          )}
        </div>
      )}
    </section>
  )
}
