"use client"

import { useSession } from "next-auth/react"
import { useRouter } from "next/navigation"
import { useEffect } from "react"
import { SavedPapersView } from "@/components/saved-papers-view"
import { useLanguage } from "@/contexts/language-context"
import { ScrollPage } from "@/components/scroll-page"

export default function SavedPapersPage() {
  const { status } = useSession()
  const router = useRouter()
  const { t } = useLanguage()

  useEffect(() => {
    if (status === "unauthenticated") {
      router.replace("/login?callbackUrl=/saved-papers")
    }
  }, [status, router])

  if (status === "loading" || status === "unauthenticated") {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <p className="text-muted-foreground">{t("pdata.loading")}</p>
      </div>
    )
  }

  return (
    <ScrollPage>
      <div className="container max-w-4xl py-6">
        <SavedPapersView />
      </div>
    </ScrollPage>
  )
}
