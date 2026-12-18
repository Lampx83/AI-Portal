/**
 * Khoá giới hạn tốc độ theo TÀI KHOẢN thay vì chỉ theo IP (góp ý phản biện 17/12/2026).
 * Nhiều người dùng chung một IP công cộng (Wi‑Fi hội trường, NAT trường học) nên tính theo IP làm người này chặn người kia.
 *
 * Quy tắc:
 *  - Có phiên đăng nhập hợp lệ (JWT NextAuth kiểm chữ ký) và id không phải tài khoản dùng chung (khách/hệ thống) → "u:<id>".
 *  - Còn lại (chưa đăng nhập, khách, cookie giả/hết hạn, lỗi kiểm tra) → "ip:<IP>". Cookie giả không giúp né giới hạn vì chữ ký phải đúng.
 * Kết quả kiểm tra được nhớ 60 giây theo cookie phiên để không giải mã JWT ở mỗi request.
 */
import type { Request } from "express"
import { ipKeyGenerator } from "express-rate-limit"
import { getSetting } from "./settings"
import { parseCookies } from "./parse-cookies"
import { SYSTEM_USER_ID, GUEST_USER_ID, UUID_RE } from "./chat/constants"

export type SessionVerifier = (cookieHeader: string, headers: Request["headers"]) => Promise<string | null>

const SESSION_COOKIE_RE = /(?:^|;\s*)(?:__Secure-)?next-auth\.session-token(?:\.\d+)?=/
const SHARED_IDS = new Set([SYSTEM_USER_ID, GUEST_USER_ID])
const CACHE_TTL_MS = 60_000
const CACHE_MAX = 5000

/** Kiểm tra chữ ký JWT NextAuth, trả id người dùng hoặc null. Không truy vấn CSDL. */
export const verifyNextAuthSession: SessionVerifier = async (cookieHeader, headers) => {
  const secret = getSetting("NEXTAUTH_SECRET")
  if (!secret) return null
  const { getToken } = await import("next-auth/jwt")
  const token = (await getToken({ req: { cookies: parseCookies(cookieHeader), headers } as any, secret })) as { id?: string } | null
  return typeof token?.id === "string" ? token.id : null
}

export function createRateLimitKeyGenerator(verify: SessionVerifier = verifyNextAuthSession, now: () => number = Date.now) {
  const cache = new Map<string, { id: string | null; exp: number }>()
  return async function rateLimitKey(req: Request): Promise<string> {
    const ipKey = `ip:${ipKeyGenerator(req.ip || "0.0.0.0")}`
    const cookie = req.headers.cookie
    if (!cookie || !SESSION_COOKIE_RE.test(cookie)) return ipKey
    let hit = cache.get(cookie)
    if (!hit || hit.exp < now()) {
      let id: string | null = null
      try {
        id = await verify(cookie, req.headers)
      } catch {
        id = null
      }
      if (cache.size >= CACHE_MAX) cache.clear()
      hit = { id, exp: now() + CACHE_TTL_MS }
      cache.set(cookie, hit)
    }
    if (hit.id && UUID_RE.test(hit.id) && !SHARED_IDS.has(hit.id)) return `u:${hit.id}`
    return ipKey
  }
}

export const rateLimitKey = createRateLimitKeyGenerator()
