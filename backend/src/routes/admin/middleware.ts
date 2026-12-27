import { Request, Response } from "express"
import { getToken } from "next-auth/jwt"
import { getSetting } from "../../lib/settings"
import { adminRoleOf, viewerMayRead, type AdminRole } from "../../lib/admin-role"
import { redactInternalAddresses } from "../../lib/redact-addresses"
import { parseCookies } from "../../lib/parse-cookies"

/** Admin routes always enabled; access requires an authenticated admin (role in DB) OR a valid ADMIN_SECRET. */
export const allowAdmin = true

/**
 * True only when ADMIN_SECRET is configured AND the request presents it (cookie/header).
 * Fail-closed: when no ADMIN_SECRET is set, this path grants nothing (admin must come from the DB role).
 */
export function hasValidAdminSecret(req: Request): boolean {
  const secret = getSetting("ADMIN_SECRET")
  if (!secret) return false
  const cookieMatch = req.headers.cookie?.match(/admin_secret=([^;]+)/)
  const fromCookie = cookieMatch ? decodeURIComponent(cookieMatch[1].trim()) : null
  const fromHeader = req.headers["x-admin-secret"] as string | undefined
  return fromCookie === secret || fromHeader === secret
}

/** Quyền của phiên đang gọi, đọc từ CSDL. Lỗi thì coi như không có quyền. */
export async function getAdminRole(req: Request): Promise<AdminRole> {
  try {
    const secret = getSetting("NEXTAUTH_SECRET")
    if (!secret) return null
    const cookies = parseCookies(req.headers.cookie)
    return await adminRoleOf((await getToken({ req: { cookies, headers: req.headers } as any, secret })) as { id?: string; email?: string } | null)
  } catch {
    return null
  }
}

/** Chỉ đúng với quản trị viên đầy đủ, không tính người chỉ xem. */
export async function isAuthenticatedAdmin(req: Request): Promise<boolean> {
  return (await getAdminRole(req)) === "admin"
}

/** Quản trị viên (hoặc ADMIN_SECRET) đi qua; người chỉ xem chỉ đọc được các đường trong danh sách cho phép; còn lại 403. */
export function createAdminGuard(deps: { roleOf: (req: Request) => Promise<AdminRole>; secretOk: (req: Request) => boolean }) {
  return async (req: Request, res: Response, next: (err?: any) => void): Promise<void> => {
    if (deps.secretOk(req)) return next()
    const role = await deps.roleOf(req)
    if (role === "admin") return next()
    if (role === "viewer") {
      if (viewerMayRead(req.method, `${req.baseUrl}${req.path}`)) {
        redactInternalAddresses(res)
        return next()
      }
      res.status(403).json({ error: "Tài khoản này chỉ xem được trang quản trị. Phần này hoặc thao tác này dành cho quản trị viên." })
      return
    }
    res.status(403).json({
      error: "Không có quyền quản trị",
      hint: "Đăng nhập bằng tài khoản quản trị tại / rồi thử lại",
    })
  }
}

export const adminOnly = createAdminGuard({ roleOf: getAdminRole, secretOk: hasValidAdminSecret })
