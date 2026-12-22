"use client"

import { useParams, usePathname } from "next/navigation"
import dynamic from "next/dynamic"
import { useCallback, useEffect, useRef, useState } from "react"
import { useSession } from "next-auth/react"
import { useTools } from "@/hooks/use-tools"
import { useTheme } from "@/components/theme-provider"
import { useLanguage } from "@/contexts/language-context"
import { useActiveProject } from "@/contexts/active-project-context"
import { API_CONFIG } from "@/lib/config"
import { ToolRatingButton } from "@/components/tool-rating-button"
import { PaperSearchWorkspace } from "@/components/paper-search-workspace"
import { PAPER_TOOL_ALIAS } from "@/lib/paper-tabs"

const FloatingChatWidget = dynamic(() => import("@/components/floating-chat-widget").then((m) => m.FloatingChatWidget), { ssr: false })

/** Get basePath at runtime from pathname (e.g. /base-path/tools/datium → /base-path) when build does not set NEXT_PUBLIC_BASE_PATH. */
function getRuntimeBasePath(pathname: string): string {
  if (!pathname || typeof pathname !== "string") return ""
  const match = pathname.match(/^(.+)\/tools\/[^/]+$/)
  return match ? match[1].replace(/\/+$/, "") : ""
}

/** Tên và mô tả công cụ do máy chủ lấy từ manifest. */
export type ToolIntro = { name: string; description: string }

function Spinner() {
  return (
    <svg
      className="h-10 w-10 animate-spin text-slate-500 dark:text-gray-400"
      xmlns="http://www.w3.org/2000/svg"
      fill="none"
      viewBox="0 0 24 24"
      aria-hidden
    >
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
    </svg>
  )
}

/** Trong lúc tải: công cụ này làm gì, kèm vòng xoay. */
function ToolIntroBlock({ title, description, label }: { title: string; description: string; label: string }) {
  return (
    <div className="flex max-w-xl flex-col items-center gap-3 px-6 text-center text-muted-foreground">
      {title && <h1 className="text-xl font-semibold text-foreground">{title}</h1>}
      {description && <p className="text-sm leading-relaxed">{description}</p>}
      <Spinner />
      <span className="text-sm font-medium">{label}</span>
    </div>
  )
}

function ToolLoadingBlock({ title, description, label }: { title: string; description: string; label: string }) {
  return (
    <div className="flex h-full min-h-0 bg-gradient-to-b from-slate-50 via-white to-slate-50 dark:from-gray-950 dark:via-gray-900 dark:to-gray-950">
      <div className="flex-1 min-w-0 flex flex-col overflow-hidden items-center justify-center">
        <ToolIntroBlock title={title} description={description} label={label} />
      </div>
    </div>
  )
}

