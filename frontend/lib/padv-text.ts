"use client"
// Hook dịch cho bối cảnh nghiên cứu / trợ lý gợi ý / lịch hạn (khoá padv.*).
// Ưu tiên bản dịch đã gộp vào lib/i18n; chưa gộp thì dùng trực tiếp padvVi/padvEn (ngôn ngữ khác → tiếng Anh).
import { useCallback } from "react"
import { useLanguage } from "@/contexts/language-context"
import { padvVi, padvEn } from "@/lib/i18n/locales/project-advice"

export function usePadvText() {
  const { t, locale } = useLanguage()
  return useCallback(
    (key: string, params?: Record<string, string | number>) => {
      let s = t(key)
      if (s === key) s = (locale === "vi" ? padvVi[key] : padvEn[key]) ?? padvEn[key] ?? key
      if (params) for (const [k, v] of Object.entries(params)) s = s.split(`{${k}}`).join(String(v))
      return s
    },
    [t, locale]
  )
}

/** Chọn bản Việt hay Anh cho nội dung song ngữ từ API (ngôn ngữ khác → Anh). */
export function useIsVi(): boolean {
  const { locale } = useLanguage()
  return locale === "vi"
}
