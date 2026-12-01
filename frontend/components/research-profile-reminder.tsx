"use client"

import { useEffect, useState } from "react"
import { usePathname } from "next/navigation"
import { openProfileDialog } from "@/components/profile-settings-view"
import { useSession } from "next-auth/react"
import { X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useLanguage } from "@/contexts/language-context"
import { getMyResearchProfile } from "@/lib/api/research-profile"

const STORAGE_KEY = "rprofile-remind-until"
const SNOOZE_MS = 7 * 24 * 60 * 60 * 1000
const SHOW_DELAY_MS = 4000

function snoozedUntil(): number {
  try {
    return Number(localStorage.getItem(STORAGE_KEY) || 0) || 0
  } catch {
    return 0
  }
}

/**
 * Nhắc người dùng hoàn thiện hồ sơ nghiên cứu khi mức hoàn thiện < threshold (mặc định 60%).
 * Bấm "Để sau" → nhớ trong localStorage 7 ngày. Không hiện cho khách, ở trang hồ sơ, trang đăng nhập, hay khi không tải được hồ sơ.
 * Điều phối viên gắn vào layout dashboard: <ResearchProfileReminder />
 */
export function ResearchProfileReminder({ threshold = 60 }: { threshold?: number }) {
  const { t } = useLanguage()
  const { status } = useSession()
  const pathname = usePathname() || ""
  const [percent, setPercent] = useState<number | null>(null)
  const [hidden, setHidden] = useState(true)

  const skip = pathname.startsWith("/research-profile") || pathname.startsWith("/login") || pathname.startsWith("/setup")

  useEffect(() => {
    if (status !== "authenticated" || skip) return
    if (snoozedUntil() > Date.now()) return
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    getMyResearchProfile()
      .then((p) => {
        if (cancelled || p.completeness.percent >= threshold) return
        setPercent(p.completeness.percent)
        timer = setTimeout(() => !cancelled && setHidden(false), SHOW_DELAY_MS)
      })
      .catch(() => {
        /* không tải được hồ sơ → không nhắc */
      })
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
    }
  }, [status, skip, threshold])

  const later = () => {
    try {
      localStorage.setItem(STORAGE_KEY, String(Date.now() + SNOOZE_MS))
    } catch {
      /* bỏ qua */
    }
    setHidden(true)
  }

  if (hidden || percent === null || skip) return null
  return (
    <div
      role="dialog"
      aria-label={t("rprofile.remind.title")}
      className="fixed bottom-4 right-4 z-40 w-[calc(100vw-2rem)] max-w-sm rounded-lg border bg-background p-4 shadow-lg"
    >
      <button type="button" onClick={later} className="absolute right-2 top-2 rounded p-1 text-muted-foreground hover:bg-muted" aria-label={t("rprofile.remind.later")}>
        <X className="h-4 w-4" aria-hidden />
      </button>
      <p className="pr-6 text-sm font-semibold">{t("rprofile.remind.title")}</p>
      <p className="mt-1 text-sm text-muted-foreground">{t("rprofile.remind.body").split("{percent}").join(String(percent))}</p>
      <div className="mt-3 flex gap-2">
        <Button size="sm" onClick={() => openProfileDialog("research")}>
          {t("rprofile.remind.now")}
        </Button>
        <Button size="sm" variant="ghost" onClick={later}>
          {t("rprofile.remind.later")}
        </Button>
      </div>
    </div>
  )
}
