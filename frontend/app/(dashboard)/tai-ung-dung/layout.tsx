import type React from "react"
import type { Metadata } from "next"
import { absoluteUrl, clampDescription, getOgImages, getOgLocale, getSiteIdentity } from "@/lib/seo"

const PAGE_NAME = "Tải ứng dụng cho máy tính"

export async function generateMetadata(): Promise<Metadata> {
  const { title: system } = await getSiteIdentity()
  const canonical = absoluteUrl("/tai-ung-dung")
  const description = clampDescription(`Tải ứng dụng ${system} cho macOS và Windows: mở hệ thống trong cửa sổ riêng, không cần trình duyệt.`)
  const images = getOgImages()
  return {
    title: PAGE_NAME,
    description,
    ...(canonical ? { alternates: { canonical } } : {}),
    openGraph: {
      type: "website",
      siteName: system,
      locale: getOgLocale(),
      title: `${PAGE_NAME} - ${system}`,
      description,
      ...(canonical ? { url: canonical } : {}),
      ...(images.length ? { images } : {}),
    },
    twitter: {
      card: "summary_large_image",
      title: `${PAGE_NAME} - ${system}`,
      description,
      ...(images.length ? { images } : {}),
    },
  }
}

export default function DesktopDownloadLayout({ children }: { children: React.ReactNode }) {
  return children
}
