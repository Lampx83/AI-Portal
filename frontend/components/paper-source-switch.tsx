"use client"

import Link from "next/link"
import { BookOpen, Globe } from "lucide-react"
import { useLanguage } from "@/contexts/language-context"
import { useActiveProject } from "@/contexts/active-project-context"
import { useTools } from "@/hooks/use-tools"

const LIBRARY_ALIAS = "paperfinder"

/**
 * Chuyển giữa công cụ tra cứu kho bài báo của hệ thống (app nhúng) và trang tìm ở nguồn bên ngoài (/literature),
 * để người đang mở công cụ nhìn thấy ngay lối sang nguồn ngoài.
 */
export function PaperSourceSwitch({ current }: { current: "library" | "external" }) {
  const { t } = useLanguage()
  const { tools } = useTools()
  const { activeProject } = useActiveProject()
  // Bản cài không có công cụ kho bài báo thì không có gì để chuyển.
  if (!tools.some((x) => (x.alias ?? "").trim().toLowerCase() === LIBRARY_ALIAS)) return null

  const projectQuery = activeProject?.id != null ? `?projectId=${encodeURIComponent(String(activeProject.id))}` : ""
  const items = [
    { id: "library", href: `/tools/${LIBRARY_ALIAS}`, label: t("lit.src.library"), Icon: BookOpen },
    { id: "external", href: `/literature${projectQuery}`, label: t("lit.src.external"), Icon: Globe },
  ] as const

  return (
    <nav aria-label={t("lit.src.label")} data-testid="paper-source-switch" className="flex flex-wrap items-center gap-2">
      <span className="text-sm text-muted-foreground">{t("lit.src.label")}</span>
      {items.map(({ id, href, label, Icon }) => (
        <Link
          key={id}
          href={href}
          aria-current={id === current ? "page" : undefined}
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm transition-colors ${
            id === current ? "border-primary bg-primary text-primary-foreground" : "border-primary/40 text-primary hover:bg-primary/10"
          }`}
        >
          <Icon className="h-3.5 w-3.5" aria-hidden />
          {label}
        </Link>
      ))}
    </nav>
  )
}
