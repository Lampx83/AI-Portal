"use client"

import { useState, useEffect, useRef, useMemo } from "react"
import { useRouter, usePathname } from "next/navigation"
import { useStableSession } from "@/lib/use-stable-session"
import { GUEST_USER_ID } from "@/lib/chat"
import { Button } from "@/components/ui/button"
import { PlusCircle, ChevronLeft, ChevronRight, LayoutGrid, Home, Bot, History } from "lucide-react"
import type { Dispatch, SetStateAction } from "react"
import type { Project } from "@/types"
import { Suspense } from "react"
// data
import { useAssistants } from "@/hooks/use-assistants"
import { useTools } from "@/hooks/use-tools"
import { usePinnedAssistants } from "@/hooks/use-pinned-assistants"
import { useToolsDisplayOrder } from "@/hooks/use-tools-display-order"
import { useAssistantsDisplayOrder } from "@/hooks/use-assistants-display-order"


import { useChatSessions } from "@/hooks/use-chat-session"
import { useActiveProject } from "@/contexts/active-project-context"
import { useLanguage } from "@/contexts/language-context"
import { useBranding } from "@/contexts/branding-context"
import { getStoredSessionId, setStoredSessionId } from "@/lib/assistant-session-storage"
import { safeRandomUUID } from "@/lib/crypto-polyfill"

// sections
import ApplicationsSection from "@/components/sidebar/applications-section"
import AssistantsSection from "@/components/sidebar/assistants-section"
import MyProjectsSection from "@/components/sidebar/my-projects-section"
import { usePadvText } from "@/lib/padv-text"
import ChatHistorySection, { type ChatHistoryItem } from "@/components/sidebar/chat-history-section"
import { AssistantChatHistoryDialog } from "@/components/sidebar/assistant-chat-history-dialog"






/** Đầu trang gửi sự kiện này khi bấm nút menu trên điện thoại. */
export const OPEN_SIDEBAR_EVENT = "open-sidebar"
const LG_BREAKPOINT = 1024
const isSmallScreen = () => window.matchMedia(`(max-width: ${LG_BREAKPOINT}px)`).matches

interface SidebarProps {
  setActiveView?: (assistantId: string) => void
  setActiveProject: Dispatch<SetStateAction<Project | null>>
  projects?: Project[]
  projectsEnabled?: boolean
  onAddProjectClick: () => void
  onAddProjectSuccess?: (project: Project) => void
  onSeeMoreClick: () => void
  onSeeMoreToolsClick?: () => void
  onSeeMoreProjectsClick?: () => void
  onEditProjectClick?: (project: Project) => void
  onViewChatHistoryClick?: (project: Project) => void
  onNewChatClick: () => void
}

