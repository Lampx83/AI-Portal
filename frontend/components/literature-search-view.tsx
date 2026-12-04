"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useSearchParams } from "next/navigation"
import { BookOpen, ChevronDown, ChevronUp, ExternalLink, Loader2, Search, ThumbsDown, ThumbsUp, Bookmark, BookmarkCheck, Unlock } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { InfoTip } from "@/components/ui/info-tip"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useToast } from "@/hooks/use-toast"
import { useLanguage } from "@/contexts/language-context"
import { getProjects, type ProjectRow } from "@/lib/api/projects"
import { checkSaved, removeSavedPaper, savePaper } from "@/lib/api/saved-papers"
import {
  getRecommendations,
  LIT_SOURCES,
  LIT_TYPES,
  searchPapers,
  STAGE_IDS,
  type LitPaper,
  type LitSearchResult,
  type LitSourceId,
  type LitType,
  type Recommendation,
  type SourceStatus,
  type StageId,
} from "@/lib/api/literature"
import { trackEvent } from "@/lib/events"
import { externalSearchLinks, scholarTitleUrl } from "@/lib/literature-external"

const PAGE_SIZE = 20

const AUTO = "__auto"
const NONE = "__none"

function fill(s: string, vars: Record<string, string | number>): string {
  let out = s
  for (const [k, v] of Object.entries(vars)) out = out.split(`{${k}}`).join(String(v))
  return out
}

function stageOfProject(p: ProjectRow | undefined): StageId | undefined {
  const idx = p?.lifecycle?.currentStage
  return typeof idx === "number" ? STAGE_IDS[idx] : undefined
}

function statusTone(s: SourceStatus): string {
  if (s.ok) return "border-emerald-500/40 text-emerald-700 dark:text-emerald-400"
  if (s.code === "disabled") return "border-muted-foreground/30 text-muted-foreground"
  return "border-amber-500/50 text-amber-700 dark:text-amber-400"
}

