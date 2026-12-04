"use client"

import type React from "react"
import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { useSession } from "next-auth/react"
import { ArrowLeft, Database, KeyRound } from "lucide-react"
import { Button } from "@/components/ui/button"
import { LiteratureSearchView } from "@/components/literature-search-view"
import { PaperKeysPanel } from "@/components/paper-keys-panel"
import { useLanguage } from "@/contexts/language-context"
import { getSources } from "@/lib/api/literature"
import { paperToolHref, parsePaperView, sourceTabs, type SourceTab } from "@/lib/paper-tabs"

/**
 * Công cụ tra cứu bài báo: một ô tìm chung cho kho của hệ thống và các nguồn ngoài. Kho (app nhúng, là `children`)
 * mở ở màn riêng để duyệt, quản lý và xem chi tiết. Cả hai được giữ nguyên khi chuyển qua lại nên không mất kết quả.
 * Chưa đăng nhập thì chỉ dùng được kho. `enabled = false` (công cụ khác) thì chỉ hiện app.
 */
export function PaperSearchWorkspace({ enabled, projectId, isAdmin = false, children }: { enabled: boolean; projectId?: string; isAdmin?: boolean; children: React.ReactNode }) {
  const { t } = useLanguage()
  const router = useRouter()
  const params = useSearchParams()
  const { status } = useSession()
  const appBox = useRef<HTMLDivElement>(null)

  const [tabs, setTabs] = useState<SourceTab[] | null>(null)
  const [refused, setRefused] = useState(false)
  const [keysOpen, setKeysOpen] = useState(false)
  const [version, setVersion] = useState(0) // tăng sau khi lưu khoá để tải lại danh sách nguồn
  const [pending, setPending] = useState<number | null>(null) // bài chờ mở trong kho

  useEffect(() => {
    if (!enabled || status !== "authenticated") return
    let alive = true
    getSources()
      .then((r) => {
        if (!alive) return
        setRefused(false)
        setTabs(sourceTabs(r.sources))
      })
      .catch((e) => {
        if (!alive) return
        // Khách dùng chung bị từ chối thì chỉ còn kho; lỗi khác vẫn cho tìm trên mọi nguồn mặc định.
        if ((e as { status?: number }).status === 401) setRefused(true)
        else setTabs([])
      })
    return () => {
      alive = false
    }
  }, [enabled, status, version])

  const signedOut = status === "unauthenticated" || refused
  const showStore = !enabled || signedOut || parsePaperView(params?.get("tab")) === "store"
  const store = tabs?.find((s) => s.id === "store" && !s.blocked)
  const context = { projectId: params?.get("projectId") ?? projectId }

  // Kho đã tải sẵn phía sau nên chỉ cần nhắn nó mở bài, nhưng phải đợi khung hiện ra:
  // lúc còn ẩn khung rộng 0 điểm ảnh, cửa sổ chi tiết sẽ tự co về cỡ nhỏ nhất.
  useEffect(() => {
    if (!showStore || pending === null) return
    const timer = setTimeout(() => {
      const frame = appBox.current?.querySelector("iframe")
      frame?.contentWindow?.postMessage({ type: "paperfinder:open", paper: pending }, window.location.origin)
      setPending(null)
    }, 150)
    return () => clearTimeout(timer)
  }, [showStore, pending])

  const openStore = (storeId?: string) => {
    if (storeId) setPending(Number(storeId))
    router.push(paperToolHref("store"), { scroll: false })
  }

  return (
    <>
      {enabled && showStore && (
        <div className="flex shrink-0 items-center border-b bg-background px-4 py-1.5 text-sm">
          {signedOut ? (
            <Link className="text-primary underline" href={`/login?callbackUrl=${encodeURIComponent(paperToolHref("search"))}`}>
              {t("lit.tool.signIn")}
            </Link>
          ) : (
            <button type="button" className="inline-flex items-center gap-1.5 text-primary hover:underline" onClick={() => router.replace(paperToolHref("search", context), { scroll: false })}>
              <ArrowLeft className="h-4 w-4" aria-hidden />
              {t("lit.tool.back")}
            </button>
          )}
        </div>
      )}

      <div ref={appBox} className={showStore ? "relative flex min-h-0 flex-1 flex-col" : "hidden"}>
        {children}
      </div>

      {enabled && !signedOut && (
        <div className={showStore ? "hidden" : "flex min-h-0 flex-1 flex-col"}>
          {tabs === null ? (
            <p className="py-10 text-center text-sm text-muted-foreground">{t("common.loading")}</p>
          ) : (
            <LiteratureSearchView
              tool
              sourceList={tabs.length ? tabs : undefined}
              onOpenStore={store ? openStore : undefined}
              onPasteKey={isAdmin ? () => setKeysOpen(true) : undefined}
              panel={isAdmin && keysOpen ? <PaperKeysPanel onChanged={() => setVersion((v) => v + 1)} /> : null}
              toolbarEnd={
                <>
                  {store && (
                    <Button type="button" variant="outline" className="h-9 gap-1.5 px-2.5" aria-label={t("lit.tool.browse").replace("{name}", store.label)} title={t("lit.tool.browse").replace("{name}", store.label)} onClick={() => openStore()}>
                      <Database className="h-4 w-4" aria-hidden />
                      <span className="hidden lg:inline">{t("lit.tool.browse").replace("{name}", store.label)}</span>
                    </Button>
                  )}
                  {isAdmin && (
                    <Button type="button" variant={keysOpen ? "secondary" : "ghost"} size="icon" className="h-9 w-9" aria-expanded={keysOpen} aria-label={t("lit.tab.keys")} title={t("lit.tab.keys")} onClick={() => setKeysOpen((v) => !v)}>
                      <KeyRound className="h-4 w-4" aria-hidden />
                    </Button>
                  )}
                </>
              }
            />
          )}
        </div>
      )}
    </>
  )
}
