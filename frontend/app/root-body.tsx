"use client"

import "@/lib/crypto-polyfill"
import type React from "react"
import { ThemeProvider } from "@/components/theme-provider"
import { SessionWrapper } from "@/app/(providers)/session-provider"
import { LanguageProvider, type InitialLanguage } from "@/contexts/language-context"
import { BrandingProvider } from "@/contexts/branding-context"
import type { Branding } from "@/lib/api/branding"
import { BackendCheck } from "@/app/(providers)/backend-check"
import { SiteDocumentHead } from "@/components/site-document-head"
import { Toaster } from "@/components/ui/toaster"
import { SurveyProvider } from "@/components/survey/SurveyProvider"
import { PageviewTracker } from "@/components/PageviewTracker"

const THEME_STORAGE_KEY = "neu-ui-theme"

type RootBodyProps = {
  children: React.ReactNode
  /** Máy chủ lấy sẵn để HTML đầu tiên đã có tên hệ thống và đúng ngôn ngữ; null thì trình duyệt tự tải. */
  initialBranding: Branding | null
  initialLanguage: InitialLanguage | null
}

export function RootBody({ children, initialBranding, initialLanguage }: RootBodyProps) {
  return (
    <SessionWrapper>
      <LanguageProvider initial={initialLanguage}>
        <BrandingProvider initial={initialBranding}>
          <BackendCheck>
            <SiteDocumentHead />
            <ThemeProvider storageKey={THEME_STORAGE_KEY}>
              {children}
              <Toaster />
              <SurveyProvider />
              <PageviewTracker />
            </ThemeProvider>
          </BackendCheck>
        </BrandingProvider>
      </LanguageProvider>
    </SessionWrapper>
  )
}
