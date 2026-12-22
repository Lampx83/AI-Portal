"use client"

import type React from "react"

import { useState, useEffect, useCallback, Suspense, useRef } from "react"
import dynamic from "next/dynamic"
import { getProjects } from "@/lib/api/projects"
import { Header } from "@/components/header"
import { OPEN_SIDEBAR_EVENT, Sidebar } from "@/components/sidebar/sidebar"
import { MountOnOpen } from "@/components/mount-on-open"
import { OnboardingTour } from "@/components/onboarding-tour"
import { EventBridge } from "@/components/event-bridge"
import { ResearchProfileReminder } from "@/components/research-profile-reminder"
import { ActiveProjectProvider } from "@/contexts/active-project-context"
import { ToolsProvider } from "@/contexts/tools-context"
import { useBranding } from "@/contexts/branding-context"
import { useRouter, usePathname, useSearchParams } from "next/navigation"
import { getStoredSessionId, setStoredSessionId } from "@/lib/assistant-session-storage"
import { safeRandomUUID } from "@/lib/crypto-polyfill"
import { useSession } from "next-auth/react"
import type { Project } from "@/types"

const AddProjectDialog = dynamic(() => import("@/components/add-project-dialog").then((m) => m.AddProjectDialog), { ssr: false })
const AssistantsDialog = dynamic(() => import("@/components/assistants-dialog").then((m) => m.AssistantsDialog), { ssr: false })
const ToolsDialog = dynamic(() => import("@/components/tools-dialog").then((m) => m.ToolsDialog), { ssr: false })
const ProjectsDialog = dynamic(() => import("@/components/projects-dialog").then((m) => m.ProjectsDialog), { ssr: false })
const EditProjectDialog = dynamic(() => import("@/components/edit-project-dialog").then((m) => m.EditProjectDialog), { ssr: false })
const ProjectChatHistoryDialog = dynamic(() => import("@/components/project-chat-history-dialog").then((m) => m.ProjectChatHistoryDialog), { ssr: false })

/**
 * Chọn dự án đang mở theo ?rid= khi ở Trợ lý chính. Đứng riêng trong Suspense vì useSearchParams() làm mọi thứ cùng
 * ranh giới không vào được HTML dựng sẵn: để ở layout thì các trang công khai chỉ còn vòng xoay, công cụ tìm kiếm không đọc được chữ.
 */
function ProjectFromQuery({ projects, setActiveProject }: { projects: Project[]; setActiveProject: React.Dispatch<React.SetStateAction<Project | null>> }) {
  const pathname = usePathname()
  const rid = useSearchParams()?.get("rid")
  useEffect(() => {
    if (!rid) return
    const isCentralOrData = pathname?.includes("/assistants/central") || pathname?.includes("/assistants/data")
    if (!isCentralOrData) return
    setActiveProject((prev) => {
      if (prev?.id != null && (String(prev.id) === rid || prev.id === rid)) return prev
      const found = projects.find((p) => String(p.id) === rid || p.id === rid)
      return found ?? prev
    })
  }, [pathname, rid, projects, setActiveProject])
  return null
}

