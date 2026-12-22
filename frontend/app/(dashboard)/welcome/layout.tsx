import type React from "react"
import type { Metadata } from "next"
import { absoluteUrl, clampDescription, getOgImages, getOgLocale, getOrganization, getSiteIdentity } from "@/lib/seo"
import { getInitialLanguage, getInitialWelcomeConfig } from "@/lib/server-branding"
import { buildHomeMetadata } from "@/lib/page-metadata"

// Trang chủ. Tiêu đề và mô tả lấy từ branding của chính deployment (cùng một image chạy cho Tuyển sinh, Research và Apps),
// hoặc PORTAL_HOME_TITLE / PORTAL_HOME_DESCRIPTION khi nơi triển khai muốn câu riêng cho công cụ tìm kiếm.
//
// Trang này CỐ Ý để static vì gánh phần lớn lưu lượng; nội dung vẫn có trong HTML vì page.tsx lấy sẵn ở máy chủ.
export async function generateMetadata(): Promise<Metadata> {
  const [{ title: system, description: siteDescription }, language] = await Promise.all([getSiteIdentity(), getInitialLanguage()])
  const config = await getInitialWelcomeConfig(language?.defaultLocale || "en")
  const home = buildHomeMetadata({
    systemName: system,
    systemSubtitle: siteDescription,
    pageSubtitle: config?.subtitle,
    orgName: getOrganization().name,
    envTitle: process.env.PORTAL_HOME_TITLE,
    envDescription: process.env.PORTAL_HOME_DESCRIPTION,
  })
  const canonical = absoluteUrl("/welcome")
  const description = clampDescription(home.description)
  const images = getOgImages()
  return {
    title: { absolute: home.title },
    description,
    ...(canonical ? { alternates: { canonical } } : {}),
    openGraph: {
      type: "website",
      siteName: system,
      locale: getOgLocale(),
      title: home.title,
      description,
      ...(canonical ? { url: canonical } : {}),
      ...(images.length ? { images } : {}),
    },
    twitter: {
      card: "summary_large_image",
      title: home.title,
      description,
      ...(images.length ? { images } : {}),
    },
  }
}

export default function WelcomeLayout({ children }: { children: React.ReactNode }) {
  return children
}
