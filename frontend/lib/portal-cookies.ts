/**
 * Đọc cookie phiên của đúng Portal này. Portal chạy dưới subpath (vd. /library) dùng cookie tên riêng
 * `__Secure-library.next-auth.session-token` để không đè phiên của Portal khác trên cùng tên miền.
 * Quy tắc đặt tên và lý do: backend/src/lib/portal-cookies.ts (hai nơi phải khớp nhau).
 */
const SESSION_RE = /^(?:__Secure-)?next-auth\.session-token(?:\.\d+)?$/

export function portalCookieScope(basePath: string | undefined | null): string {
  return (basePath ?? "").trim().replace(/^\/+|\/+$/g, "").replace(/[^A-Za-z0-9_-]+/g, "-")
}

const SCOPE = portalCookieScope(process.env.NEXT_PUBLIC_BASE_PATH)

/** Cookie phiên với tên chuẩn của NextAuth, các mảnh .0 .1 … đúng thứ tự. Chưa có cookie tên riêng thì dùng cookie tên cũ. */
export function getSessionCookies(cookieHeader: string | null | undefined, scope = SCOPE): { name: string; value: string }[] {
  if (!cookieHeader || !cookieHeader.includes("next-auth.session-token")) return []
  const own: { name: string; value: string }[] = []
  const standard: { name: string; value: string }[] = []
  for (const part of cookieHeader.split(";")) {
    const eq = part.indexOf("=")
    if (eq === -1) continue
    const name = part.slice(0, eq).trim()
    const value = part.slice(eq + 1).trim()
    if (SESSION_RE.test(name)) standard.push({ name, value })
    else if (scope) {
      const std = name.replace(`${scope}.next-auth.`, "next-auth.")
      if (std !== name && SESSION_RE.test(std)) own.push({ name: std, value })
    }
  }
  const index = (n: string) => Number(/\.(\d+)$/.exec(n)?.[1] ?? 0)
  return (own.length ? own : standard).sort((a, b) => index(a.name) - index(b.name))
}

/** Đối tượng req tối thiểu cho getToken() của next-auth/jwt. */
export function sessionRequest(headers: Headers, cookies = getSessionCookies(headers.get("cookie"))): any {
  return { cookies: { getAll: () => cookies }, headers }
}
