"use client"

import { useEffect } from "react"
import { usePathname } from "next/navigation"
import { useBranding } from "@/contexts/branding-context"
import { resolveDocumentTitle } from "@/lib/page-metadata"

const DEFAULT_TITLE = "AI Portal"

/**
 * Tiêu đề và thẻ meta do máy chủ dựng theo từng trang (generateMetadata). Trước đây chỗ này ghi đè tất cả bằng tên hệ
 * thống sau khi tải trang, nên công cụ tìm kiếm thấy mọi trang cùng một tiêu đề. Nay chỉ vá khi máy chủ còn để tên mặc định.
 */
export function SiteDocumentHead() {
  const { branding } = useBranding()
  const pathname = usePathname()
  const systemName = branding.systemName?.trim() ?? ""

  useEffect(() => {
    const next = resolveDocumentTitle(document.title, systemName, DEFAULT_TITLE)
    if (next) document.title = next
  }, [systemName, pathname])

  return null
}
