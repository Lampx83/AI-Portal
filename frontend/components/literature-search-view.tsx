"use client"

import type React from "react"
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { BookOpen, ChevronDown, ChevronUp, ExternalLink, LayoutGrid, List, Loader2, Search, SlidersHorizontal, ThumbsDown, ThumbsUp, Bookmark, BookmarkCheck, Unlock, Network } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { InfoTip } from "@/components/ui/info-tip"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { ScrollPage } from "@/components/scroll-page"
import { ReasonChips, RecommendationWhy, SuggestionSources, useSignalActions } from "@/components/suggestion-why"
import { useToast } from "@/hooks/use-toast"
import { useTools } from "@/hooks/use-tools"
import { useLanguage } from "@/contexts/language-context"
import { getProjects, type ProjectRow } from "@/lib/api/projects"
import { checkSaved, removeSavedPaper, savePaper } from "@/lib/api/saved-papers"
import {
  browseStore,
  exportPapers,
  getRecommendations,
  getSources,
  LIT_TYPES,
  searchPapers,
  STAGE_IDS,
  type LitPaper,
  type LitSearchBody,
  type LitSearchResult,
  type LitSourceId,
  type LitType,
  type Recommendation,
  type SourceStatus,
  type StageId,
  type StorePage,
} from "@/lib/api/literature"
import { trackEvent } from "@/lib/events"
import { createReadTimer } from "@/lib/read-time"
import { externalSearchLinks, scholarTitleUrl } from "@/lib/literature-external"
import { BIBLIOMAP_IMPORT_KEY, BIBLIOMAP_TOOL_ALIAS, buildBibliomapImport } from "@/lib/bibliomap-handoff"
import { activeFilterCount, allSourcesFailed, answeredSources, onlySource, parseResultView, type ResultView } from "@/lib/literature-view"
import { activeSources, sourceTabs, toggleSource, type SourceTab } from "@/lib/paper-tabs"

const PAGE_SIZE = 20
/** Máy chủ chỉ trả tối đa 10 trang kết quả gộp. */
const MAX_RESULT_PAGES = 10
const OFF_KEY = "lit-sources-off"
const VIEW_KEY = "lit-view"

// localStorage chỉ là tiện ích trên máy này: không đọc/ghi được thì bỏ qua.
function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function writeStored(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* bỏ qua */
  }
}

function readOff(): string[] {
  try {
    const v = JSON.parse(readStored(OFF_KEY) ?? "[]")
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []
  } catch {
    return []
  }
}

const pillClass = (selected: boolean) =>
  `rounded-full border px-3 py-1 text-xs transition-colors disabled:cursor-default ${selected ? "border-primary bg-primary/10 font-medium text-primary" : "hover:border-primary/50"}`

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