export function ToolClient({ intro }: { intro: ToolIntro | null }) {
  const params = useParams()
  const pathname = usePathname()
  const aliasRaw = typeof params?.alias === "string" ? params.alias : (params?.alias as string[])?.[0] ?? ""
  const alias = aliasRaw.trim().toLowerCase()
  const { tools, loading } = useTools()
  const { theme } = useTheme()
  const [resolved, setResolved] = useState(false)
  /** Resolved theme for iframe: only set after first client run so iframe gets correct theme (avoids F5 always showing light). */
  const [resolvedTheme, setResolvedTheme] = useState<"light" | "dark" | null>(null)
  const [runtimeBasePath, setRuntimeBasePath] = useState<string | null>(null)
  const [iframeLoaded, setIframeLoaded] = useState(false)
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const recordedOpenRef = useRef(false)
  const iframeLoadTimeoutsRef = useRef<ReturnType<typeof setTimeout>[]>([])
  const iframeShownAtRef = useRef<number>(0)
  const { data: session } = useSession()

  const MIN_LOADING_MS = 400

  const tool = tools.find((t) => (t.alias ?? "").trim().toLowerCase() === alias)

  // Reset iframe loaded state and timer when switching to another tool
  useEffect(() => {
    setIframeLoaded(false)
    iframeShownAtRef.current = 0
  }, [alias])

  // Ghi nhận một lần mở app cho thống kê (Admin Overview)
  useEffect(() => {
    if (!tool?.alias || recordedOpenRef.current) return
    recordedOpenRef.current = true
    const base = API_CONFIG.baseUrl.replace(/\/+$/, "")
    const url = `${base}/api/tools/${encodeURIComponent(tool.alias)}/opened`
    fetch(url, { method: "POST", credentials: "include" }).catch(() => {})
  }, [tool?.alias])

  // Tiêu đề tab do route layout (generateMetadata) đặt: "‹Tên app› - ‹Hệ thống…›".

  // Bắn event GA4 "app_view" mỗi lần mở app, kèm tên/alias app. Cách này KHÔNG phụ thuộc thời điểm
  // (GA gửi page_view rất sớm, trước khi title kịp đổi) nên thống kê "app nào" luôn chính xác.
  // Xem: Realtime → Event count; báo cáo: đăng ký custom dimension "app_name" (event scope, tham số app_name).
  useEffect(() => {
    if (!tool?.alias || !tool?.name) return
    const gtag = (window as unknown as { gtag?: (...args: unknown[]) => void }).gtag
    if (typeof gtag !== "function") return
    gtag("event", "app_view", {
      app_alias: tool.alias,
      app_name: tool.name,
      page_path: typeof window !== "undefined" ? window.location.pathname : undefined,
    })
  }, [tool?.alias, tool?.name])

  const THEME_STORAGE_KEY = "neu-ui-theme"
  function resolveTheme(): "light" | "dark" {
    if (typeof window === "undefined") return "light"
    try {
      const stored = localStorage.getItem(THEME_STORAGE_KEY)
      if (stored === "dark" || stored === "light") return stored
      return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"
    } catch {
      return "light"
    }
  }

  const { locale: portalLocale, t, toolNames } = useLanguage()
  const title = toolNames[alias] ?? intro?.name ?? tool?.name ?? ""
  const description = intro?.description ?? ""
  // Dự án đang mở ở thanh bên: gửi kèm cho trợ lý nổi để câu hỏi như «tìm chuyên gia cho dự án này» có ngữ cảnh.
  const { activeProject } = useActiveProject()
  const activeProjectId = activeProject?.id != null ? String(activeProject.id) : undefined
  const effectiveLocale = portalLocale || "en"
  const envBasePath = (typeof process.env.NEXT_PUBLIC_BASE_PATH === "string" ? process.env.NEXT_PUBLIC_BASE_PATH : "").replace(/\/+$/, "") || ""
  const basePath = envBasePath || (runtimeBasePath ?? "")
  const basePathKnown = !!envBasePath || runtimeBasePath !== null
  const embedPath = tool && basePathKnown ? (basePath ? `${basePath}/embed/${tool.alias}` : `/embed/${tool.alias}`) : null

  useEffect(() => {
    if (typeof window === "undefined") return
    const inferred = getRuntimeBasePath(window.location.pathname)
    setRuntimeBasePath(inferred)
  }, [pathname])

  useEffect(() => {
    if (loading) return
    setResolved(true)
  }, [loading])

  // Resolved theme: run once on mount so iframe gets correct theme before first paint (avoids F5 → light)
  useEffect(() => {
    setResolvedTheme(resolveTheme())
  }, [])
  // Keep in sync when Portal theme or system preference changes
  useEffect(() => {
    if (resolvedTheme === null) return
    const root = document.documentElement
    const apply = () => setResolvedTheme(resolveTheme())
    apply()
    if (theme === "system") {
      const mq = window.matchMedia("(prefers-color-scheme: dark)")
      mq.addEventListener("change", apply)
      return () => mq.removeEventListener("change", apply)
    }
    const onStorage = (e: StorageEvent) => {
      if (e.key === THEME_STORAGE_KEY) apply()
    }
    window.addEventListener("storage", onStorage)
    return () => window.removeEventListener("storage", onStorage)
  }, [theme, resolvedTheme])

  const sendThemeToIframe = useCallback(() => {
    if (!resolvedTheme || !iframeRef.current?.contentWindow) return
    try {
      iframeRef.current.contentWindow.postMessage(
        { type: "portal-theme", theme: resolvedTheme },
        "*"
      )
    } catch {
      /* ignore */
    }
  }, [resolvedTheme])

  // Same check the header uses for the Admin link. The embedded app only uses this to show/hide admin
  // controls; every write is still re-authorized server-side from the session cookie.
  const [isPortalAdmin, setIsPortalAdmin] = useState(false)
  useEffect(() => {
    if (!session?.user) {
      setIsPortalAdmin(false)
      return
    }
    let cancelled = false
    const apiBase = API_CONFIG.baseUrl || ""
    fetch(apiBase ? `${apiBase}/api/auth/admin-check` : "/api/auth/admin-check", { credentials: "include" })
      .then((res) => (res.ok ? res.json() : { is_admin: false }))
      .then((data) => {
        if (!cancelled) setIsPortalAdmin(!!data?.is_admin)
      })
      .catch(() => {
        if (!cancelled) setIsPortalAdmin(false)
      })
    return () => {
      cancelled = true
    }
  }, [session?.user])

  /** Gửi user Portal vào iframe (Surveylab, v.v.) khi embed không nhận được cookie → tránh hiển thị "Tài khoản khách". */
  const sendPortalUserToIframe = useCallback(() => {
    if (!session?.user || !iframeRef.current?.contentWindow) return
    const u = session.user as { id?: string; email?: string | null; name?: string | null }
    if (!u?.id) return
    // Tên tài khoản Khách do backend đặt cứng tiếng Việt ("Khách"); app nhúng chỉ hiển thị lại
    // chuỗi này nên phải dịch tại đây theo locale, nếu không tiếng Anh vẫn hiện "Khách".
    const rawName = u.name ?? u.email ?? ""
    const displayName =
      portalLocale === "en" && (rawName === "Khách" || rawName === "Tài khoản khách") ? "Guest" : rawName
    try {
      iframeRef.current.contentWindow.postMessage(
        {
          type: "PORTAL_USER",
          user: {
            id: u.id,
            email: u.email ?? "",
            name: displayName,
            isAdmin: isPortalAdmin,
          },
        },
        "*"
      )
    } catch {
      /* ignore */
    }
  }, [session?.user, portalLocale, isPortalAdmin])

  useEffect(() => {
    sendThemeToIframe()
  }, [sendThemeToIframe])

  useEffect(() => {
    sendPortalUserToIframe()
  }, [sendPortalUserToIframe])

  useEffect(() => {
    return () => {
      iframeLoadTimeoutsRef.current.forEach(clearTimeout)
      iframeLoadTimeoutsRef.current = []
    }
  }, [])

  // Ứng dụng nhúng (Surveylab, Writium, …) xin user khi iframe không có cookie session — trả lời PORTAL_USER ngay
  useEffect(() => {
    // Each app asks with its own type (EXPERTFINDER_…, PLAGIARISM_CHECKER_…); answer any *_NEED_PORTAL_USER.
    const isNeedUser = (type: unknown) =>
      typeof type === "string" && (type === "PORTAL_APP_NEED_USER" || type.endsWith("_NEED_PORTAL_USER"))
    const onMessage = (e: MessageEvent) => {
      if (!isNeedUser(e.data?.type)) return
      sendPortalUserToIframe()
    }
    window.addEventListener("message", onMessage)
    return () => window.removeEventListener("message", onMessage)
  }, [sendPortalUserToIframe])

  if (!resolved || loading) {
    return <ToolLoadingBlock title={title} description={description} label={t("common.loading")} />
  }

  if (!alias) {
    return (
      <div className="flex h-full min-h-0 bg-gradient-to-b from-slate-50 via-white to-slate-50 dark:from-gray-950 dark:via-gray-900 dark:to-gray-950">
        <div className="flex-1 min-w-0 overflow-auto p-6 text-sm text-muted-foreground">
          Application name is missing.
        </div>
      </div>
    )
  }

  if (!tool) {
    return (
      <div className="flex h-full min-h-0 bg-gradient-to-b from-slate-50 via-white to-slate-50 dark:from-gray-950 dark:via-gray-900 dark:to-gray-950">
        <div className="flex-1 min-w-0 overflow-auto p-6 text-sm text-muted-foreground">
          Application not found for alias: <b>{aliasRaw || alias}</b>
        </div>
      </div>
    )
  }

  if (tool && !basePathKnown) {
    return <ToolLoadingBlock title={title} description={description} label={t("common.loading")} />
  }

  // Wait for resolved theme so iframe gets correct theme (avoids F5 always showing light)
  if (embedPath && resolvedTheme === null) {
    return <ToolLoadingBlock title={title} description={description} label={t("common.loading")} />
  }

  const embedSrc = embedPath && resolvedTheme ? `${embedPath}?theme=${resolvedTheme}&locale=${encodeURIComponent(effectiveLocale)}` : ""
  const toolConfig = (tool?.config_json ?? {}) as { floatingAssistantEnabled?: boolean; floatingAssistantAlias?: string }
  const floatingAssistantEnabled = toolConfig.floatingAssistantEnabled === true
  const floatingAssistantAlias =
    typeof toolConfig.floatingAssistantAlias === "string" ? toolConfig.floatingAssistantAlias.trim() : ""

  if (embedPath && resolvedTheme && embedSrc) {
    const handleIframeLoad = () => {
      sendThemeToIframe()
      sendPortalUserToIframe()
      iframeLoadTimeoutsRef.current.forEach(clearTimeout)
      iframeLoadTimeoutsRef.current = []
      const t1 = setTimeout(sendPortalUserToIframe, 200)
      const t2 = setTimeout(sendPortalUserToIframe, 800)
      iframeLoadTimeoutsRef.current = [t1, t2]
      const elapsed = Date.now() - iframeShownAtRef.current
      const remain = Math.max(0, MIN_LOADING_MS - elapsed)
      if (remain > 0) {
        setTimeout(() => setIframeLoaded(true), remain)
      } else {
        setIframeLoaded(true)
      }
    }
    return (
      <div className="flex h-full min-h-0 bg-gradient-to-b from-slate-50 via-white to-slate-50 dark:from-gray-950 dark:via-gray-900 dark:to-gray-950">
        <div
          className="flex-1 min-h-0 flex flex-col w-full overflow-hidden relative"
          ref={(el) => {
            if (el && !iframeShownAtRef.current) iframeShownAtRef.current = Date.now()
          }}
        >
          <PaperSearchWorkspace enabled={alias === PAPER_TOOL_ALIAS} projectId={activeProjectId} isAdmin={isPortalAdmin}>
            <iframe
              ref={iframeRef}
              src={embedSrc}
              className="w-full flex-1 min-h-0 border-0"
              title={tool.name ?? alias}
              onLoad={handleIframeLoad}
            />
            {iframeLoaded && <ToolRatingButton alias={tool.alias} toolName={tool.name ?? tool.alias} />}
            {iframeLoaded ? (
              // Công cụ nằm trong iframe: giữ tên và mô tả cho trình đọc màn hình và công cụ tìm kiếm.
              <div className="sr-only">
                <h1>{title}</h1>
                {description && <p>{description}</p>}
              </div>
            ) : (
              <div className="absolute inset-0 flex items-center justify-center bg-slate-50/95 dark:bg-gray-950/95 z-10" aria-busy="true">
                <ToolIntroBlock title={title} description={description} label={t("common.loading")} />
              </div>
            )}
          </PaperSearchWorkspace>
        </div>
        {floatingAssistantEnabled && floatingAssistantAlias && (
          <FloatingChatWidget alias={floatingAssistantAlias} allowExpandToFullPage projectId={activeProjectId} />
        )}
      </div>
    )
  }

  return (
    <div className="flex h-full min-h-0 bg-gradient-to-b from-slate-50 via-white to-slate-50 dark:from-gray-950 dark:via-gray-900 dark:to-gray-950">
      <div className="flex-1 min-w-0 overflow-auto p-6 text-sm text-muted-foreground">
        Application &quot;{tool?.name ?? alias}&quot; has no embed UI.
      </div>
    </div>
  )
}
