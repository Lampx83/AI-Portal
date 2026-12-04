"use client"

import { Suspense, useEffect } from "react"
import { useSession } from "next-auth/react"
import { useRouter } from "next/navigation"
import { LiteratureSearchView } from "@/components/literature-search-view"
import { PaperSourceSwitch } from "@/components/paper-source-switch"
import { useLanguage } from "@/contexts/language-context"
import { ScrollPage } from "@/components/scroll-page"

function LiteratureGate() {
  const { status } = useSession()
  const router = useRouter()
  const { t } = useLanguage()

  useEffect(() => {
    if (status === "unauthenticated") router.replace("/login?callbackUrl=/literature")
  }, [status, router])

  if (status === "loading" || status === "unauthenticated") {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <p className="text-muted-foreground">{t("lit.searching")}</p>
      </div>
    )
  }
  return (
    <ScrollPage>
      <div className="container max-w-5xl space-y-4 py-6">
        <PaperSourceSwitch current="external" />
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
