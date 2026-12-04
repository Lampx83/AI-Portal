"use client"

import type React from "react"
import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { useSession } from "next-auth/react"
import { BookOpen, Globe, KeyRound } from "lucide-react"
import { Checkbox } from "@/components/ui/checkbox"
import { InfoTip } from "@/components/ui/info-tip"
import { LiteratureSearchView } from "@/components/literature-search-view"
import { PaperKeysPanel } from "@/components/paper-keys-panel"
import { ScrollPage } from "@/components/scroll-page"
import { useLanguage } from "@/contexts/language-context"
import { getSources } from "@/lib/api/literature"
import { activeSources, paperToolHref, parsePaperTab, showSourceControls, sourceTabs, toggleSource, type PaperTab, type SourceTab } from "@/lib/paper-tabs"

const OFF_KEY = "lit-sources-off"

function readOff(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(OFF_KEY) ?? "[]")
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []
  } catch {
    return []
  }
}

const tabClass = (selected: boolean) =>
  `inline-flex items-center gap-1.5 border-b-2 py-2 text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
    selected ? "border-primary font-medium text-primary" : "border-transparent text-muted-foreground hover:text-foreground"
  }`

/**
 * Công cụ tra cứu bài báo: tab «kho bài báo» (app nhúng, là `children`), tab «tất cả nguồn» và mỗi nguồn ngoài một tab.
 * Cả hai phần được giữ nguyên khi chuyển tab nên không mất kết quả đang xem. `enabled = false` (công cụ khác) thì chỉ hiện app.
 */
export function PaperSearchWorkspace({ enabled, projectId, isAdmin = false, children }: { enabled: boolean; projectId?: string; isAdmin?: boolean; children: React.ReactNode }) {
  const { t } = useLanguage()
  const router = useRouter()
  const params = useSearchParams()
  const { status } = useSession()
  const tab: PaperTab = enabled ? parsePaperTab(params?.get("tab")) : "store"
  const external = showSourceControls(tab)

  const [tabs, setTabs] = useState<SourceTab[] | null>(null)
  const [off, setOff] = useState<string[]>([])
  const [opened, setOpened] = useState(false)
  const [keysOpen, setKeysOpen] = useState(false)
  const [version, setVersion] = useState(0) // tăng sau khi lưu khoá để tải lại danh sách nguồn

  useEffect(() => setOff(readOff()), [])
  useEffect(() => {
    if (external) setOpened(true)
  }, [external])
  useEffect(() => {
    if (!enabled || status !== "authenticated") return
    let alive = true
    getSources()
      .then((r) => alive && setTabs(sourceTabs(r.sources)))
      .catch(() => alive && setTabs([]))
    return () => {
      alive = false
    }
  }, [enabled, status, version])

  const active = useMemo(() => activeSources(tabs ?? [], off), [tabs, off])
  // Không lấy được danh sách nguồn thì để trang tìm tự hiện ô chọn nguồn như cũ.
  const fixedSources = tab !== "all" && tab !== "store" ? [tab] : active.length ? active : undefined

  if (!enabled) return <div className="relative flex min-h-0 flex-1 flex-col">{children}</div>

  const go = (next: PaperTab) => router.replace(paperToolHref(next, { projectId: params?.get("projectId") ?? projectId }), { scroll: false })
  const flip = (id: SourceTab["id"]) => {
    const next = toggleSource(tabs ?? [], off, id)
    setOff(next)
    try {
      localStorage.setItem(OFF_KEY, JSON.stringify(next))
    } catch {
      /* chỉ là tiện ích trên máy này */
    }
  }

  return (
    <>
      <div role="tablist" aria-label={t("lit.tab.label")} data-testid="paper-search-tabs" className="flex shrink-0 flex-wrap items-center gap-x-5 border-b bg-background px-4">
        <button type="button" role="tab" aria-selected={tab === "store"} className={tabClass(tab === "store")} onClick={() => go("store")}>
          <BookOpen className="h-4 w-4" aria-hidden />
          {t("lit.tab.store")}
        </button>
        <button type="button" role="tab" aria-selected={tab === "all"} className={tabClass(tab === "all")} onClick={() => go("all")}>
          <Globe className="h-4 w-4" aria-hidden />
          {t("lit.tab.all")}
          {active.length > 0 && <span className="text-xs tabular-nums">({active.length})</span>}
        </button>
        {external && tabs?.map((s) => (
          <span key={s.id} className="inline-flex items-center gap-1.5">
            <Checkbox
              checked={active.includes(s.id)}
              disabled={!!s.blocked}
              onCheckedChange={() => flip(s.id)}
              aria-label={t("lit.tab.include").replace("{name}", s.label)}
            />
            {isAdmin && s.blocked === "needs_key" ? (
              // Quản trị viên bấm vào nguồn đang chờ khoá thì mở ngay ô dán khoá.
              <button type="button" className={tabClass(false)} aria-expanded={keysOpen} onClick={() => setKeysOpen(true)}>
                {s.label}
                <span className="text-xs text-primary underline">· {t("lit.tab.pasteKey")}</span>
              </button>
            ) : (
              <button type="button" role="tab" aria-selected={tab === s.id} disabled={!!s.blocked} className={tabClass(tab === s.id)} onClick={() => go(s.id)}>
                {s.label}
                {s.blocked && <span className="text-xs">· {t(s.blocked === "needs_key" ? "lit.tab.needsKey" : "lit.tab.off")}</span>}
              </button>
            )}
          </span>
        ))}
        {external && !!tabs?.length && <InfoTip text={t("lit.tab.help")} />}
        {external && isAdmin && (
          <button type="button" className={`${tabClass(keysOpen)} ml-auto px-1`} aria-expanded={keysOpen} aria-label={t("lit.tab.keys")} title={t("lit.tab.keys")} onClick={() => setKeysOpen((v) => !v)}>
            <KeyRound className="h-4 w-4" aria-hidden />
          </button>
        )}
      </div>

      {external && isAdmin && keysOpen && <PaperKeysPanel onChanged={() => setVersion((v) => v + 1)} />}

      <div className={external ? "hidden" : "relative flex min-h-0 flex-1 flex-col"}>{children}</div>

      {(external || opened) && (
        <div role="tabpanel" className={external ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
          <ScrollPage>
            <div className="container max-w-5xl py-4">
              {status === "unauthenticated" ? (
                <p className="py-10 text-center text-sm text-muted-foreground">
                  <Link className="text-primary underline" href={`/login?callbackUrl=${encodeURIComponent(paperToolHref("all"))}`}>
                    {t("lit.loginRequired")}
                  </Link>
                </p>
              ) : tabs === null ? (
                <p className="py-10 text-center text-sm text-muted-foreground">{t("lit.searching")}</p>
              ) : (
                <LiteratureSearchView embedded fixedSources={fixedSources} hideRecommendations={tab !== "all"} />
              )}
            </div>
          </ScrollPage>
        </div>
      )}
    </>
  )
}
