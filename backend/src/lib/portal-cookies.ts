/**
 * Tên cookie đăng nhập riêng cho từng Portal chạy dưới subpath.
 *
 * Nhiều Portal có thể ở chung một tên miền (vd. /library, /apps) nhưng mỗi nơi có NEXTAUTH_SECRET riêng. NextAuth đặt
 * cookie cùng tên với Path=/, nên Portal này ghi đè phiên của Portal kia; tệ hơn, gặp phiên không giải mã được thì
 * /api/auth/session xoá luôn cookie đó → chỉ cần mở trang khác là mất đăng nhập.
 *
 * Trên trình duyệt, cookie có thêm tên Portal và chỉ gửi trong subpath đó: `__Secure-library.next-auth.session-token`,
 * Path=/library. Cần cả hai: tên riêng để không lẫn với cookie Path=/ cùng tên miền, Path riêng để phiên của các Portal
 * không cộng dồn vượt giới hạn 16 KB header của Node (phiên Microsoft mang access_token nên dài vài KB). Trong backend mọi nơi vẫn dùng
 * tên chuẩn của NextAuth: đổi tên lúc nhận yêu cầu (portalCookieMiddleware) và lúc trả Set-Cookie (scopeAuthResponse).
 * Portal ở gốc tên miền giữ tên chuẩn.
 *
 * Frontend có bản đọc tương ứng: frontend/lib/portal-cookies.ts (phải khớp quy tắc đặt tên).
 */
import type { NextFunction, Request, Response } from "express"
import { getToken } from "next-auth/jwt"
import { parseCookies } from "./parse-cookies"
import { getBootstrapEnv, getSetting } from "./settings"

const STANDARD_RE = /^(__Secure-|__Host-)?next-auth\./
const SESSION_RE = /^(?:__Secure-)?next-auth\.session-token(?:\.\d+)?$/
const LEGACY_SESSION = Symbol("legacySessionCookies")

function cleanBasePath(path: string): string {
  const p = path.trim().replace(/^\/+|\/+$/g, "")
  return /^[A-Za-z0-9._~/-]+$/.test(p) ? `/${p}` : ""
}

/** "/library" → "library"; "" hoặc "/" → "". */
export function portalCookieScope(basePath: string | undefined | null): string {
  return (basePath ?? "").trim().replace(/^\/+|\/+$/g, "").replace(/[^A-Za-z0-9_-]+/g, "-")
}

/** Subpath lấy từ BASE_PATH, nếu không có thì từ NEXTAUTH_URL (vd. https://host/library/api/auth → /library). */
export function currentPortalBasePath(): string {
  const basePath = getSetting("BASE_PATH") || getBootstrapEnv("BASE_PATH")
  if (basePath) return cleanBasePath(basePath)
  try {
    const url = getSetting("NEXTAUTH_URL") || getBootstrapEnv("NEXTAUTH_URL")
    return cleanBasePath(new URL(url).pathname.replace(/\/api\/auth\/?$/, ""))
  } catch {
    return ""
  }
}

/** next-auth.x → <scope>.next-auth.x, giữ tiền tố __Secure-/__Host-. Tên đã đổi hoặc cookie khác: giữ nguyên. */
export function toScopedName(name: string, scope: string): string {
  return scope ? name.replace(STANDARD_RE, (_m, p = "") => `${p}${scope}.next-auth.`) : name
}

function toStandardName(name: string, scope: string): string | null {
  for (const p of ["__Secure-", "__Host-", ""]) {
    const head = `${p}${scope}.next-auth.`
    if (name.startsWith(head)) return `${p}next-auth.${name.slice(head.length)}`
  }
  return null
}

/**
 * Đưa cookie của Portal này về tên chuẩn. Có cookie tên riêng thì bỏ cookie tên chuẩn tương ứng (của Portal khác hoặc bản
 * cũ). Chưa có thì giữ cookie tên chuẩn để người đăng nhập từ trước không bị đăng xuất; tên của chúng nằm ở legacySession.
 */
export function normalizeCookieHeader(header: string, scope: string): { header: string; legacySession: string[] } {
  if (!scope || !header.includes("next-auth.")) return { header, legacySession: [] }
  const pairs = header.split(";").map((s) => s.trim()).filter(Boolean)
  const nameOf = (pair: string) => pair.split("=", 1)[0]!.trim()
  const own = new Map<string, string>()
  for (const pair of pairs) {
    const std = toStandardName(nameOf(pair), scope)
    if (std) own.set(std, `${std}${pair.slice(pair.indexOf("="))}`)
  }
  const hasOwnSession = [...own.keys()].some((n) => SESSION_RE.test(n))
  const kept: string[] = []
  const legacySession: string[] = []
  for (const pair of pairs) {
    const name = nameOf(pair)
    if (toStandardName(name, scope) || own.has(name)) continue
    if (SESSION_RE.test(name)) {
      if (hasOwnSession) continue
      legacySession.push(name)
    }
    kept.push(pair)
  }
  return { header: [...own.values(), ...kept].join("; "), legacySession: [...new Set(legacySession)] }
}

/** Đặt trước mọi middleware đọc cookie. */
export function portalCookieMiddleware(getBasePath: () => string = currentPortalBasePath) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (req.headers.cookie) {
      const { header, legacySession } = normalizeCookieHeader(req.headers.cookie, portalCookieScope(getBasePath()))
      req.headers.cookie = header
      ;(req as any)[LEGACY_SESSION] = legacySession
    }
    next()
  }
}

/**
 * Gọi trước NextAuth: đổi tên và Path của cookie trong Set-Cookie ngay trước khi gửi (__Host- bắt buộc Path=/). Cookie phiên tên cũ chỉ bị xoá khi nó giải mã
 * được bằng khoá của Portal này (tức là của mình, đang chuyển sang tên mới); của Portal khác thì để yên.
 */
export async function scopeAuthResponse(req: Request, res: Response, secret: string, basePath = currentPortalBasePath()): Promise<void> {
  const scope = portalCookieScope(basePath)
  if (!scope) return
  const legacy: string[] = (req as any)[LEGACY_SESSION] ?? []
  const legacyIsOurs =
    legacy.length > 0 &&
    !!(await getToken({
      req: { cookies: parseCookies(req.headers.cookie), headers: {} } as any,
      secret,
      secureCookie: legacy.some((n) => n.startsWith("__Secure-")),
    }).catch(() => null))

  const writeHead = res.writeHead
  res.writeHead = function (this: Response, ...args: any[]) {
    const current = res.getHeader("Set-Cookie")
    if (current !== undefined) {
      const list = (Array.isArray(current) ? current : [String(current)]).map(String)
      const touchesSession = list.some((c) => SESSION_RE.test(c.split("=", 1)[0]!))
      const out = list.map((c) => {
        const name = c.split("=", 1)[0]!
        const scoped = toScopedName(name, scope)
        if (scoped === name) return c
        const rest = c.slice(name.length)
        return scoped + (scoped.startsWith("__Host-") ? rest : rest.replace(/;\s*Path=\/(?=;|$)/i, `; Path=${basePath}`))
      })
      if (touchesSession && legacyIsOurs) {
        for (const name of legacy) {
          out.push(`${name}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${name.startsWith("__Secure-") ? "; Secure" : ""}`)
        }
      }
      res.setHeader("Set-Cookie", out)
    }
    return (writeHead as any).apply(res, args)
  } as any
}