export function Sidebar({
  setActiveView,
  setActiveProject,
  projects = [],
  projectsEnabled = true,
  onAddProjectClick,
  onAddProjectSuccess,
  onSeeMoreClick,
  onSeeMoreToolsClick,
  onSeeMoreProjectsClick,
  onEditProjectClick,
  onViewChatHistoryClick,
  onNewChatClick,
}: SidebarProps) {
  const router = useRouter()
  const pathname = usePathname()
  const { data: session } = useStableSession()
  const isGuest = !!(session?.user && (session.user as { id?: string }).id === GUEST_USER_ID)
  const { branding } = useBranding()
  const hideNewChat = branding.hideNewChatOnAdmin === true
  const hideToolsSection = branding.hideToolsOnAdmin === true
  const hideAssistantsSection = branding.hideAssistantsOnAdmin === true
  const hideChatHistorySection = branding.hideChatHistoryOnAdmin === true
  const hideAppsAllOnAdmin = branding.hideAppsAllOnAdmin === true
  const hideAssistantsAllOnAdmin = branding.hideAssistantsAllOnAdmin === true
  // Thanh bên chỉ dựng ở trình duyệt nên đọc bề rộng ngay lần đầu, tránh nháy bản mở rộng trên điện thoại.
  const [isCollapsed, setIsCollapsed] = useState(() => typeof window !== "undefined" && isSmallScreen())
  const [assistantHistoryDialog, setAssistantHistoryDialog] = useState<{ alias: string; name: string } | null>(null)
  const userToggledRef = useRef(false)
  const { t, toolNames } = useLanguage()
  const pt = usePadvText()

  // Apps: from tools table; only pinned (admin + user) show in sidebar (cần toolsLoading trước để truyền vào useAssistants)
  const { pinnedTools: appAssistants, loading: toolsLoading } = useTools()
  // Fetch assistants sau khi tools đã load xong (khi đang ở /tools) để ưu tiên trang tool, không delay cố định
  const shouldDeferAssistants = Boolean(pathname?.startsWith("/tools") && toolsLoading)
  const { assistants, loading: assistantsLoading } = useAssistants({ deferUntil: shouldDeferAssistants })

  const toolsDisplayOrder = useToolsDisplayOrder()
  const assistantsDisplayOrder = useAssistantsDisplayOrder()
  // Assistants from DB (excluding central, data; default = central)
  const visibleAssistants = useMemo(
    () =>
      assistants.filter((a) => {
        if (["central", "main"].includes(a.alias) || a.health !== "healthy") return false
        const cfg = (a.config_json ?? a.configJson ?? {}) as { hide_from_sidebar?: boolean }
        return cfg.hide_from_sidebar !== true
      }),
    [assistants]
  )
  const { userPinnedAliases: userPinnedAssistantAliases, userUnpinnedAliases: userUnpinnedAssistantAliases } = usePinnedAssistants()
  /** Chỉ hiện trên sidebar khi admin ghim (pinned) hoặc người dùng ghim trong Portal — không fallback “10 agent đầu” (tránh hiện agent chỉ bật “panel trái” nhưng chưa ghim trang chủ). */
  const assistantsToShow = useMemo(() => {
    const userPinnedSet = new Set(userPinnedAssistantAliases.map((a) => a.toLowerCase()))
    const userUnpinnedSet = new Set(userUnpinnedAssistantAliases.map((a) => a.toLowerCase()))
    return visibleAssistants.filter((a) => {
      const key = a.alias.toLowerCase()
      if (userPinnedSet.has(key)) return true
      if (userUnpinnedSet.has(key)) return false
      return !!a.pinned
    })
  }, [visibleAssistants, userPinnedAssistantAliases, userUnpinnedAssistantAliases])

  const sortedAppAssistants = useMemo(() => {
    const orderMap = new Map(toolsDisplayOrder.map((a, i) => [a, i]))
    return appAssistants.slice().sort((a, b) => {
      const i = orderMap.get(a.alias.toLowerCase()) ?? 1e9
      const j = orderMap.get(b.alias.toLowerCase()) ?? 1e9
      return i - j
    })
  }, [appAssistants, toolsDisplayOrder])

  const sortedAssistantsToShow = useMemo(() => {
    const orderMap = new Map(assistantsDisplayOrder.map((a, i) => [a, i]))
    return assistantsToShow.slice().sort((a, b) => {
      const i = orderMap.get(a.alias.toLowerCase()) ?? 1e9
      const j = orderMap.get(b.alias.toLowerCase()) ?? 1e9
      return i - j
    })
  }, [assistantsToShow, assistantsDisplayOrder])

  // User email + active project to filter chat history per project
  const userEmail = session?.user?.email ?? undefined
  const { activeProject } = useActiveProject()

  const { items, loading, error, hasMore, loadMore, reload, reloadSilent } = useChatSessions({
    userId: userEmail,
    projectId: activeProject?.id != null ? String(activeProject.id) : undefined,
    // Trong dự án: thấy cuộc trò chuyện của mọi thành viên (của người khác chỉ xem).
    scope: activeProject?.id != null && !isGuest ? "project" : undefined,
    pageSize: 20,
  })
  // Hẹn giờ và sự kiện đăng ký một lần: gọi qua ref để luôn dùng đúng dự án đang mở.
  const reloadRef = useRef({ reload, reloadSilent })
  reloadRef.current = { reload, reloadSilent }

  // Chỉ refresh khi pathname đổi (không gọi reload ngay lúc mount → tránh trùng với useChatSessions)
  const prevPathnameRef = useRef<string | null>(null)
  useEffect(() => {
    const prev = prevPathnameRef.current
    prevPathnameRef.current = pathname
    if (prev !== null && prev !== pathname) {
      reload()
      closeOnSmallScreen()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname])

  // Cập nhật danh sách chat định kỳ (reloadSilent = không bật loading, tránh spinner quay liên tục)
  useEffect(() => {
    const interval = setInterval(() => {
      reloadRef.current.reloadSilent()
    }, 30_000)

    return () => clearInterval(interval)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** Màn hình nhỏ: menu nằm đè lên trang nên chọn xong thì đóng lại. */
  function closeOnSmallScreen() {
    if (isSmallScreen()) setIsCollapsed(true)
  }

  // Điện thoại: mở bằng nút menu ở đầu trang, đóng bằng phím Esc
  useEffect(() => {
    const open = () => {
      userToggledRef.current = true
      setIsCollapsed(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) closeOnSmallScreen()
    }
    window.addEventListener(OPEN_SIDEBAR_EVENT, open)
    window.addEventListener("keydown", onKey)
    return () => {
      window.removeEventListener(OPEN_SIDEBAR_EVENT, open)
      window.removeEventListener("keydown", onKey)
    }
  }, [])

  // Listen for custom event to reload after send
  useEffect(() => {
    const handleChatMessageSent = () => {
      // Reload when new message is sent
      reloadRef.current.reload()
    }

    if (typeof window !== 'undefined') {
      window.addEventListener('chat-message-sent', handleChatMessageSent)
      return () => {
        window.removeEventListener('chat-message-sent', handleChatMessageSent)
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const chatHistoryItems: ChatHistoryItem[] = useMemo(() => {
    return items.map((s) => {
      const date = new Date(s.updated_at ?? s.created_at)
      const label =
        s.title?.trim() ||
        t("chat.sessionLabel").replace("{date}", date.toLocaleDateString())
      return {
        id: s.id,
        title: label,
        assistant_alias: s.assistant_alias ?? "central",
        author: s.is_mine === false ? s.author_name || pt("padv.share.member") : undefined,
        projectId: s.project_id ?? undefined,
      }
    })
  }, [items, t, pt])

  const totalMessages = useMemo(() => {
    return items.reduce((sum, item) => sum + (item.message_count || 0), 0)
  }, [items])


  // Dialog states (opened via onSeeMoreClick / onSeeMoreToolsClick)
  const [isAddProjectOpen, setIsAddProjectOpen] = useState(false)
  const [isEditProjectOpen, setIsEditProjectOpen] = useState(false)
  const [selectedProjectForEdit, setSelectedProjectForEdit] = useState<Project | null>(null)
  const [isChatHistoryOpen, setIsChatHistoryOpen] = useState(false)
  const [selectedProjectForChat, setSelectedProjectForChat] = useState<Project | null>(null)

  useEffect(() => {
    const mq = window.matchMedia(`(max-width: ${LG_BREAKPOINT}px)`)
    const applyByMQ = (matches: boolean) => {
      if (!userToggledRef.current) setIsCollapsed(matches)
    }
    applyByMQ(mq.matches)
    const handler = (e: MediaQueryListEvent) => applyByMQ(e.matches)
    mq.addEventListener?.("change", handler)
    mq.addListener?.(handler)
    return () => {
      mq.removeEventListener?.("change", handler)
      mq.removeListener?.(handler)
    }
  }, [])

  const isActiveRoute = (route: string) => pathname === route || pathname.startsWith(route)
  // Tools: use path /tools/ for embedded editor (e.g. Write)
  const handleAppClick = (alias: string) => {
    closeOnSmallScreen()
    setActiveProject(null)
    router.push(`/tools/${alias}`)
  }
  // Assistants: use /assistants/ with session id
  const handleAssistantClick = (alias: string) => {
    closeOnSmallScreen()
    setActiveProject(null)
    const stored = getStoredSessionId(alias)
    const sid = stored ?? safeRandomUUID()
    if (!stored) setStoredSessionId(alias, sid)
    router.push(`/assistants/${alias}?sid=${sid}`)
  }
  const handleNewChat = () => {
    closeOnSmallScreen()
    onNewChatClick()
  }
  const handleGoHome = () => {
    closeOnSmallScreen()
    setActiveProject(null)
    router.push("/welcome")
  }
  const handleProjectClick = (project: Project) => {
    closeOnSmallScreen()
    setActiveProject(project)
    const stored = getStoredSessionId("central")
    const sid = stored ?? safeRandomUUID()
    if (!stored) setStoredSessionId("central", sid)
    const rid = project?.id != null ? String(project.id) : ""
    router.push(rid ? `/assistants/central?sid=${sid}&rid=${encodeURIComponent(rid)}` : `/assistants/central?sid=${sid}`)
  }

  const handleNewChatWithAssistant = (alias: string) => {
    closeOnSmallScreen()
    setActiveProject(null)
    const sid = safeRandomUUID()
    setStoredSessionId(alias, sid)
    router.push(`/assistants/${alias}?sid=${sid}`)
  }

  const handleViewAssistantChatHistory = (alias: string, name: string) => {
    setAssistantHistoryDialog({ alias, name })
  }

  const handleSelectAssistantSession = (alias: string, sessionId: string) => {
    closeOnSmallScreen()
    setActiveProject(null)
    router.replace(`/assistants/${alias}?sid=${sessionId}`, { scroll: false })
    setAssistantHistoryDialog(null)
  }

  const handlePickChatSession = (item: ChatHistoryItem) => {
    closeOnSmallScreen()
    const rawAlias = item.assistant_alias ?? "central"
    const alias = rawAlias === "main" ? "central" : rawAlias
    // Cuộc trò chuyện của chính dự án đang mở: mở ngay trong dự án (cần để người cùng dự án xem được ở chế độ chỉ đọc).
    if (item.projectId && activeProject?.id != null && String(activeProject.id) === item.projectId) {
      router.push(`/assistants/${alias}?sid=${item.id}&rid=${item.projectId}`)
      return
    }
    setActiveProject(null)
    if (alias === "central") {
      router.push(`/assistants/central?sid=${item.id}&openFloating=1`)
    } else {
      router.push(`/assistants/${alias}?sid=${item.id}`)
    }
  }


  return (
    <Suspense fallback={null}>
      {/* Mobile (<lg): nền mờ khi mở rộng — bấm để đóng. Desktop ẩn (lg:hidden). */}
      {!isCollapsed && (
        <div
          className="absolute inset-0 z-30 bg-black/40 lg:hidden"
          aria-hidden="true"
          onClick={() => {
            userToggledRef.current = true
            setIsCollapsed(true)
          }}
        />
      )}
      <aside
        id="app-sidebar"
        className={`${isCollapsed ? "hidden sm:flex w-20 px-2.5 lg:shadow-none" : "flex w-[300px] max-w-[85vw] px-2.5 shadow-2xl lg:shadow-none"} absolute inset-y-0 left-0 z-40 lg:static lg:z-auto shrink-0 bg-gradient-to-b from-gray-50 to-gray-100 dark:from-gray-900 dark:to-gray-950 flex-col h-full border-r border-gray-200 dark:border-gray-800 transition-all duration-300 py-4 pb-0`}
      >
        {!isCollapsed ? (
          <>
            <div className="mb-6 relative flex justify-center items-center h-10">
              {!hideNewChat ? (
                <Button
                  className="justify-center bg-brand hover:bg-brand/90 text-white shadow-lg hover:shadow-xl transition-all duration-200"
                  onClick={handleNewChat}
                >
                  <PlusCircle className="h-4 w-4 mr-2" />
                  {t("chat.newChat")}
                </Button>
              ) : (
                <Button
                  className="justify-center bg-brand hover:bg-brand/90 text-white shadow-lg hover:shadow-xl transition-all duration-200"
                  onClick={handleGoHome}
                >
                  <Home className="h-4 w-4 mr-2" />
                  {t("sidebar.home")}
                </Button>
              )}
              <Button
                variant="ghost"
                size="icon"
                className="absolute left-0 h-10 w-10 hover:bg-gray-200 dark:hover:bg-gray-800 transition-all duration-200"
                onClick={() => {
                  userToggledRef.current = true
                  setIsCollapsed((v) => !v)
                }}
                aria-label={t("common.collapse")}
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
            </div>

            <div className="flex-1 overflow-y-auto -mx-2 space-y-6">
              {projectsEnabled && (
                <MyProjectsSection
                  items={projects}
                  onSelect={handleProjectClick}
                  onEdit={onEditProjectClick}
                  onAdd={onAddProjectClick}
                  initialShowCount={5}
                  activeProjectId={activeProject?.id != null ? String(activeProject.id) : null}
                  onSeeMoreClick={onSeeMoreProjectsClick}
                />
              )}

              {!hideToolsSection && (
                <ApplicationsSection
                  assistants={sortedAppAssistants}
                  loading={toolsLoading}
                  isActiveRoute={isActiveRoute}
                  onAssistantClick={handleAppClick}
                  onSeeMoreClick={onSeeMoreToolsClick}
                  hideSeeAllOnAdmin={hideAppsAllOnAdmin}
                />
              )}

              {!hideAssistantsSection && (
                <AssistantsSection
                  assistants={sortedAssistantsToShow}
                  loading={assistantsLoading}
                  limit={Math.max(10, sortedAssistantsToShow.length + 1)}
                  isActiveRoute={isActiveRoute}
                  onAssistantClick={handleAssistantClick}
                  onSeeMoreClick={onSeeMoreClick}
                  onNewChatWithAssistant={handleNewChatWithAssistant}
                  onViewAssistantChatHistory={session?.user && !isGuest ? handleViewAssistantChatHistory : undefined}
                  hideSeeAllOnAdmin={hideAssistantsAllOnAdmin}
                />
              )}

              {(!session?.user || isGuest) && !hideChatHistorySection && (
                <div className="px-2">
                  <div className="rounded-xl border border-dashed border-gray-300 dark:border-gray-600 p-3 text-xs text-muted-foreground flex gap-2">
                    <History className="h-4 w-4 flex-shrink-0 mt-0.5" />
                    <span>{t("chat.guestNoHistory")}</span>
                  </div>
                </div>
              )}

              {session?.user && !isGuest && !hideChatHistorySection && (
                <ChatHistorySection
                  initialItems={chatHistoryItems}
                  totalMessages={totalMessages}
                  loading={loading}
                  errorMessage={error ?? undefined}
                  onPickSession={handlePickChatSession}
                  onDeleteSuccess={() => {
                    reload()
                  }}
                />
              )}
            </div>
          </>
        ) : (
          /* Collapsed View */
          <div className="flex flex-col items-center space-y-3 sm:space-y-6">
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 hover:bg-gray-200 dark:hover:bg-gray-800 transition-all duration-200"
              onClick={() => {
                userToggledRef.current = true
                setIsCollapsed((v) => !v)
              }}
              aria-label={t("common.expand")}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>

            {!hideNewChat ? (
              <Button
                variant="ghost"
                size="icon"
                className="h-10 w-10 sm:h-12 sm:w-12 bg-brand hover:bg-brand/90 text-white shadow-lg hover:shadow-xl transition-all duration-200 rounded-lg"
                onClick={handleNewChat}
                title={t("chat.newChat")}
              >
                <PlusCircle className="h-5 w-5" />
              </Button>
            ) : (
              <Button
                variant="ghost"
                size="icon"
                className="h-10 w-10 sm:h-12 sm:w-12 bg-brand hover:bg-brand/90 text-white shadow-lg hover:shadow-xl transition-all duration-200 rounded-lg"
                onClick={handleGoHome}
                title={t("sidebar.home")}
              >
                <Home className="h-5 w-5" />
              </Button>
            )}

            {/* Collapsed: Tools — always show; when no pinned apps, show one icon to open tools dialog */}
            <div className="flex flex-col items-center space-y-1.5 sm:space-y-2">
              {sortedAppAssistants.length > 0 ? (
                sortedAppAssistants.map((assistant) => (
                  <Button
                    key={assistant.alias}
                    variant="ghost"
                    size="icon"
                    className={`h-9 w-9 sm:h-10 sm:w-10 hover:bg-gray-200 dark:hover:bg-gray-800 transition-all duration-200 rounded-lg ${isActiveRoute(`/tools/${assistant.alias}`) ? "bg-gray-200 dark:bg-gray-800" : ""}`}
                    onClick={() => handleAppClick(assistant.alias)}
                    title={toolNames[assistant.alias] ?? assistant.name}
                  >
                    <div className={`w-6 h-6 min-w-6 min-h-6 flex-shrink-0 aspect-square rounded flex items-center justify-center ${assistant.bgColor}`}>
                      <assistant.Icon className={`h-4 w-4 shrink-0 ${assistant.iconColor}`} />
                    </div>
                  </Button>
                ))
              ) : (
                onSeeMoreToolsClick && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-9 w-9 sm:h-10 sm:w-10 hover:bg-gray-200 dark:hover:bg-gray-800 transition-all duration-200 rounded-lg"
                    onClick={onSeeMoreToolsClick}
                    title={t("sidebar.tools")}
                  >
                    <LayoutGrid className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                  </Button>
                )
              )}
            </div>
            {/* Collapsed: Assistants — giống bản mở rộng: tôn trọng ẩn khu vực Trợ lý AI (mobile mặc định collapsed) */}
            {!hideAssistantsSection && (
            <div className="flex flex-col items-center space-y-1.5 sm:space-y-2">
              {sortedAssistantsToShow.length > 0 ? (
                sortedAssistantsToShow.slice(0, 10).map((assistant) => (
                  <Button
                    key={assistant.alias}
                    variant="ghost"
                    size="icon"
                    className={`h-9 w-9 sm:h-10 sm:w-10 hover:bg-gray-200 dark:hover:bg-gray-800 transition-all duration-200 rounded-lg ${isActiveRoute(`/assistants/${assistant.alias}`) ? "bg-gray-200 dark:bg-gray-800" : ""}`}
                    onClick={() => handleAssistantClick(assistant.alias)}
                    title={assistant.name}
                  >
                    <div className={`w-6 h-6 min-w-6 min-h-6 flex-shrink-0 aspect-square rounded flex items-center justify-center ${assistant.bgColor}`}>
                      <assistant.Icon className={`h-4 w-4 shrink-0 ${assistant.iconColor}`} />
                    </div>
                  </Button>
                ))
              ) : (
                onSeeMoreClick && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-9 w-9 sm:h-10 sm:w-10 hover:bg-gray-200 dark:hover:bg-gray-800 transition-all duration-200 rounded-lg"
                    onClick={onSeeMoreClick}
                    title={t("sidebar.assistantsTitle")}
                  >
                    <Bot className="h-5 w-5 text-amber-600 dark:text-amber-400" />
                  </Button>
                )
              )}
            </div>
            )}
          </div>
        )}

        {/* AssistantsDialog & ToolsDialog opened via onSeeMoreClick / onSeeMoreToolsClick */}

        {assistantHistoryDialog && (
          <AssistantChatHistoryDialog
            isOpen={!!assistantHistoryDialog}
            onOpenChange={(open) => !open && setAssistantHistoryDialog(null)}
            assistantAlias={assistantHistoryDialog.alias}
            assistantName={assistantHistoryDialog.name}
            items={chatHistoryItems}
            onSelectSession={(sessionId) => handleSelectAssistantSession(assistantHistoryDialog.alias, sessionId)}
            onDeleteSuccess={reload}
          />
        )}

      </aside>
    </Suspense>
  )
}