function DashboardLayoutInner({
  children,
}: {
  children: React.ReactNode
}) {
  const router = useRouter()
  const pathname = usePathname()
  const { branding } = useBranding()
  const projectsEnabled = branding.projectsEnabled !== false
  const hideAssistantsSection = branding.hideAssistantsOnAdmin === true
  const [activeProject, setActiveProject] = useState<Project | null>(null)
  const [isAddProjectOpen, setIsAddProjectOpen] = useState(false)
  const [isAssistantsDialogOpen, setIsAssistantsDialogOpen] = useState(false)
  const [isToolsDialogOpen, setIsToolsDialogOpen] = useState(false)
  const [isProjectsDialogOpen, setIsProjectsDialogOpen] = useState(false)
  const [isEditProjectOpen, setIsEditProjectOpen] = useState(false)
  const [editProjectInitialTab, setEditProjectInitialTab] = useState<"info" | "lifecycle" | "context">("info")
  const [isChatHistoryOpen, setIsChatHistoryOpen] = useState(false)
  const [selectedProjectForEdit, setSelectedProjectForEdit] = useState<Project | null>(null)
  const [selectedProjectForChat, setSelectedProjectForChat] = useState<Project | null>(null)
  const [layoutMounted, setLayoutMounted] = useState(false)
  const [projects, setProjects] = useState<Project[]>([])
  const { status: sessionStatus } = useSession()

  const loadProjects = useCallback(async () => {
    try {
      const list = await getProjects()
      setProjects(list)
    } catch (_) {}
  }, [])

  /** Load projects và đồng bộ activeProject (để tên dự án đã sửa hiển thị đúng) */
  const loadProjectsAndSyncActive = useCallback(async () => {
    try {
      const list = await getProjects()
      setProjects(list)
      setActiveProject((prev) =>
        prev ? list.find((p) => String(p.id) === String(prev.id)) ?? prev : null
      )
    } catch (_) {}
  }, [setActiveProject])

  useEffect(() => {
    // Chỉ gọi API projects khi đã đăng nhập và đang ở route có sidebar (tránh 401 khi chưa đăng nhập /tools, /assistants, ...)
    if (sessionStatus === "loading" || sessionStatus === "unauthenticated") return
    const path = (pathname ?? "").replace(/\/+$/, "") || "/"
    const isRouteWithProjects =
      path.startsWith("/assistants") || path.startsWith("/tools") || path === "/admin" || path.startsWith("/admin/") || path === "/welcome" || path.startsWith("/welcome/")
    const needsProjects = projectsEnabled && isRouteWithProjects
    if (needsProjects) loadProjects()
  }, [sessionStatus, projectsEnabled, pathname, loadProjects])

  useEffect(() => {
    const openAddProject = () => {
      if (projectsEnabled) setIsAddProjectOpen(true)
    }
    window.addEventListener("open-add-project", openAddProject)
    return () => window.removeEventListener("open-add-project", openAddProject)
  }, [projectsEnabled])

  useEffect(() => {
    const onInviteAccepted = () => loadProjects()
    window.addEventListener("project-invite-accepted", onInviteAccepted)
    return () => window.removeEventListener("project-invite-accepted", onInviteAccepted)
  }, [loadProjects])

  useEffect(() => {
    const onProjectUpdated = () => {
      if (sessionStatus !== "authenticated") return
      getProjects().then((list) => {
        setProjects(list)
        setActiveProject((prev) => (prev ? list.find((p) => String(p.id) === String(prev.id)) ?? prev : null))
      })
    }
    window.addEventListener("project-updated", onProjectUpdated)
    return () => window.removeEventListener("project-updated", onProjectUpdated)
  }, [sessionStatus, setActiveProject])

  useEffect(() => setLayoutMounted(true), [])

  useEffect(() => {
    if (hideAssistantsSection) setIsAssistantsDialogOpen(false)
  }, [hideAssistantsSection])
  const handleEditProject = useCallback((project: Project) => {
    setSelectedProjectForEdit(project)
    setEditProjectInitialTab("info")
    setIsEditProjectOpen(true)
  }, [])

  // Mở thẳng một tab của hộp chỉnh sửa dự án (từ màn hình chính của dự án)
  useEffect(() => {
    const opener = (tab: "lifecycle" | "context") => (e: Event) => {
      const project = (e as CustomEvent<Project>).detail
      if (!project) return
      setSelectedProjectForEdit(project)
      setEditProjectInitialTab(tab)
      setIsEditProjectOpen(true)
    }
    const openLifecycle = opener("lifecycle")
    const openContext = opener("context")
    window.addEventListener("open-project-lifecycle", openLifecycle)
    window.addEventListener("open-project-context", openContext)
    return () => {
      window.removeEventListener("open-project-lifecycle", openLifecycle)
      window.removeEventListener("open-project-context", openContext)
    }
  }, [])

  // Quay lại cửa sổ này: tải lại dự án để thấy phần người khác trong nhóm vừa sửa (tối đa 1 lần/15 giây).
  const lastProjectRefresh = useRef(0)
  useEffect(() => {
    if (sessionStatus !== "authenticated" || !projectsEnabled) return
    const refresh = () => {
      if (document.visibilityState !== "visible" || Date.now() - lastProjectRefresh.current < 15_000) return
      lastProjectRefresh.current = Date.now()
      void loadProjectsAndSyncActive()
    }
    window.addEventListener("focus", refresh)
    document.addEventListener("visibilitychange", refresh)
    return () => {
      window.removeEventListener("focus", refresh)
      document.removeEventListener("visibilitychange", refresh)
    }
  }, [sessionStatus, projectsEnabled, loadProjectsAndSyncActive])

  // Chọn sang dự án khác cũng lấy bản mới nhất.
  const activeProjectId = activeProject?.id != null ? String(activeProject.id) : ""
  useEffect(() => {
    if (activeProjectId && sessionStatus === "authenticated") void loadProjectsAndSyncActive()
  }, [activeProjectId, sessionStatus, loadProjectsAndSyncActive])

  useEffect(() => {
    const openEditProject = (e: Event) => {
      const project = (e as CustomEvent<Project>).detail
      if (project) handleEditProject(project)
    }
    window.addEventListener("open-edit-project", openEditProject)
    return () => window.removeEventListener("open-edit-project", openEditProject)
  }, [handleEditProject])

  const handleViewChatHistory = useCallback((project: Project) => {
    setSelectedProjectForChat(project)
    setIsChatHistoryOpen(true)
  }, [])

  useEffect(() => {
    const openProjectChatHistory = (e: Event) => {
      const project = (e as CustomEvent<Project>).detail
      if (project) handleViewChatHistory(project)
    }
    window.addEventListener("open-project-chat-history", openProjectChatHistory)
    return () => window.removeEventListener("open-project-chat-history", openProjectChatHistory)
  }, [handleViewChatHistory])

  const handleDeleteProject = () => {
    loadProjects()
  }

  const handleNavigateToAssistant = (assistantId: string) => {
    setActiveProject(null)
    router.push(`/assistants/${assistantId}`)
  }

  // New chat = start with Main assistant (central)
  const handleNewChat = () => {
    setActiveProject(null)
    const sid = safeRandomUUID()
    setStoredSessionId("central", sid)
    router.push(`/assistants/central?sid=${sid}`)
  }

  const handleSelectProjectFromDialog = (project: Project) => {
    setActiveProject(project)
    const stored = getStoredSessionId("central")
    const sid = stored ?? safeRandomUUID()
    if (!stored) setStoredSessionId("central", sid)
    const rid = project?.id != null ? String(project.id) : ""
    router.push(rid ? `/assistants/central?sid=${sid}&rid=${encodeURIComponent(rid)}` : `/assistants/central?sid=${sid}`)
  }

  const hasSidebar = !pathname?.startsWith("/store")

  return (
    <ActiveProjectProvider activeProject={activeProject} setActiveProject={setActiveProject}>
    <div className="flex flex-col min-h-0 h-[100dvh] w-full min-w-0 overflow-x-hidden bg-gray-100 dark:bg-gray-950">
      <Header onOpenMenu={hasSidebar ? () => window.dispatchEvent(new Event(OPEN_SIDEBAR_EVENT)) : undefined} />
      <Suspense fallback={null}>
        <ProjectFromQuery projects={projects} setActiveProject={setActiveProject} />
      </Suspense>

      <div className="relative flex flex-1 min-h-0 min-w-0 w-full overflow-hidden">
        {/* Thanh bên chỉ dựng ở trình duyệt; chừa sẵn đúng bề rộng để nội dung không bị xô khi nó hiện ra. */}
        {hasSidebar && !layoutMounted && (
          <div className="hidden w-[300px] shrink-0 border-r border-gray-200 bg-gray-50 dark:border-gray-800 dark:bg-gray-900 lg:block" aria-hidden />
        )}
        {layoutMounted && hasSidebar && (
        <Sidebar
          setActiveView={handleNavigateToAssistant}
          setActiveProject={setActiveProject}
          projects={projects}
          projectsEnabled={projectsEnabled}
          onAddProjectClick={() => projectsEnabled && setIsAddProjectOpen(true)}
          onAddProjectSuccess={(project) => {
            loadProjects()
            if (project) {
              setActiveProject(project)
              const params = new URLSearchParams()
              params.set("rid", String(project.id))
              router.push(`/assistants/central?${params.toString()}`, { scroll: false })
            }
          }}
          onSeeMoreClick={() => {
            if (!hideAssistantsSection) setIsAssistantsDialogOpen(true)
          }}
          onSeeMoreToolsClick={() => setIsToolsDialogOpen(true)}
          onSeeMoreProjectsClick={() => setIsProjectsDialogOpen(true)}
          onEditProjectClick={handleEditProject}
          onViewChatHistoryClick={handleViewChatHistory}
          onNewChatClick={handleNewChat}
        />
        )}

        <div className={`flex-1 min-h-0 min-w-0 flex flex-col bg-white dark:bg-gray-900 overflow-hidden ${hasSidebar ? "sm:pl-20 lg:pl-0" : ""}`}>
          <Suspense fallback={<ContentFallback />}>{children}</Suspense>
        </div>
      </div>

      <OnboardingTour />

      <MountOnOpen open={isAddProjectOpen}>
        <AddProjectDialog
          isOpen={isAddProjectOpen}
          onOpenChange={setIsAddProjectOpen}
          onSuccess={(project) => {
            loadProjects()
            if (project) {
              setActiveProject(project)
              const params = new URLSearchParams()
              if (pathname?.includes("/assistants/central")) {
                new URLSearchParams(window.location.search).forEach((value, key) => params.set(key, value))
              }
              params.set("rid", String(project.id))
              router.push(`/assistants/central?${params.toString()}`, { scroll: false })
            }
          }}
        />
      </MountOnOpen>
      <MountOnOpen open={isAssistantsDialogOpen}>
        <AssistantsDialog
          isOpen={isAssistantsDialogOpen}
          onOpenChange={setIsAssistantsDialogOpen}
          setActiveView={handleNavigateToAssistant}
          assistantsOnly
        />
      </MountOnOpen>
      <MountOnOpen open={isToolsDialogOpen}>
        <ToolsDialog
          isOpen={isToolsDialogOpen}
          onOpenChange={setIsToolsDialogOpen}
          setActiveView={handleNavigateToAssistant}
        />
      </MountOnOpen>
      {projectsEnabled && (
      <MountOnOpen open={isProjectsDialogOpen}>
        <ProjectsDialog
          isOpen={isProjectsDialogOpen}
          onOpenChange={setIsProjectsDialogOpen}
          projects={projects}
          onSelect={handleSelectProjectFromDialog}
          onAdd={() => {
            setIsProjectsDialogOpen(false)
            setIsAddProjectOpen(true)
          }}
          onEdit={handleEditProject}
          activeProjectId={activeProject?.id != null ? String(activeProject.id) : null}
        />
      </MountOnOpen>
      )}
      <MountOnOpen open={isEditProjectOpen}>
        <EditProjectDialog
          isOpen={isEditProjectOpen}
          onOpenChange={setIsEditProjectOpen}
          project={selectedProjectForEdit}
          initialTab={editProjectInitialTab}
          onDelete={handleDeleteProject}
          onSuccess={() => {
            void loadProjectsAndSyncActive()
            // Trang đang mở (ví dụ gợi ý bài báo) lấy dữ liệu từ dự án thì tải lại.
            window.dispatchEvent(new Event("project-saved"))
          }}
        />
      </MountOnOpen>
      <MountOnOpen open={isChatHistoryOpen}>
        <ProjectChatHistoryDialog
          isOpen={isChatHistoryOpen}
          onOpenChange={setIsChatHistoryOpen}
          project={selectedProjectForChat}
        />
      </MountOnOpen>
      <EventBridge />
      <ResearchProfileReminder />
    </div>
    </ActiveProjectProvider>
  )
}

function ContentFallback() {
  return (
    <div className="flex flex-1 items-center justify-center">
      <div className="h-10 w-10 animate-spin rounded-full border-4 border-primary border-t-transparent" />
    </div>
  )
}

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <ToolsProvider>
      <DashboardLayoutInner>{children}</DashboardLayoutInner>
    </ToolsProvider>
  )
}
