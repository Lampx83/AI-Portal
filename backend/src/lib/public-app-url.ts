/**
 * NEXTAUTH_URL chuẩn (next-auth v4 + basePath) có dạng https://host/base/api/auth.
 * Các redirect trang (/login) và URL public cần base https://host/base (bỏ /api/auth).
 */
export function publicAppBaseFromNextAuthUrl(raw: string): string {
  const t = raw.trim().replace(/\/+$/, "")
  if (!t) return t
  try {
    const u = new URL(t)
    let path = (u.pathname || "").replace(/\/+$/, "") || ""
    if (path.endsWith("/api/auth")) path = path.slice(0, -"/api/auth".length).replace(/\/+$/, "") || ""
    return path && path !== "/" ? `${u.origin}${path}`.replace(/\/+$/, "") : u.origin
  } catch {
    return t
  }
}

export type RequestAddress = {
  host?: string
  forwardedHost?: string
  forwardedProto?: string
  protocol?: string
}

const firstValue = (v: string | undefined): string => (v ?? "").split(",")[0].trim()

function isLoopback(hostname: string): boolean {
  return hostname === "localhost" || hostname.endsWith(".localhost") || hostname === "[::1]" || /^127\./.test(hostname)
}

/**
 * Địa chỉ công khai của Portal (https://host/base) cho link lưu lại lâu dài, vd. link rút gọn in trong mã QR.
 * Ưu tiên NEXTAUTH_URL đã cấu hình: sau proxy của Next, header Host là tên container backend,
 * còn X-Forwarded-Host thì người gọi giả được. NEXTAUTH_URL trống, hỏng hoặc là localhost → theo request.
 */
export function resolvePublicAppBase(nextAuthUrl: string | undefined, addr: RequestAddress): string {
  let basePath = ""
  try {
    const configured = new URL(publicAppBaseFromNextAuthUrl(nextAuthUrl ?? ""))
    basePath = configured.pathname.replace(/\/+$/, "")
    if (!isLoopback(configured.hostname)) return `${configured.origin}${basePath}`
  } catch {
    // chưa cấu hình hoặc không phải URL
  }
  const proto = firstValue(addr.forwardedProto) || addr.protocol || "http"
  const host = firstValue(addr.forwardedHost) || firstValue(addr.host)
  return `${proto}://${host}${basePath}`
}
