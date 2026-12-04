"use client"

import { Suspense, useEffect } from "react"
import { useSession } from "next-auth/react"
import { useRouter, useSearchParams } from "next/navigation"
import { LiteratureSearchView } from "@/components/literature-search-view"
import { useTools } from "@/hooks/use-tools"
import { PAPER_TOOL_ALIAS, literatureRedirect } from "@/lib/paper-tabs"
import { useLanguage } from "@/contexts/language-context"
import { ScrollPage } from "@/components/scroll-page"

function LiteratureGate() {
  const { status } = useSession()
  const router = useRouter()
  const { t } = useLanguage()
  const params = useSearchParams()
  const { tools, loading: toolsLoading } = useTools()
  // Có công cụ tra cứu bài báo thì phần tìm nguồn ngoài nằm trong các tab của công cụ đó.
  const hasPaperTool = tools.some((x) => (x.alias ?? "").trim().toLowerCase() === PAPER_TOOL_ALIAS)

  useEffect(() => {
    if (status === "unauthenticated") router.replace("/login?callbackUrl=/literature")
  }, [status, router])

  useEffect(() => {
    if (status === "authenticated" && hasPaperTool) router.replace(literatureRedirect(params ?? new URLSearchParams()))
  }, [status, hasPaperTool, params, router])

  if (status === "loading" || status === "unauthenticated" || toolsLoading || hasPaperTool) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <p className="text-muted-foreground">{t("lit.searching")}</p>
      </div>
    )
  }
  return (
    <ScrollPage>
      <div className="container max-w-5xl py-6">
        <LiteratureSearchView />
      </div>
    </ScrollPage>
  )
}

export default function LiteraturePage() {
  return (
    <Suspense fallback={null}>
      <LiteratureGate />
    </Suspense>
  )
}