export function LiteratureSearchView({
  tool = false,
  sourceList,
  toolbarEnd,
  panel,
  onOpenStore,
  onPasteKey,
}: {
  /** Nằm trong công cụ tra cứu bài báo: chiếm cả khung, thanh tìm đứng yên, kết quả cuộn bên dưới. */
  tool?: boolean
  /** Danh sách nguồn do công cụ lấy sẵn; không truyền thì tự lấy. */
  sourceList?: SourceTab[]
  /** Nút thêm ở cuối thanh tìm. */
  toolbarEnd?: React.ReactNode
  /** Khung mở ngay dưới thanh tìm (ô dán khoá của quản trị viên). */
  panel?: React.ReactNode
  /** Mở chi tiết một bài ngay trong kho của hệ thống. */
  onOpenStore?: (storeId: string) => void
  /** Có thì nguồn đang chờ khoá hiện liên kết dán khoá (cho quản trị viên). */
  onPasteKey?: () => void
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
  const [ownTabs, setOwnTabs] = useState<SourceTab[] | null>(null)
  const [off, setOff] = useState<string[]>(readOff)
  const [only, setOnly] = useState<LitSourceId | null>(null)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [view, setView] = useState<ResultView>(() => parseResultView(readStored(VIEW_KEY)))
  const [page, setPage] = useState(1)

  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<LitSearchResult | null>(null)
  const [allStatus, setAllStatus] = useState<SourceStatus[]>([])
  const [lastQuery, setLastQuery] = useState("")
  const [savedIds, setSavedIds] = useState<Record<string, string>>({})
  const [feedback, setFeedback] = useState<Record<string, 1 | -1>>({})
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [rec, setRec] = useState<Recommendation | null>(null)
  const [recOpen, setRecOpen] = useState<boolean | null>(null)
  const [recVersion, setRecVersion] = useState(0)
  const [sourcesOpen, setSourcesOpen] = useState(false)
  const [store, setStore] = useState<StorePage | null>(null)
  const [storePage, setStorePage] = useState(1)
  const [storeFailed, setStoreFailed] = useState(false)
  const [sending, setSending] = useState(false)
  const lastBody = useRef<LitSearchBody | null>(null)
  const router = useRouter()
  const hasBibliomap = useTools().tools.some((x) => x.alias === BIBLIOMAP_TOOL_ALIAS)
  const reqSeq = useRef(0)
  const autoRan = useRef(false)
  const submitted = useRef("")

  const tabs = sourceList ?? ownTabs
  const active = useMemo(() => activeSources(tabs ?? [], off), [tabs, off])
  const activeKey = active.join(",")
  const prevActiveKey = useRef<string | null>(null)
  const storeTab = tabs?.find((s) => s.id === "store")
  const storeOn = active.includes("store")
  const usableCount = tabs?.filter((s) => !s.blocked).length ?? 0

  const project = useMemo(() => projects.find((p) => p.id === projectId), [projects, projectId])
  const projectStage = stageOfProject(project)
  const selectedStage: StageId | undefined = stage === AUTO ? undefined : (stage as StageId)
  const filterCount = activeFilterCount({
    hasProject: projectId !== NONE,
    hasStage: stage !== AUTO,
    oaOnly,
    yearFrom,
    yearTo,
    types,
    sources: tabs ? { chosen: active.length, total: usableCount } : null,
  })

  useEffect(() => {
    getProjects().then(setProjects).catch(() => setProjects([]))
  }, [])

  useEffect(() => {
    if (sourceList) return
    let alive = true
    getSources()
      .then((r) => alive && setOwnTabs(sourceTabs(r.sources)))
      .catch(() => alive && setOwnTabs([]))
    return () => {
      alive = false
    }
  }, [sourceList])

  // Gợi ý theo sở thích + từ khoá dự án (hộp gợi ý khi chưa tìm)
  useEffect(() => setRec(null), [projectId])
  useEffect(() => {
    let alive = true
    getRecommendations(projectId !== NONE ? projectId : undefined)
      .then((r) => alive && setRec(r))
      // Tải lại không được (ví dụ bấm quá nhanh) thì giữ danh sách đang có.
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [projectId, recVersion])

  // Sửa dự án xong (nguồn của gợi ý) thì lấy lại dự án và gợi ý.
  useEffect(() => {
    const onSaved = () => {
      getProjects().then(setProjects).catch(() => {})
      setRecVersion((v) => v + 1)
    }
    window.addEventListener("project-saved", onSaved)
    return () => window.removeEventListener("project-saved", onSaved)
  }, [])

  const signalActions = useSignalActions((id, hidden) => {
    if (hidden) setRec((r) => r && { ...r, items: r.items.filter((p) => ![p.because, p.because?.with].some((b) => b && `${b.kind}:${b.ref}` === id)) })
    setRecVersion((v) => v + 1)
  })

  const refreshSaved = useCallback(async (items: LitPaper[]) => {
    if (!items.length) return
    const r = await checkSaved(items.map((i) => i.key))
    setSavedIds((prev) => ({ ...prev, ...r.ids }))
  }, [])

  // Khi chưa tìm gì: xem luôn bài mới nhất trong kho của hệ thống.
  useEffect(() => {
    if (!storeOn || result) return
    let alive = true
    setStoreFailed(false)
    browseStore(storePage, PAGE_SIZE)
      .then((r) => {
        if (!alive) return
        setStore(r)
        void refreshSaved(r.items)
      })
      .catch(() => alive && setStoreFailed(true))
    return () => {
      alive = false
    }
  }, [storeOn, storePage, result, refreshSaved])

  const run = useCallback(
    async (nextPage: number, queryText?: string, pick: LitSourceId | null = only) => {
      const text = (queryText ?? q).trim()
      if (text.length < 2) return
      const seq = ++reqSeq.current
      submitted.current = text
      setOnly(pick)
      setLoading(true)
      setError(null)
      try {
        const yf = Number(yearFrom)
        const yt = Number(yearTo)
        const chosen = pick ? [pick] : active
        const body: LitSearchBody = {
          query: text,
          projectId: projectId !== NONE ? projectId : undefined,
          stage: selectedStage,
          oaOnly: oaOnly || undefined,
          yearFrom: Number.isInteger(yf) && yf > 0 ? yf : undefined,
          yearTo: Number.isInteger(yt) && yt > 0 ? yt : undefined,
          types: types.length ? types : undefined,
          sources: chosen.length ? chosen : undefined,
        }
        const r = await searchPapers({ ...body, page: nextPage, pageSize: PAGE_SIZE })
        if (seq !== reqSeq.current) return
        lastBody.current = body
        setResult(r)
        if (!pick) setAllStatus(r.sourceStatus)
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
    // active đổi tham chiếu theo danh sách nguồn nên theo dõi bằng activeKey
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [q, only, projectId, selectedStage, oaOnly, yearFrom, yearTo, types, activeKey, refreshSaved, t]
  )

  // Mở từ liên kết ?q=…&projectId=… thì tìm ngay một lần, sau khi đã biết các nguồn.
  useEffect(() => {
    if (autoRan.current || tabs === null) return
    const initial = params?.get("q")?.trim()
    if (initial && initial.length >= 2) {
      autoRan.current = true
      void run(1, initial)
    }
  }, [params, run, tabs])

  // Bật/tắt nguồn: tìm lại câu vừa tìm trên bộ nguồn mới.
  useEffect(() => {
    if (tabs === null) return
    const before = prevActiveKey.current
    prevActiveKey.current = activeKey
    if (before === null || before === activeKey || !submitted.current) return
    void run(1, submitted.current, null)
  }, [activeKey, run, tabs])

  const toggle = <T,>(list: T[], v: T): T[] => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v])

  const flipSource = (id: LitSourceId) => {
    const next = toggleSource(tabs ?? [], off, id)
    setOff(next)
    writeStored(OFF_KEY, JSON.stringify(next))
  }

  const chooseView = (v: ResultView) => {
    setView(v)
    writeStored(VIEW_KEY, v)
  }

  // Xoá ô tìm thì trở về danh mục kho.
  const changeQuery = (v: string) => {
    setQ(v)
    if (v.trim()) return
    reqSeq.current++
    submitted.current = ""
    setLoading(false)
    setError(null)
    setResult(null)
    setOnly(null)
  }

  const toggleOpen = (p: LitPaper, rank: number) => {
    const next = !open[p.key]
    setOpen((o) => ({ ...o, [p.key]: next }))
    if (next) trackEvent({ type: "paper_view", objectType: "paper", objectId: p.key, payload: { title: p.title, query: lastQuery, rank, arm: result?.arm } })
  }

  const sourceName = (id: string) => tabs?.find((x) => x.id === id)?.label ?? result?.sourceStatus.find((x) => x.source === id)?.label ?? id

  // Chuyển trọn kết quả đang xem sang BiblioMap: gói để trong sessionStorage rồi mở công cụ, công cụ tự lập dự án.
  const toBibliomap = async () => {
    const body = lastBody.current
    if (!body) return
    setSending(true)
    try {
      const r = await exportPapers(body)
      sessionStorage.setItem(BIBLIOMAP_IMPORT_KEY, JSON.stringify(buildBibliomapImport(body.query, r.items, sourceName, new Date().toISOString())))
      router.push(`/tools/${BIBLIOMAP_TOOL_ALIAS}`)
    } catch {
      toast({ title: t("lit.tool.toBibliomapFailed"), variant: "destructive" })
    } finally {
      setSending(false)
    }
  }

  const onOpenLink = (p: LitPaper, rank: number, kind: "landing" | "oa" | "scholar") =>
    trackEvent({ type: "paper_open", objectType: "paper", objectId: p.key, payload: { title: p.title, query: lastQuery, rank, kind, arm: result?.arm } })

  const openStore = onOpenStore
    ? (p: LitPaper, rank: number) => {
        if (!p.storeId) return
        onOpenLink(p, rank, "landing")
        onOpenStore(p.storeId)
      }
    : undefined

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

  const itemProps = (p: LitPaper, rank: number): PaperItemProps => ({
    sourceName,
    projectId: projectId !== NONE ? projectId : undefined,
    paper: p,
    rank,
    saved: !!savedIds[p.key],
    feedback: feedback[p.key],
    expanded: !!open[p.key],
    onToggleAbstract: () => toggleOpen(p, rank),
    onOpenLink: (kind) => onOpenLink(p, rank, kind),
    onOpenStore: openStore && p.storeId ? () => openStore(p, rank) : undefined,
    onFeedback: (v) => onFeedback(p, rank, v),
    onToggleSave: () => onToggleSave(p),
  })

  const list = (items: LitPaper[], offset: number) =>
    view === "table" ? (
      <PaperTable rows={items.map((p, i) => itemProps(p, offset + i + 1))} />
    ) : (
      <ul className={tool ? "grid gap-3 xl:grid-cols-2" : "space-y-3"}>
        {items.map((p, i) => (
          <PaperCard key={p.key} {...itemProps(p, offset + i + 1)} />
        ))}
      </ul>
    )

  const pager = (current: number, total: number, go: (n: number) => void) =>
    total > 1 && (
      <div className="flex items-center justify-center gap-4">
        <Button type="button" variant="outline" size="sm" disabled={loading || current <= 1} onClick={() => go(current - 1)}>
          {t("lit.prev")}
        </Button>
        <span className="text-sm tabular-nums text-muted-foreground">
          {fill(t("lit.page"), { n: current })} / {total}
        </span>
        <Button type="button" variant="outline" size="sm" disabled={loading || current >= total} onClick={() => go(current + 1)}>
          {t("lit.next")}
        </Button>
      </div>
    )

  const totalPages = result ? Math.min(MAX_RESULT_PAGES, Math.max(1, Math.ceil(result.total / result.pageSize))) : 1
  const statuses = only ? allStatus : (result?.sourceStatus ?? [])
  const recItems = rec?.items ?? []
  const searchAgain = (text: string) => {
    setQ(text)
    void run(1, text, null)
  }
  const showRec = recOpen ?? !storeTab

  // Thời gian đọc tóm tắt đang hiện trên màn hình. Máy chủ bỏ qua khách và người đã tắt theo dõi.
  const readTimer = useRef<ReturnType<typeof createReadTimer> | null>(null)
  if (!readTimer.current) {
    readTimer.current = createReadTimer((key, seconds, title) => trackEvent({ type: "read_time", objectType: "paper", objectId: key, payload: { seconds, title } }))
  }
  useEffect(() => {
    const timer = readTimer.current!
    const onVisibility = () => (document.visibilityState === "hidden" ? timer.pause() : timer.resume())
    // Pha capture: chạy trước bộ đẩy sự kiện lúc ẩn trang, để lượt đọc đang dở kịp vào lô gửi đi.
    document.addEventListener("visibilitychange", onVisibility, true)
    return () => {
      document.removeEventListener("visibilitychange", onVisibility, true)
      timer.stop()
    }
  }, [])
  useEffect(() => {
    if (document.visibilityState === "hidden") return
    const shown = result ? result.items : [...(showRec ? recItems : []), ...(store?.items ?? [])]
    readTimer.current!.sync(shown.filter((p) => open[p.key]).map((p) => ({ key: p.key, title: p.title })))
  })
  const viewButton = (v: ResultView, Icon: typeof List, label: string) => (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={view === v}
      className={`flex h-9 w-9 items-center justify-center ${view === v ? "bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground"}`}
      onClick={() => chooseView(v)}
    >
      <Icon className="h-4 w-4" aria-hidden />
    </button>
  )

  const content = (
    <div className={tool ? "space-y-3 px-4 py-3" : "space-y-3"}>
      {error && (
        <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          {error}
        </div>
      )}
      {loading && !result && (
        <p role="status" className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          {t("lit.searching")}
        </p>
      )}

      {result && (
        <div className={`space-y-3 ${loading ? "opacity-60" : ""}`}>
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t("lit.sourceStatus")}>
            <button type="button" className={pillClass(!only)} aria-pressed={!only} onClick={() => only && void run(1, lastQuery, null)}>
              {t("lit.tool.allSources")}
            </button>
            {answeredSources(statuses).map((s) => (
              <button
                type="button"
                key={s.source}
                title={s.cached ? t("lit.sourceCached") : undefined}
                aria-pressed={only === s.source}
                className={pillClass(only === s.source)}
                onClick={() => void run(1, lastQuery, onlySource(active, only, s.source))}
              >
                {s.label}: {s.count}
              </button>
            ))}
            <InfoTip text={t("lit.tool.onlyHint")} />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm">
              <span className="font-medium">{fill(t("lit.results"), { n: result.total })}</span>
              {result.translatedQuery && <span className="text-muted-foreground"> · {fill(t("lit.translated"), { q: result.translatedQuery })}</span>}
            </p>
            {hasBibliomap && result.total > 0 && (
              <Button type="button" variant="outline" size="sm" className="gap-1.5" disabled={sending || loading} title={t("lit.tool.toBibliomapHelp")} onClick={() => void toBibliomap()}>
                {sending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Network className="h-4 w-4" aria-hidden />}
                {t("lit.tool.toBibliomap")}
              </Button>
            )}
          </div>
          {lastQuery.trim() && <ExternalSearchLinks query={lastQuery.trim()} englishQuery={result.translatedQuery} />}

          {result.items.length === 0 ? (
            <p className="text-sm text-muted-foreground">{allSourcesFailed(result.sourceStatus) ? t("lit.error") : t("lit.noResults")}</p>
          ) : (
            list(result.items, (page - 1) * PAGE_SIZE)
          )}
          {pager(page, totalPages, (n) => void run(n, lastQuery))}
          <p className="text-xs text-muted-foreground">{t("lit.disclaimer")}</p>
        </div>
      )}

      {!result && !loading && rec?.arm === "personalized" && (
        <div className="space-y-2">
          <button type="button" className="inline-flex items-center gap-1 text-sm font-medium" aria-expanded={showRec} onClick={() => setRecOpen(!showRec)}>
            {showRec ? <ChevronUp className="h-4 w-4" aria-hidden /> : <ChevronDown className="h-4 w-4" aria-hidden />}
            {fill(t("lit.tool.recommend"), { n: recItems.length })}
          </button>
          {showRec && (
            <>
              <p className="text-xs text-muted-foreground">
                {t("lit.recommendSources")}{" "}
                <button type="button" className="font-medium text-primary underline underline-offset-2" aria-expanded={sourcesOpen} onClick={() => setSourcesOpen((v) => !v)}>
                  {t("lit.src.panel")}
                </button>
                {" · "}
                <Link href="/privacy-data#levels" className="underline underline-offset-2">
                  {t("lit.recommendManage")}
                </Link>
              </p>
              {sourcesOpen && <SuggestionSources projectId={projectId !== NONE ? projectId : undefined} refreshKey={recVersion} actions={signalActions} onSearch={searchAgain} />}
              {recItems.length === 0 && <p className="text-sm text-muted-foreground">{t(rec.reason === "no_signal" ? "lit.recommendEmpty" : "lit.recommendNone")}</p>}
              <ul className={tool ? "grid gap-3 xl:grid-cols-2" : "space-y-3"}>
                {recItems.map((p, i) => (
                  <PaperCard
                    key={p.key}
                    {...itemProps(p, i + 1)}
                    why={p.because && <RecommendationWhy because={p.because} match={p.match} actions={signalActions} onSearch={searchAgain} />}
                    onToggleAbstract={() => setOpen((o) => ({ ...o, [p.key]: !o[p.key] }))}
                    onOpenLink={() => {}}
                    onFeedback={(v) => {
                      setFeedback((f) => ({ ...f, [p.key]: v }))
                      trackEvent({ type: "suggestion_feedback", objectType: "paper", objectId: p.key, payload: { value: v, surface: "literature_recommend", rank: i + 1, arm: rec.arm } })
                      toast({ title: t("lit.thanks") })
                    }}
                  />
                ))}
              </ul>
            </>
          )}
        </div>
      )}

      {!result && !loading && storeOn && storeTab && (
        <div className="space-y-3">
          {storeFailed && (
            <p role="alert" className="text-sm text-destructive">
              {fill(t("lit.tool.storeError"), { name: storeTab.label })}
            </p>
          )}
          {!storeFailed && store && (
            <>
              <h2 className="text-sm font-medium">{fill(t("lit.tool.latest"), { name: storeTab.label, n: store.total })}</h2>
              {list(store.items, (store.page - 1) * store.pageSize)}
              {pager(store.page, Math.max(1, Math.ceil(store.total / store.pageSize)), setStorePage)}
            </>
          )}
        </div>
      )}
    </div>
  )

  return (
    <div className={tool ? "flex min-h-0 flex-1 flex-col" : "space-y-4"}>
      {!tool && (
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
            <BookOpen className="h-6 w-6" aria-hidden /> {t("lit.title")}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">{t("lit.subtitle")}</p>
        </div>
      )}

      <form
        className={tool ? "shrink-0 border-b bg-background" : "space-y-3"}
        onSubmit={(e) => {
          e.preventDefault()
          void run(1, undefined, null)
        }}
      >
        <div data-testid="paper-search-bar" className={`flex flex-wrap items-center gap-2 ${tool ? "px-4 py-2" : ""}`}>
          {tool && (
            <h1 className="hidden items-center gap-2 pr-2 text-base font-semibold md:flex">
              <BookOpen className="h-5 w-5 text-primary" aria-hidden />
              {t("lit.tool.title")}
            </h1>
          )}
          <div className="relative mx-auto min-w-[12rem] max-w-3xl flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input
              type="search"
              className="h-9 pl-9"
              value={q}
              onChange={(e) => changeQuery(e.target.value)}
              maxLength={300}
              placeholder={storeTab ? fill(t("lit.tool.placeholder"), { name: storeTab.label }) : t("lit.searchPlaceholder")}
              aria-label={t("lit.search")}
            />
          </div>
          <Button type="submit" size="icon" className="h-9 w-9" disabled={loading || q.trim().length < 2} aria-label={t("lit.search")} title={t("lit.search")}>
            {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Search className="h-4 w-4" aria-hidden />}
          </Button>
          <Button
            type="button"
            variant={filtersOpen || filterCount ? "secondary" : "outline"}
            className="h-9 gap-1.5 px-2.5"
            aria-expanded={filtersOpen}
            aria-label={t("lit.filters")}
            title={t("lit.filters")}
            onClick={() => setFiltersOpen((v) => !v)}
          >
            <SlidersHorizontal className="h-4 w-4" aria-hidden />
            {filterCount > 0 && <span className="text-xs tabular-nums">{filterCount}</span>}
          </Button>
          <div className="flex overflow-hidden rounded-md border">
            {viewButton("table", List, t("lit.tool.table"))}
            {viewButton("grid", LayoutGrid, t("lit.tool.grid"))}
          </div>
          {toolbarEnd}
        </div>

        {filtersOpen && (
          <div data-testid="paper-filters" className={tool ? "max-h-[55vh] overflow-y-auto border-t bg-muted/30" : ""}>
            <Card className={tool ? "border-0 bg-transparent shadow-none" : ""}>
              <CardContent className="grid gap-4 p-4 md:grid-cols-2 xl:grid-cols-4">
                {tabs && tabs.length > 0 && (
                  <fieldset className="space-y-1.5 md:col-span-2 xl:col-span-4">
                    <legend className="flex items-center gap-1.5 text-sm font-medium">
                      {t("lit.sources")}
                      <InfoTip text={t("lit.tool.sourcesHelp")} />
                    </legend>
                    <div className="flex flex-wrap gap-x-5 gap-y-1.5">
                      {tabs.map((s) => (
                        <span key={s.id} className="flex items-center gap-1.5 text-sm">
                          <label className={`flex items-center gap-1.5 ${s.blocked ? "text-muted-foreground" : "cursor-pointer"}`}>
                            <Checkbox checked={active.includes(s.id)} disabled={!!s.blocked} onCheckedChange={() => flipSource(s.id)} />
                            {s.label}
                          </label>
                          {s.blocked === "needs_key" && onPasteKey ? (
                            <button type="button" className="text-xs text-primary underline" onClick={onPasteKey}>
                              {t("lit.tab.pasteKey")}
                            </button>
                          ) : (
                            s.blocked && <span className="text-xs text-muted-foreground">· {t(s.blocked === "needs_key" ? "lit.tab.needsKey" : "lit.tab.off")}</span>
                          )}
                        </span>
                      ))}
                    </div>
                  </fieldset>
                )}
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
                <div className="flex items-center gap-2">
                  <Checkbox id="lit-oa" checked={oaOnly} onCheckedChange={(v) => setOaOnly(v === true)} />
                  <Label htmlFor="lit-oa" className="cursor-pointer">
                    {t("lit.oaOnly")}
                  </Label>
                  <InfoTip text={t("lit.oaHelp")} />
                </div>
                <fieldset className="space-y-1.5 md:col-span-2 xl:col-span-4">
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
              </CardContent>
            </Card>
          </div>
        )}
      </form>

      {panel}

      {tool ? <ScrollPage>{content}</ScrollPage> : content}
    </div>
  )
}

type PaperItemProps = {
  /** Tên hiển thị của nguồn (do máy chủ trả); không có thì dùng mã nguồn. */
  sourceName: (id: string) => string
  /** Dự án đang chọn: lý do xếp hạng từ dự án bấm vào thì mở dự án này. */
  projectId?: string
  /** Khối «Vì sao gợi ý» của bài được gợi ý. */
  why?: React.ReactNode
  paper: LitPaper
  rank: number
  saved: boolean
  feedback?: 1 | -1
  expanded: boolean
  onToggleAbstract: () => void
  onOpenLink: (kind: "landing" | "oa" | "scholar") => void
  /** Có khi bài nằm trong kho của hệ thống và mở được chi tiết ở đó. */
  onOpenStore?: () => void
  onFeedback: (v: 1 | -1) => void
  onToggleSave: () => void
}

/** Tiêu đề: bài trong kho mở chi tiết trong kho; bài ngoài mở trang gốc; không có gì để mở thì xổ phần thêm. */
function PaperTitle(props: PaperItemProps) {
  const { paper: p } = props
  const cls = "text-left font-medium leading-snug text-primary hover:underline"
  if (props.onOpenStore)
    return (
      <button type="button" className={cls} onClick={props.onOpenStore}>
        {p.title}
      </button>
    )
  if (p.url)
    return (
      <a href={p.url} target="_blank" rel="noopener noreferrer" className={cls} onClick={() => props.onOpenLink("landing")}>
        {p.title}
      </a>
    )
  return (
    <button type="button" className={cls} onClick={props.onToggleAbstract}>
      {p.title}
    </button>
  )
}

function PaperBadges({ paper: p, sourceName }: Pick<PaperItemProps, "paper" | "sourceName">) {
  const { t } = useLanguage()
  return (
    <>
      {p.type !== "other" && (
        <Badge variant="secondary" title={p.typeInferred ? t("lit.typeGuess") : undefined}>
          {t(`lit.type.${p.type}`)}
          {p.typeInferred ? "*" : ""}
        </Badge>
      )}
      {p.isOpenAccess && (
        <Badge variant="outline" className="border-emerald-500/40 text-emerald-700 dark:text-emerald-400">
          <Unlock className="mr-1 h-3 w-3" aria-hidden />
          {t("lit.openAccess")}
        </Badge>
      )}
      {p.sources.map((s) => (
        <Badge key={s} variant="outline" className={s === "store" ? "border-primary/50 text-primary" : "text-muted-foreground"}>
          {sourceName(s)}
        </Badge>
      ))}
    </>
  )
}

function PaperLinks(props: PaperItemProps) {
  const { paper: p } = props
  const { t } = useLanguage()
  return (
    <>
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
    </>
  )
}

function PaperVotes({ feedback, onFeedback }: Pick<PaperItemProps, "feedback" | "onFeedback">) {
  const { t } = useLanguage()
  return (
    <div className="flex items-center gap-1">
      <Button type="button" size="sm" variant={feedback === 1 ? "secondary" : "ghost"} onClick={() => onFeedback(1)} aria-label={t("lit.like")} title={t("lit.like")} aria-pressed={feedback === 1}>
        <ThumbsUp className="h-4 w-4" aria-hidden />
      </Button>
      <Button type="button" size="sm" variant={feedback === -1 ? "secondary" : "ghost"} onClick={() => onFeedback(-1)} aria-label={t("lit.dislike")} title={t("lit.dislike")} aria-pressed={feedback === -1}>
        <ThumbsDown className="h-4 w-4" aria-hidden />
      </Button>
    </div>
  )
}

/** Dạng bảng giống kho bài báo. */
function PaperTable({ rows }: { rows: PaperItemProps[] }) {
  const { t } = useLanguage()
  const iconClass = "inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-primary"
  return (
    <div className="overflow-x-auto rounded-md border">
      <table data-testid="paper-table" className="w-full text-sm">
        <thead className="bg-muted/60 text-left text-xs text-muted-foreground">
          <tr>
            <th scope="col" className="w-12 px-3 py-2 font-medium">#</th>
            <th scope="col" className="px-3 py-2 font-medium">{t("lit.tool.colTitle")}</th>
            <th scope="col" className="hidden w-1/4 px-3 py-2 font-medium md:table-cell">{t("lit.tool.colAuthors")}</th>
            <th scope="col" className="w-16 px-3 py-2 font-medium">{t("lit.tool.colYear")}</th>
            <th scope="col" className="w-28 px-3 py-2 text-right font-medium">{t("lit.tool.colActions")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const p = row.paper
            const shown = p.authors.slice(0, 4).join(", ")
            const more = p.authors.length > 4 ? ` ${fill(t("lit.authorsMore"), { n: p.authors.length - 4 })}` : ""
            const authors = shown ? shown + more : <span className="italic text-muted-foreground">{t("lit.tool.noAuthors")}</span>
            const link = p.url ?? p.oaUrl
            return (
              <Fragment key={p.key}>
                <tr className="border-t align-top hover:bg-muted/30">
                  <td className="px-3 py-2 tabular-nums text-muted-foreground">{row.rank}</td>
                  <td className="space-y-1 px-3 py-2">
                    <PaperTitle {...row} />
                    <p className="md:hidden">{authors}</p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <PaperBadges paper={p} sourceName={row.sourceName} />
                      {(p.venue || !!p.citationCount) && <span className="text-xs text-muted-foreground">{[p.venue, p.citationCount ? fill(t("lit.cites"), { n: p.citationCount }) : ""].filter(Boolean).join(" · ")}</span>}
                    </div>
                  </td>
                  <td className="hidden px-3 py-2 md:table-cell">{authors}</td>
                  <td className="px-3 py-2 tabular-nums">{p.year ?? "-"}</td>
                  <td className="whitespace-nowrap px-2 py-1 text-right">
                    <button type="button" className={`${iconClass} ${row.saved ? "text-primary" : ""}`} aria-pressed={row.saved} aria-label={row.saved ? t("lit.saved") : t("lit.save")} title={row.saved ? t("lit.saved") : t("lit.save")} onClick={row.onToggleSave}>
                      {row.saved ? <BookmarkCheck className="h-4 w-4" aria-hidden /> : <Bookmark className="h-4 w-4" aria-hidden />}
                    </button>
                    {link && (
                      <a className={iconClass} href={link} target="_blank" rel="noopener noreferrer" aria-label={t("lit.openLink")} title={t("lit.openLink")} onClick={() => row.onOpenLink(p.url ? "landing" : "oa")}>
                        <ExternalLink className="h-4 w-4" aria-hidden />
                      </a>
                    )}
                    <button type="button" className={iconClass} aria-expanded={row.expanded} aria-label={t("lit.tool.details")} title={t("lit.tool.details")} onClick={row.onToggleAbstract}>
                      {row.expanded ? <ChevronUp className="h-4 w-4" aria-hidden /> : <ChevronDown className="h-4 w-4" aria-hidden />}
                    </button>
                  </td>
                </tr>
                {row.expanded && (
                  <tr className="bg-muted/20">
                    <td />
                    <td colSpan={4} className="space-y-2 px-3 pb-3 pt-1">
                      <p className="whitespace-pre-line leading-relaxed">{p.abstract ?? t("lit.noAbstract")}</p>
                      <ReasonChips reasons={p.reasons} projectId={row.projectId} />
                      <div className="flex flex-wrap items-center gap-3">
                        {row.onOpenStore && (
                          <button type="button" className="inline-flex items-center gap-1 text-sm text-primary hover:underline" onClick={row.onOpenStore}>
                            <BookOpen className="h-3.5 w-3.5" aria-hidden />
                            {t("lit.tool.openInStore")}
                          </button>
                        )}
                        <PaperLinks {...row} />
                        <PaperVotes feedback={row.feedback} onFeedback={row.onFeedback} />
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function PaperCard(props: PaperItemProps) {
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
              <h3 className="text-base leading-snug">
                <PaperTitle {...props} />
              </h3>
              <p className="text-sm text-muted-foreground">
                {[shown + more, p.venue, p.year].filter(Boolean).join(" · ")}
                {p.citationCount ? ` · ${fill(t("lit.cites"), { n: p.citationCount })}` : ""}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <Button type="button" size="sm" variant={saved ? "secondary" : "outline"} onClick={props.onToggleSave} aria-pressed={saved}>
                {saved ? <BookmarkCheck className="mr-1 h-4 w-4" aria-hidden /> : <Bookmark className="mr-1 h-4 w-4" aria-hidden />}
                {saved ? t("lit.saved") : t("lit.save")}
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <PaperBadges paper={p} sourceName={props.sourceName} />
            <PaperLinks {...props} />
          </div>

          {props.why}
          <ReasonChips reasons={p.reasons} projectId={props.projectId} />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button type="button" onClick={props.onToggleAbstract} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground" aria-expanded={expanded}>
              {expanded ? <ChevronUp className="h-4 w-4" aria-hidden /> : <ChevronDown className="h-4 w-4" aria-hidden />}
              {expanded ? t("lit.hideAbstract") : t("lit.showAbstract")}
            </button>
            <PaperVotes feedback={feedback} onFeedback={props.onFeedback} />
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
