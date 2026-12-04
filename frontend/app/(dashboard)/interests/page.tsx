"use client"

import { useSession } from "next-auth/react"
import { useRouter } from "next/navigation"
import { useEffect } from "react"
import { InterestsView } from "@/components/interests-view"
import { useLanguage } from "@/contexts/language-context"
import { ScrollPage } from "@/components/scroll-page"

export default function InterestsPage() {
  const { status } = useSession()
  const router = useRouter()
  const { t } = useLanguage()

  useEffect(() => {
    if (status === "unauthenticated") {
      router.replace("/login?callbackUrl=/interests")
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
        <InterestsView />
      </div>
    </ScrollPage>
  )
}
