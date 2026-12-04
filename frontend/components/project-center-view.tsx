"use client"

import { useState, useEffect } from "react"
import Link from "next/link"
import { useStableSession } from "@/lib/use-stable-session"
import { Pencil, BarChart3, MessageSquare, LayoutGrid, History } from "lucide-react"
import { Button } from "@/components/ui/button"
import { getProjectIcon } from "@/lib/project-icons"
import { getIconComponent, type IconName } from "@/lib/assistants"
import type { Project } from "@/types"
import { useLanguage } from "@/contexts/language-context"
import { GUEST_USER_ID } from "@/lib/chat"
import { ProjectLifecycleSummary } from "@/components/project-lifecycle-summary"
import { ProjectNextSteps } from "@/components/project-next-steps"
import { ProjectResearchQuestionCard } from "@/components/project-research-question-card"
import { ProjectStageReading } from "@/components/project-stage-reading"
import { useTools } from "@/hooks/use-tools"
import { LocalFolderCard } from "@/components/desktop/local-folder-card"

export type ChatAssistantOption = { alias: string; name: string; icon?: string }

interface ProjectCenterViewProps {
  project: Project
  /** Danh sách trợ lý để chọn chat (không gồm Trợ lý chính — mặc định khi không chọn; không gồm data) */
  chatAssistants?: ChatAssistantOption[]
  /** Khi có: chọn trợ lý tại chỗ (không chuyển trang), gọi với (alias, name) */
  onSelectAssistantForChat?: (alias: string, name: string) => void
}

/** Màn hình trung tâm khi chọn dự án: tên dự án, chọn trợ lý chat, công cụ. */
export function ProjectCenterView({ project, chatAssistants = [], onSelectAssistantForChat }: ProjectCenterViewProps) {
  const { t } = useLanguage()
  const { data: session } = useStableSession()
  const isGuest = !!(session?.user && (session.user as { id?: string }).id === GUEST_USER_ID)
  const name = project.name?.trim() || t("projectDetail.defaultName")
  const icon = (project.icon?.trim() || "FolderKanban") as string
  const IconComp = getProjectIcon(icon)
  const projectId = project?.id != null ? String(project.id) : ""
  const baseQuery = projectId ? `?rid=${encodeURIComponent(projectId)}` : ""
  // Trợ lý "data" không có trên mọi instance (Research không đăng ký → "Không tìm thấy trợ lý với alias: data"):
  // nếu có công cụ Phân tích định lượng (Quantis) thì mở công cụ đó.
  const { tools } = useTools()
  const dataHref = tools.some((x) => x.alias === "quantis") ? `/tools/quantis${baseQuery}` : `/assistants/data${baseQuery}`

  const openEditDialog = () => {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("open-edit-project", { detail: project }))
    }
  }

  return (
    <div className="flex flex-col items-center px-4 py-3 md:py-3 text-center w-full max-w-3xl m-auto">
      <div className="flex items-center justify-center mb-2 w-full">
        <div className="flex items-center gap-3 shrink-0 max-w-full">
          <div className="flex items-center justify-center w-12 h-12 rounded-xl bg-gradient-to-br from-blue-100 to-indigo-100 dark:from-blue-900/40 dark:to-indigo-900/40 shrink-0">
            <IconComp className="w-6 h-6 text-primary" />
          </div>
          <h1 className="text-2xl md:text-3xl font-semibold text-gray-900 dark:text-gray-100 flex items-center gap-2 min-w-0">
            <span className="truncate">{name}</span>
            <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0 text-muted-foreground hover:text-foreground" onClick={openEditDialog} title={t("projectDetail.editProject")} aria-label={t("projectDetail.editProject")}>
              <Pencil className="h-4 w-4" />
            </Button>
          </h1>
        </div>
      </div>
      <p className="text-sm text-muted-foreground mb-3">
        {t("projectDetail.selectAssistantOrTool")}
      </p>

      {!isGuest && <ProjectResearchQuestionCard key={projectId} project={project} />}
      {!isGuest && <ProjectNextSteps project={project} />}
      {!isGuest && <ProjectLifecycleSummary project={project} />}
      {!isGuest && <ProjectStageReading key={`reading-${projectId}`} project={project} />}

      {/* Chat with assistant */}
      {chatAssistants.length > 0 && (
        <div className="w-full mb-8 text-center">
          <h2 className="text-sm font-semibold text-gray-700 dark:text-gray-300 uppercase tracking-wider flex items-center justify-center gap-2 mb-3">
            <MessageSquare className="h-4 w-4" />
            {t("projectDetail.chatWithAssistant")}
          </h2>
          <div className="flex flex-wrap gap-2 justify-center">
            {chatAssistants.map((a) => {
              const AssistantIcon = getIconComponent((a.icon || "Bot") as IconName);
              return onSelectAssistantForChat ? (
                <Button
                  key={a.alias}
                  variant="outline"
                  size="sm"
                  className="gap-1.5"
                  onClick={() => onSelectAssistantForChat(a.alias, a.name)}
                >
                  <AssistantIcon className="h-4 w-4 shrink-0" />
                  {a.name}
                </Button>
              ) : (
                <Button key={a.alias} variant="outline" size="sm" className="gap-1.5" asChild>
                  <Link href={`/assistants/${encodeURIComponent(a.alias)}${baseQuery}`}>
                    <AssistantIcon className="h-4 w-4 shrink-0" />
                    {a.name}
                  </Link>
                </Button>
              );
            })}
            {!isGuest && (
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5"
                onClick={() => {
                  if (typeof window !== "undefined") {
                    window.dispatchEvent(new CustomEvent("open-project-chat-history", { detail: project }))
                  }
                }}
                title={t("projectDetail.viewChatHistoryTitle")}
              >
                <History className="h-4 w-4 shrink-0" />
                {t("projectDetail.chatHistory")}
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Thư mục trên máy — chỉ hiện trong ứng dụng desktop NEU Research */}
      {!isGuest && projectId && <LocalFolderCard projectId={projectId} />}

      {/* Công cụ (tools) */}
      <div className="w-full mb-8 text-center">
        <h2 className="text-sm font-semibold text-gray-700 dark:text-gray-300 uppercase tracking-wider flex items-center justify-center gap-2 mb-4">
          <LayoutGrid className="h-4 w-4" />
          {t("sidebar.tools")}
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-2xl mx-auto">
          <div className="p-4 rounded-xl border border-gray-200 dark:border-gray-700 bg-white/50 dark:bg-gray-800/30 text-center">
            <div className="flex items-center justify-center gap-2 mb-1">
              <BarChart3 className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span className="font-medium text-gray-900 dark:text-gray-100">{t("projectDetail.dataAnalysis")}</span>
            </div>
            <p className="text-xs text-muted-foreground mb-3">
              {t("projectDetail.dataAnalysisDesc")}
            </p>
            <Button variant="secondary" size="sm" className="gap-1.5" asChild>
              <Link href={dataHref}>
                <BarChart3 className="h-3.5 w-3.5" />
                {t("projectDetail.openTool")}
              </Link>
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