export function LiteratureSearchView({
  embedded = false,
  fixedSources,
  hideRecommendations = false,
}: {
  /** Nằm trong tab của công cụ: bỏ tiêu đề trang. */
  embedded?: boolean
  /** Nguồn do thanh tab quyết định: ẩn ô chọn nguồn, đổi nguồn thì tìm lại câu vừa tìm. */
  fixedSources?: LitSourceId[]
  hideRecommendations?: boolean
} = {}) {
  const { t } = useLanguage()
  const { toast } = useToast()
  const params = useSearchParams()

  const [q, setQ] = useState(params?.get("q") ?? "")
  const [projects, setProjects] = useState<ProjectRow[]>([])
  const [projectId, setProjectId] = useState<string>(params?.get("projectId") ?? NONE)
  const [stage, setStage] = useState<string>(AUTO)
  const [oaOnly, setOaOnly] = useState(false)
  const [yearFrom, setYearFrom] = useState("")
  const [yearTo, setYearTo] = useState("")
  const [types, setTypes] = useState<LitType[]>([])
  const [sources, setSources] = useState<LitSourceId[]>([...LIT_SOURCES])
  const [page, setPage] = useState(1)

  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<LitSearchResult | null>(null)
  const [lastQuery, setLastQuery] = useState("")
  const [savedIds, setSavedIds] = useState<Record<string, string>>({})
  const [feedback, setFeedback] = useState<Record<string, 1 | -1>>({})
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [rec, setRec] = useState<Recommendation | null>(null)
  const reqSeq = useRef(0)
  const autoRan = useRef(false)
  const submitted = useRef("")
  const wanted = fixedSources ?? sources
  const sourceKey = fixedSources?.join(",") ?? ""
  const prevSourceKey = useRef(sourceKey)

  const project = useMemo(() => projects.find((p) => p.id === projectId), [projects, projectId])
  const projectStage = stageOfProject(project)
  const selectedStage: StageId | undefined = stage === AUTO ? undefined : (stage as StageId)

  useEffect(() => {
    getProjects().then(setProjects).catch(() => setProjects([]))
  }, [])

  // Gợi ý theo sở thích + từ khoá dự án (hộp gợi ý khi chưa tìm)
  useEffect(() => {
    let alive = true
    setRec(null)
    getRecommendations(projectId !== NONE ? projectId : undefined)
      .then((r) => alive && setRec(r))
      .catch(() => alive && setRec(null))
    return () => {
      alive = false
    }
  }, [projectId])

  const refreshSaved = useCallback(async (items: LitPaper[]) => {
    if (!items.length) return
    const r = await checkSaved(items.map((i) => i.key))
    setSavedIds((prev) => ({ ...prev, ...r.ids }))
  }, [])

  const run = useCallback(
    async (nextPage: number, queryText?: string) => {
      const text = (queryText ?? q).trim()
      if (text.length < 2) return
      const seq = ++reqSeq.current
      submitted.current = text
      setLoading(true)
      setError(null)
      try {
        const yf = Number(yearFrom)
        const yt = Number(yearTo)
        const r = await searchPapers({
          query: text,
          projectId: projectId !== NONE ? projectId : undefined,
          stage: selectedStage,
          oaOnly: oaOnly || undefined,
          yearFrom: Number.isInteger(yf) && yf > 0 ? yf : undefined,
          yearTo: Number.isInteger(yt) && yt > 0 ? yt : undefined,
          types: types.length ? types : undefined,
          sources: wanted.length && wanted.length < LIT_SOURCES.length ? wanted : undefined,
          page: nextPage,
          pageSize: PAGE_SIZE,
        })
        if (seq !== reqSeq.current) return
        setResult(r)
        setPage(nextPage)
        setLastQuery(text)
        void refreshSaved(r.items)
      } catch (e) {
        if (seq !== reqSeq.current) return
        const status = (e as { status?: number }).status
        setError(status === 429 ? t("lit.rateLimited") : status === 401 ? t("lit.loginRequired") : t("lit.error"))
      } finally {
        if (seq === reqSeq.current) setLoading(false)
      }
    },
    // wanted đổi tham chiếu mỗi lần vẽ khi lấy từ thanh tab, nên theo dõi bằng sourceKey
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [q, projectId, selectedStage, oaOnly, yearFrom, yearTo, types, sources, sourceKey, refreshSaved, t]
  )

  // Mở từ liên kết /literature?q=…&projectId=… thì tìm ngay một lần
  useEffect(() => {
    if (autoRan.current) return
    const initial = params?.get("q")?.trim()
    if (initial && initial.length >= 2) {
      autoRan.current = true
      void run(1, initial)
    }
  }, [params, run])

  // Đổi tab nguồn hoặc dấu ✓: tìm lại câu vừa tìm trên bộ nguồn mới.
  useEffect(() => {
    if (prevSourceKey.current === sourceKey) return
    prevSourceKey.current = sourceKey
    if (!submitted.current) return
    setResult(null)
    void run(1, submitted.current)
  }, [sourceKey, run])

  const toggle = <T,>(list: T[], v: T): T[] => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v])

  const toggleOpen = (p: LitPaper, rank: number) => {
    const next = !open[p.key]
    setOpen((o) => ({ ...o, [p.key]: next }))
    if (next) trackEvent({ type: "paper_view", objectType: "paper", objectId: p.key, payload: { query: lastQuery, rank, arm: result?.arm } })
  }

  const sourceName = (id: string) => result?.sourceStatus.find((x) => x.source === id)?.label ?? id

  const onOpenLink = (p: LitPaper, rank: number, kind: "landing" | "oa" | "scholar") =>
    trackEvent({ type: "paper_open", objectType: "paper", objectId: p.key, payload: { query: lastQuery, rank, kind, arm: result?.arm } })

  const onFeedback = (p: LitPaper, rank: number, value: 1 | -1) => {
    setFeedback((f) => ({ ...f, [p.key]: value }))
    trackEvent({
      type: "paper_feedback",
      objectType: "paper",
      objectId: p.key,
      payload: { value, query: lastQuery, rank, arm: result?.arm, reasons: p.reasons.slice(0, 6) },
    })
    toast({ title: t("lit.thanks") })
  }

  const onToggleSave = async (p: LitPaper) => {
    const existing = savedIds[p.key]
    try {
      if (existing) {
        await removeSavedPaper(existing)
        setSavedIds((s) => {
          const n = { ...s }
          delete n[p.key]
          return n
        })
      } else {
        const item = await savePaper({
          paper: { key: p.key, doi: p.doi, title: p.title, authors: p.authors, year: p.year, venue: p.venue, url: p.url, oaUrl: p.oaUrl },
          abstract: p.abstract,
          source: p.sources[0],
          projectId: projectId !== NONE ? projectId : undefined,
        })
        setSavedIds((s) => ({ ...s, [p.key]: item.id }))
      }
    } catch {
      toast({ title: existing ? t("lit.unsaveFailed") : t("lit.saveFailed"), variant: "destructive" })
    }
  }

  const totalPages = result ? Math.max(1, Math.ceil(result.total / result.pageSize)) : 1

  return (
    <div className="space-y-4">
      {!embedded && (
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
            <BookOpen className="h-6 w-6" aria-hidden /> {t("lit.title")}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">{t("lit.subtitle")}</p>
        </div>
      )}

      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault()
          void run(1)
        }}
      >
        <div className="flex gap-2">
          <Input value={q} onChange={(e) => setQ(e.target.value)} maxLength={300} placeholder={t("lit.searchPlaceholder")} aria-label={t("lit.search")} />
          <Button type="submit" disabled={loading || q.trim().length < 2}>
            {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <Search className="mr-2 h-4 w-4" aria-hidden />}
            {loading ? t("lit.searching") : t("lit.search")}
          </Button>
        </div>

        <Card>
          <CardContent className="grid gap-4 p-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label>{t("lit.project")}</Label>
              <Select value={projectId} onValueChange={setProjectId}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>{t("lit.projectNone")}</SelectItem>
                  {projects.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {projectStage && stage === AUTO && <p className="text-xs text-muted-foreground">{fill(t("lit.currentStage"), { stage: t(`lifecycle.stage.${projectStage}.name`) })}</p>}
            </div>
            <div className="space-y-1.5">
              <Label>{t("lit.stage")}</Label>
              <Select value={stage} onValueChange={setStage}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={AUTO}>{t("lit.stageAuto")}</SelectItem>
                  {STAGE_IDS.map((s) => (
                    <SelectItem key={s} value={s}>
                      {t(`lifecycle.stage.${s}.name`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-center gap-2">
              <Checkbox id="lit-oa" checked={oaOnly} onCheckedChange={(v) => setOaOnly(v === true)} />
              <Label htmlFor="lit-oa" className="cursor-pointer">
                {t("lit.oaOnly")}
              </Label>
              <InfoTip text={t("lit.oaHelp")} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1.5">
                <Label htmlFor="lit-yf">{t("lit.yearFrom")}</Label>
                <Input id="lit-yf" inputMode="numeric" maxLength={4} value={yearFrom} onChange={(e) => setYearFrom(e.target.value.replace(/\D/g, ""))} placeholder="2015" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="lit-yt">{t("lit.yearTo")}</Label>
                <Input id="lit-yt" inputMode="numeric" maxLength={4} value={yearTo} onChange={(e) => setYearTo(e.target.value.replace(/\D/g, ""))} placeholder={String(new Date().getFullYear())} />
              </div>
            </div>

            <fieldset className="space-y-1.5">
              <legend className="text-sm font-medium">{t("lit.types")}</legend>
              <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                {LIT_TYPES.map((ty) => (
                  <label key={ty} className="flex cursor-pointer items-center gap-1.5 text-sm">
                    <Checkbox checked={types.includes(ty)} onCheckedChange={() => setTypes((l) => toggle(l, ty))} />
                    {t(`lit.type.${ty}`)}
                  </label>
                ))}
              </div>
            </fieldset>
            {!fixedSources && (
              <fieldset className="space-y-1.5">
                <legend className="text-sm font-medium">{t("lit.sources")}</legend>
                <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                  {LIT_SOURCES.map((s) => (
                    <label key={s} className="flex cursor-pointer items-center gap-1.5 text-sm">
                      <Checkbox checked={sources.includes(s)} onCheckedChange={() => setSources((l) => toggle(l, s))} />
                      {result?.sourceStatus.find((x) => x.source === s)?.label ?? s}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
          </CardContent>
        </Card>
      </form>

      {error && (
        <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          {error}
        </div>
      )}

      {result && (
        <div className="space-y-3">
          <div className="space-y-1.5" aria-label={t("lit.sourceStatus")}>
            <div className="flex flex-wrap gap-2">
              {result.sourceStatus.map((s) => (
                <Badge key={s.source} variant="outline" className={statusTone(s)} title={s.error}>
                  {s.label}
                  {s.ok ? `: ${fill(t("lit.sourceCount"), { n: s.count })}${s.cached ? ` (${t("lit.sourceCached")})` : ""}` : ""}
                </Badge>
              ))}
            </div>
            {result.sourceStatus
              .filter((s) => !s.ok && s.error && s.code !== "disabled")
              .map((s) => (
                <p key={s.source} className="text-xs text-amber-700 dark:text-amber-400">
                  {s.error}
                </p>
              ))}
          </div>
          {result.translatedQuery && <p className="text-sm text-muted-foreground">{fill(t("lit.translated"), { q: result.translatedQuery })}</p>}
          <p className="text-sm font-medium">{fill(t("lit.results"), { n: result.total })}</p>
          {lastQuery.trim() && <ExternalSearchLinks query={lastQuery.trim()} englishQuery={result.translatedQuery} />}

          {result.items.length === 0 && !loading && <p className="text-sm text-muted-foreground">{t("lit.noResults")}</p>}

          <ul className="space-y-3">
            {result.items.map((p, i) => (
              <PaperCard
                sourceName={sourceName}
                key={p.key}
                paper={p}
                rank={(page - 1) * PAGE_SIZE + i + 1}
                saved={!!savedIds[p.key]}
                feedback={feedback[p.key]}
                expanded={!!open[p.key]}
                onToggleAbstract={() => toggleOpen(p, (page - 1) * PAGE_SIZE + i + 1)}
                onOpenLink={(kind) => onOpenLink(p, (page - 1) * PAGE_SIZE + i + 1, kind)}
                onFeedback={(v) => onFeedback(p, (page - 1) * PAGE_SIZE + i + 1, v)}
                onToggleSave={() => onToggleSave(p)}
              />
            ))}
          </ul>

          {result.total > result.pageSize && (
            <div className="flex items-center justify-between">
              <Button variant="outline" disabled={loading || page <= 1} onClick={() => void run(page - 1, lastQuery)}>
                {t("lit.prev")}
              </Button>
              <span className="text-sm text-muted-foreground">
                {fill(t("lit.page"), { n: page })} / {totalPages}
              </span>
              <Button variant="outline" disabled={loading || page >= totalPages} onClick={() => void run(page + 1, lastQuery)}>
                {t("lit.next")}
              </Button>
            </div>
          )}
          <p className="text-xs text-muted-foreground">{t("lit.disclaimer")}</p>
        </div>
      )}

      {!hideRecommendations && !result && !loading && rec && rec.items.length > 0 && (
        <div className="space-y-2">
          <h2 className="text-lg font-semibold">{t("lit.recommendTitle")}</h2>
          {rec.basedOn && rec.basedOn.length > 0 && <p className="text-xs text-muted-foreground">{fill(t("lit.recommendBasedOn"), { topics: rec.basedOn.join("; ") })}</p>}
          <ul className="space-y-3">
            {rec.items.map((p, i) => (
              <PaperCard
                sourceName={sourceName}
                key={p.key}
                paper={p}
                rank={i + 1}
                saved={!!savedIds[p.key]}
                feedback={feedback[p.key]}
                expanded={!!open[p.key]}
                onToggleAbstract={() => setOpen((o) => ({ ...o, [p.key]: !o[p.key] }))}
                onOpenLink={() => {}}
                onFeedback={(v) => {
                  setFeedback((f) => ({ ...f, [p.key]: v }))
                  trackEvent({ type: "suggestion_feedback", objectType: "paper", objectId: p.key, payload: { value: v, surface: "literature_recommend", rank: i + 1, arm: rec.arm } })
                  toast({ title: t("lit.thanks") })
                }}
                onToggleSave={() => onToggleSave(p)}
              />
            ))}
          </ul>
        </div>
      )}
      {!hideRecommendations && !result && !loading && rec && rec.items.length === 0 && rec.reason === "no_signal" && <p className="text-sm text-muted-foreground">{t("lit.recommendEmpty")}</p>}
    </div>
  )
}

function PaperCard(props: {
  /** Tên hiển thị của nguồn (do máy chủ trả); không có thì dùng mã nguồn. */
  sourceName: (id: string) => string
  paper: LitPaper
  rank: number
  saved: boolean
  feedback?: 1 | -1
  expanded: boolean
  onToggleAbstract: () => void
  onOpenLink: (kind: "landing" | "oa" | "scholar") => void
  onFeedback: (v: 1 | -1) => void
  onToggleSave: () => void
}) {
  const { paper: p, saved, feedback, expanded } = props
  const { t } = useLanguage()
  const shown = p.authors.slice(0, 4).join(", ")
  const more = p.authors.length > 4 ? ` ${fill(t("lit.authorsMore"), { n: p.authors.length - 4 })}` : ""
  return (
    <li>
      <Card>
        <CardContent className="space-y-2 p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <h3 className="text-base font-semibold leading-snug">
                {p.url ? (
                  <a href={p.url} target="_blank" rel="noopener noreferrer" className="hover:underline" onClick={() => props.onOpenLink("landing")}>
                    {p.title}
                  </a>
                ) : (
                  p.title
                )}
              </h3>
              <p className="text-sm text-muted-foreground">
                {[shown + more, p.venue, p.year].filter(Boolean).join(" · ")}
                {p.citationCount ? ` · ${fill(t("lit.cites"), { n: p.citationCount })}` : ""}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <Button size="sm" variant={saved ? "secondary" : "outline"} onClick={props.onToggleSave} aria-pressed={saved}>
                {saved ? <BookmarkCheck className="mr-1 h-4 w-4" aria-hidden /> : <Bookmark className="mr-1 h-4 w-4" aria-hidden />}
                {saved ? t("lit.saved") : t("lit.save")}
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="secondary" title={p.typeInferred ? t("lit.typeGuess") : undefined}>
              {t(`lit.type.${p.type}`)}
              {p.typeInferred ? "*" : ""}
            </Badge>
            {p.isOpenAccess && (
              <Badge variant="outline" className="border-emerald-500/40 text-emerald-700 dark:text-emerald-400">
                <Unlock className="mr-1 h-3 w-3" aria-hidden />
                {t("lit.openAccess")}
              </Badge>
            )}
            {p.sources.map((s) => (
              <Badge key={s} variant="outline" className="text-muted-foreground">
                {props.sourceName(s)}
              </Badge>
            ))}
            {p.oaUrl && (
              <a href={p.oaUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm text-primary hover:underline" onClick={() => props.onOpenLink("oa")}>
                <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                {t("lit.openFile")}
              </a>
            )}
            <a
              href={scholarTitleUrl(p.title)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-primary hover:underline"
              title={t("lit.scholarTitleHelp")}
              onClick={() => props.onOpenLink("scholar")}
            >
              <ExternalLink className="h-3.5 w-3.5" aria-hidden />
              {t("lit.scholarTitle")}
            </a>
          </div>

          {p.reasons.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5" aria-label={t("lit.why")}>
              {p.reasons.map((r) => (
                <span key={r} className="rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary">
                  {r}
                </span>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button type="button" onClick={props.onToggleAbstract} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground" aria-expanded={expanded}>
              {expanded ? <ChevronUp className="h-4 w-4" aria-hidden /> : <ChevronDown className="h-4 w-4" aria-hidden />}
              {expanded ? t("lit.hideAbstract") : t("lit.showAbstract")}
            </button>
            <div className="flex items-center gap-1">
              <Button size="sm" variant={feedback === 1 ? "secondary" : "ghost"} onClick={() => props.onFeedback(1)} aria-label={t("lit.like")} title={t("lit.like")} aria-pressed={feedback === 1}>
                <ThumbsUp className="h-4 w-4" aria-hidden />
              </Button>
              <Button size="sm" variant={feedback === -1 ? "secondary" : "ghost"} onClick={() => props.onFeedback(-1)} aria-label={t("lit.dislike")} title={t("lit.dislike")} aria-pressed={feedback === -1}>
                <ThumbsDown className="h-4 w-4" aria-hidden />
              </Button>
            </div>
          </div>
          {expanded && <p className="whitespace-pre-line text-sm leading-relaxed">{p.abstract ?? t("lit.noAbstract")}</p>}
        </CardContent>
      </Card>
    </li>
  )
}

/** Dẫn sang các trang tra cứu không tích hợp được qua API (Google Scholar, ResearchRabbit…) với cùng từ khoá. */
function ExternalSearchLinks({ query, englishQuery }: { query: string; englishQuery?: string }) {
  const { t } = useLanguage()
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border bg-muted/40 px-3 py-2 text-sm">
      <span className="text-muted-foreground">{t("lit.externalTitle")}</span>
      {externalSearchLinks(query, englishQuery).map((x) => (
        <a key={x.id} href={x.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
          <ExternalLink className="h-3.5 w-3.5" aria-hidden />
          {x.label}
        </a>
      ))}
      <InfoTip text={t("lit.externalHelp")} />
    </div>
  )
}
