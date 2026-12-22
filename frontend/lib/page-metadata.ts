// lib/page-metadata.ts — Hàm thuần dựng tiêu đề/mô tả trang (không gọi mạng, dùng được cả máy chủ lẫn trình duyệt).

/** Google cắt tiêu đề quanh 60-70 ký tự: dài hơn thì chỉ giữ tên hệ thống. */
const HOME_TITLE_MAX = 70

export type HomeMetadataInput = {
  systemName: string
  systemSubtitle?: string
  /** Câu giới thiệu của trang chào (Admin → Trang). */
  pageSubtitle?: string
  orgName?: string
  /** PORTAL_HOME_TITLE / PORTAL_HOME_DESCRIPTION: từng nơi triển khai tự đặt. */
  envTitle?: string
  envDescription?: string
}

const clean = (s?: string) => (s ?? "").replace(/\s+/g, " ").trim()
const sentence = (s: string) => (/[.!?…]$/.test(s) ? s : `${s}.`)

/** Tiêu đề và mô tả trang chủ. Không viết cứng nội dung của nơi triển khai nào: lấy từ branding hoặc biến môi trường. */
export function buildHomeMetadata(input: HomeMetadataInput): { title: string; description: string } {
  const name = clean(input.systemName)
  const subtitle = clean(input.systemSubtitle)
  const combined = !subtitle ? name : subtitle.startsWith(name) ? subtitle : `${name} - ${subtitle}`
  const title = clean(input.envTitle) || (combined.length <= HOME_TITLE_MAX ? combined : name)

  const parts = [subtitle || name]
  const page = clean(input.pageSubtitle)
  if (page && !parts.includes(page)) parts.push(page)
  const org = clean(input.orgName)
  if (org && !parts.join(" ").toLowerCase().includes(org.toLowerCase())) parts.push(org)
  return { title, description: clean(input.envDescription) || parts.map(sentence).join(" ") }
}

/**
 * Tiêu đề do máy chủ dựng (generateMetadata) là chuẩn: mỗi trang một tên riêng, Google đọc đúng tên đó.
 * Chỉ thay khi máy chủ chưa lấy được tên hệ thống nên còn để tên mặc định. Trả null = giữ nguyên.
 */
export function resolveDocumentTitle(current: string, systemName: string, defaultName: string): string | null {
  const name = systemName.trim()
  if (!name || name === defaultName) return null
  if (!current.trim() || current === defaultName) return name
  const suffix = ` - ${defaultName}`
  return current.endsWith(suffix) ? `${current.slice(0, -suffix.length)} - ${name}` : null
}
