"use client"

import { useSession } from "next-auth/react"
import { useRouter } from "next/navigation"
import { useEffect } from "react"
import { DeadlinesView } from "@/components/deadlines-view"
import { usePadvText } from "@/lib/padv-text"
import { ScrollPage } from "@/components/scroll-page"

export default function DeadlinesPage() {
  const { status } = useSession()
  const router = useRouter()
  const p = usePadvText()

  useEffect(() => {
    if (status === "unauthenticated") router.replace("/login?callbackUrl=/deadlines")
  }, [status, router])

  if (status === "loading" || status === "unauthenticated") {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <p className="text-muted-foreground">{p("padv.loading")}</p>
      </div>
    )
  }

  return (
    <ScrollPage>
      <div className="container max-w-3xl py-6">
        <DeadlinesView />
      </div>
    </ScrollPage>
  )
}
