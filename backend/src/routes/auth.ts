/**
 * NextAuth API route - runs on backend so Nginx/proxy can route /api/auth/* correctly.
 * Uses NextAuthApiHandler (Pages Router style): receives (req, res) like Express, no next/headers.
 */
import { Router, Request as ExpressRequest, Response as ExpressResponse } from "express"
import NextAuth from "next-auth"
import { getToken } from "next-auth/jwt"
import AzureADProvider from "next-auth/providers/azure-ad"
import GoogleProvider from "next-auth/providers/google"
import CredentialsProvider from "next-auth/providers/credentials"
import { query as dbQuery } from "../lib/db"
import { isAlwaysAdmin } from "../lib/admin-utils"
import { getSetting, getBootstrapEnv } from "../lib/settings"
import { GUEST_USER_ID } from "../lib/chat/constants"

// Giới hạn đăng nhập sai (bộ nhớ tiến trình): quá MAX lần trong cửa sổ → từ chối cho tới khi hết khoá.
const LOGIN_FAIL_MAX = 8
const LOGIN_FAIL_WINDOW_MS = 10 * 60 * 1000
const loginFailures = new Map<string, { count: number; first: number }>()
function isLoginThrottled(email: string): boolean {
  const e = loginFailures.get(email)
  if (!e) return false
  if (Date.now() - e.first > LOGIN_FAIL_WINDOW_MS) {
    loginFailures.delete(email)
    return false
  }
  return e.count >= LOGIN_FAIL_MAX
}
function recordLoginFailure(email: string): void {
  const now = Date.now()
  const e = loginFailures.get(email)
  if (!e || now - e.first > LOGIN_FAIL_WINDOW_MS) loginFailures.set(email, { count: 1, first: now })
  else e.count += 1
  if (loginFailures.size > 5000) loginFailures.clear()
}
function clearLoginFailures(email: string): void {
  loginFailures.delete(email)
}


function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) return {}
  return Object.fromEntries(
    cookieHeader.split(";").map((s) => {
      const i = s.indexOf("=")
      const key = decodeURIComponent(s.slice(0, i).trim())
      const value = decodeURIComponent(s.slice(i + 1).trim().replace(/^"|"$/g, ""))
      return [key, value]
    })
  )
}

async function ensureUserUuidByEmail(email?: string | null): Promise<string | null> {
  if (!email) return null
  try {
    const found = await dbQuery(
      `SELECT id FROM ai_portal.users WHERE email = $1 LIMIT 1`,
      [email]
    )
    if (found.rowCount && found.rows[0]?.id) return found.rows[0].id as string

    const newId = crypto.randomUUID()
    await dbQuery(
      `INSERT INTO ai_portal.users (id, email, display_name) VALUES ($1::uuid, $2, $3)
       ON CONFLICT (email) DO NOTHING`,
      [newId, email, email.split("@")[0]]
    )
    const finalCheck = await dbQuery(
      `SELECT id FROM ai_portal.users WHERE email = $1 LIMIT 1`,
      [email]
    )
    if (finalCheck.rowCount && finalCheck.rows[0]?.id) return finalCheck.rows[0].id as string
    return null
  } catch (err: any) {
    console.error("ensureUserUuidByEmail error:", err)
    return null
  }
}

function isValidGuid(value: string | undefined): boolean {
  if (!value) return false
  const guidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
  return guidRegex.test(value)
}

function getAzureProvider(): any {
  const clientId = getSetting("AZURE_AD_CLIENT_ID")
  const clientSecret = getSetting("AZURE_AD_CLIENT_SECRET")
  const tenantId = getSetting("AZURE_AD_TENANT_ID")
  if (!clientId || !clientSecret || !tenantId || !isValidGuid(clientId) || !isValidGuid(tenantId)) return null
  return AzureADProvider({ clientId, clientSecret, tenantId })
}

function getGoogleProvider(): any {
  const clientId = getSetting("GOOGLE_CLIENT_ID")
  const clientSecret = getSetting("GOOGLE_CLIENT_SECRET")
  if (!clientId?.trim() || !clientSecret?.trim()) return null
  return GoogleProvider({ clientId: clientId.trim(), clientSecret: clientSecret.trim() })
}

function getNextAuthOptions() {
  const providers: any[] = []
  const azure = getAzureProvider()
  if (azure) providers.push(azure)
  const google = getGoogleProvider()
  if (google) providers.push(google)
  const trustHostSetting = (getSetting("AUTH_TRUST_HOST", "") || "").trim().toLowerCase()
  return {
    // Default false in production proxy setups to avoid internal host leakage
    // (e.g. 0.0.0.0:3000) into NextAuth redirects.
    trustHost: trustHostSetting === "true",
    providers: [
      ...providers,
      CredentialsProvider({
        id: "guest",
        name: "Guest",
        credentials: { _guest: { label: "Guest", type: "text" } },
        async authorize() {
          const row = await dbQuery(
            `SELECT value FROM ai_portal.app_settings WHERE key = 'guest_login_enabled' LIMIT 1`
          )
          const enabled = row.rows[0]?.value?.trim().toLowerCase() !== "false"
          if (!enabled) return null
          return { id: GUEST_USER_ID, email: "guest@portal.local", name: "Khách" }
        },
      }),
      CredentialsProvider({
      name: "Credentials",
      credentials: {
        email: { label: "Email", type: "text", placeholder: "jsmith@example.com" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        if (!credentials?.email?.trim()) return null
        const email = String(credentials.email).trim().toLowerCase()
        const password = credentials.password ?? ""
        const { verifyPassword } = await import("../lib/password")
        const found = await dbQuery(
          `SELECT id, display_name, password_hash FROM ai_portal.users WHERE email = $1 LIMIT 1`,
          [email]
        )
        if (!found.rows[0]) return null
        const row = found.rows[0] as { id: string; display_name: string | null; password_hash: string | null }
        if (!row.password_hash) return null
        // BẢO MẬT: giới hạn đoán mật khẩu theo email (tài khoản mật khẩu cục bộ, vd. quản trị cài đặt ban đầu).
        if (isLoginThrottled(email)) return null
        if (!verifyPassword(password, row.password_hash)) {
          recordLoginFailure(email)
          return null
        }
        clearLoginFailures(email)
        await dbQuery(
          `UPDATE ai_portal.users SET last_login_at = now() WHERE id = $1::uuid`,
          [row.id]
        )
        return { id: row.id, name: row.display_name ?? email.split("@")[0], email }
      },
    }),
    ],
    secret: getSetting("NEXTAUTH_SECRET", "change-me-in-admin"),
    pages: { signIn: "/login" },
    callbacks: {
    async jwt({ token, user, account, profile }: {
      token: Record<string, unknown>; user?: { id?: string; email?: string | null }; account?: { provider?: string; providerAccountId?: string; access_token?: string }; profile?: { sub?: string; oid?: string; preferred_username?: string; mail?: string; email?: string };
    }) {
      if (user) {
        // SSO (Azure AD, etc.): user.id is provider OID, not DB id. Look up DB by email.
        const isSSO = account?.provider && account.provider !== "credentials" && account.provider !== "guest"
        // Azure AD may return email via preferred_username or mail when user.email is empty
        const ssoEmail = (user.email ?? (profile?.preferred_username ?? profile?.mail ?? (profile as { email?: string })?.email) ?? "").trim() || undefined
        const uid = isSSO
          ? ((await ensureUserUuidByEmail(ssoEmail ?? user.email)) ?? user.id ?? "00000000-0000-0000-0000-000000000000")
          : (user.id ?? (await ensureUserUuidByEmail(user.email)) ?? "00000000-0000-0000-0000-000000000000")
        token.id = uid
        token.email = (ssoEmail ?? user.email ?? token.email) as string
        token.provider = account?.provider ?? token.provider
        token.profile = profile ?? token.profile
        const picture = (user as { image?: string }).image ?? (profile as { picture?: string; image?: string })?.picture ?? (profile as { picture?: string; image?: string })?.image
        if (picture) token.picture = picture
        try {
          const provider = account?.provider ?? "credentials"
          const ssoSubject = (profile as { sub?: string; oid?: string })?.sub ?? (profile as { sub?: string; oid?: string })?.oid ?? account?.providerAccountId ?? ""
          if (isSSO && ssoSubject) {
            const ssoName = (profile as { name?: string; displayName?: string })?.name ?? (profile as { name?: string; displayName?: string })?.displayName ?? (user as { name?: string })?.name ?? null
            await dbQuery(
              `UPDATE ai_portal.users SET sso_provider = $1, sso_subject = $2, last_login_at = now(), updated_at = now(), full_name = COALESCE(full_name, $4) WHERE id = $3::uuid`,
              [account!.provider, ssoSubject, uid, ssoName]
            )
          } else {
            await dbQuery(
              `UPDATE ai_portal.users SET last_login_at = now() WHERE id = $1::uuid`,
              [uid]
            )
          }
          await dbQuery(
            `INSERT INTO ai_portal.login_events (user_id, provider) VALUES ($1::uuid, $2)`,
            [uid, provider]
          )
        } catch (_) {}
        // Cá nhân hoá: làm mới hồ sơ từ HRM/API sinh viên sau khi đăng nhập SSO (nền, không chặn đăng nhập).
        if (isSSO) {
          import("../lib/profile")
            .then((m) => m.syncUserProfileInBackground(uid))
            .catch(() => {})
        }
      }
      if (token.id) {
        const email = (token.email as string) ?? (user?.email as string)
        if (isAlwaysAdmin(email)) {
          token.is_admin = true
        } else {
          try {
            const r = await dbQuery<{ role?: string; is_admin?: boolean }>(
              `SELECT COALESCE(role, 'user') AS role, is_admin FROM ai_portal.users WHERE id = $1::uuid LIMIT 1`,
              [token.id]
            )
            const row = r.rows[0]
            token.is_admin = !!row && (row.role === "admin" || row.role === "developer" || !!row.is_admin)
          } catch {
            token.is_admin = false
          }
        }
      }
      if (account?.access_token) token.accessToken = account.access_token
      return token
    },
    async session({ session, token }: { session: Record<string, unknown> & { user?: { id?: string; image?: string | null } }; token: Record<string, unknown> }) {
      (session as Record<string, unknown>).accessToken = token.accessToken as string
      if (session.user) {
        (session.user as Record<string, unknown>).id = token.id as string
        ;(session.user as Record<string, unknown>).profile = token.profile
        ;(session.user as Record<string, unknown>).provider = token.provider as string
        session.user.image = (token.picture as string | null) ?? session.user.image ?? null
        // Always fetch latest is_admin from DB on each session (so role updates apply without logout)
        const email = (session.user as { email?: string }).email
        if (isAlwaysAdmin(email)) {
          ;(session.user as Record<string, unknown>).is_admin = true
        } else {
          const userId = token.id as string
          if (userId) {
            try {
              const r = await dbQuery<{ role?: string; is_admin?: boolean }>(
                `SELECT COALESCE(role, 'user') AS role, is_admin FROM ai_portal.users WHERE id = $1::uuid LIMIT 1`,
                [userId]
              )
              const row = r.rows[0]
              ;(session.user as Record<string, unknown>).is_admin = !!row && (row.role === "admin" || row.role === "developer" || !!row.is_admin)
            } catch {
              ;(session.user as Record<string, unknown>).is_admin = !!token.is_admin
            }
          } else {
            ;(session.user as Record<string, unknown>).is_admin = !!token.is_admin
          }
        }
      }
      return session
    },
    async redirect({ url, baseUrl }: { url: string; baseUrl: string }) {
      // Ưu tiên host từ request (IP/domain user đang dùng) thay vì NEXTAUTH_URL (localhost)
      const effectiveBase = getEffectiveBaseUrlForRedirect(currentAuthReq) || baseUrl
      if (url.startsWith("/")) {
        // Avoid duplicating basePath when callbackUrl already includes it
        // e.g. effectiveBase=https://host/tuyen-sinh + url=/tuyen-sinh/welcome
        try {
          const baseObj = new URL(effectiveBase)
          const basePrefix = baseObj.pathname.replace(/\/+$/, "")
          if (basePrefix && (url === basePrefix || url.startsWith(`${basePrefix}/`))) {
            return `${baseObj.origin}${url}`
          }
        } catch {
          // Fallback to default behavior
        }
        return `${effectiveBase}${url}`
      }
      try {
        const urlObj = new URL(url)
        const baseUrlObj = new URL(effectiveBase)
        if (urlObj.origin === baseUrlObj.origin) return url
        return `${effectiveBase}${urlObj.pathname}${urlObj.search}`
      } catch {
        return `${effectiveBase}/assistants/central`
      }
    },
  },
  events: {},
  debug: false,
  }
}

/** Request hiện tại — dùng trong redirect callback để redirect theo host thực (IP/domain), không theo NEXTAUTH_URL. */
let currentAuthReq: ExpressRequest | null = null

function getEffectiveBaseUrlForRedirect(req: ExpressRequest | null): string {
  if (!req) return ""
  const host = (req.get("x-forwarded-host") || req.get("host"))?.toString()?.trim()
  const proto = (req.get("x-forwarded-proto") || (req.secure ? "https" : "http"))?.toString()?.replace(":", "") || "http"
  const prefixRaw = (req.get("x-forwarded-prefix") || getSetting("BASE_PATH", ""))?.toString()?.trim() || ""
  const prefix = prefixRaw ? (prefixRaw.startsWith("/") ? prefixRaw.replace(/\/+$/, "") : "/" + prefixRaw.replace(/\/+$/, "")) : ""
  if (!host) return ""
  return `${proto}://${host}${prefix}`.replace(/\/+$/, "")
}

let cachedNextAuthHandler: ReturnType<typeof NextAuth> | null = null
function getNextAuthHandler() {
  if (!cachedNextAuthHandler) cachedNextAuthHandler = NextAuth(getNextAuthOptions() as any)
  return cachedNextAuthHandler
}

const router = Router()

/**
 * Extract path after /auth/ (supports both /api/auth/... and /auth/... when proxy strips /api).
 */
function getPathAfterAuth(originalUrl: string): string {
  const match = originalUrl.match(/^(?:\/api)?\/auth\/?(.*?)(?:\?|$)/)
  return (match?.[1] ?? "").trim()
}

/**
 * Call NextAuthApiHandler (Pages Router): req.query has nextauth from path, req.cookies from Cookie header.
 * Do not use NextAuthRouteHandler to avoid next/headers (only runs in Next.js).
 */
async function handleNextAuth(req: ExpressRequest, res: ExpressResponse): Promise<void> {
  const secret = getSetting("NEXTAUTH_SECRET", "change-me-in-admin")
  const isProduction = getBootstrapEnv("NODE_ENV", "development") === "production"
  // Only block when secret is actually empty — allow first login with .env/docker default to configure Admin
  if (isProduction && (!secret || secret.trim() === "")) {
    console.error("[auth] NEXTAUTH_SECRET not set. Set it in .env or Admin → Settings.")
    res.status(503).json({
      error: "Server configuration error",
      message:
        "NEXTAUTH_SECRET is not set. Set it in .env (example: NEXTAUTH_SECRET=your-random-secret) or in Admin → Settings after first login.",
    })
    return
  }

  const pathAfterAuth = getPathAfterAuth(req.originalUrl)
  const nextauth = pathAfterAuth ? pathAfterAuth.split("/").filter(Boolean) : []
  const cookies = parseCookies(req.headers.cookie)

  // GET /api/auth/admin-check — return is_admin from session (admin or developer)
  if (req.method === "GET" && nextauth[0] === "admin-check") {
    try {
      const token = await getToken({
        req: { cookies, headers: req.headers } as any,
        secret: getSetting("NEXTAUTH_SECRET", "change-me-in-admin"),
      })
      const userId = (token as { id?: string })?.id
      const userEmail = (token as { email?: string })?.email as string | undefined
      let is_admin = isAlwaysAdmin(userEmail)
      let roleFromDb: string | undefined
      if (!is_admin && userId) {
        const r = await dbQuery<{ role?: string; is_admin?: boolean }>(
          `SELECT COALESCE(role, 'user') AS role, is_admin FROM ai_portal.users WHERE id = $1::uuid LIMIT 1`,
          [userId]
        )
        const row = r.rows[0]
        roleFromDb = row?.role
        is_admin = !!row && (row.role === "admin" || row.role === "developer" || !!row.is_admin)
      }
      if (!is_admin && userEmail) {
        const r2 = await dbQuery<{ role?: string; is_admin?: boolean }>(
          `SELECT COALESCE(role, 'user') AS role, is_admin FROM ai_portal.users WHERE email = $1 LIMIT 1`,
          [userEmail]
        )
        const row = r2.rows[0]
        roleFromDb = row?.role
        is_admin = !!row && (row.role === "admin" || row.role === "developer" || !!row.is_admin)
      }
      res.status(200).json({ is_admin })
      return
    } catch (err: any) {
      console.error("[auth] admin-check error:", err?.message ?? err)
      res.status(200).json({ is_admin: false })
      return
    }
  }

  const query = { ...(req.query as Record<string, string | string[] | undefined>), nextauth }

  // Redirect base: prefer forwarded host/proto from reverse proxy.
  // Fallback to direct host only when forwarded headers are absent.
  const forwardedHost = req.get("x-forwarded-host")?.toString()?.trim()
  const directHost = req.get("host")?.toString()?.trim()
  const reqHostRaw = forwardedHost || directHost
  const reqProto = (req.get("x-forwarded-proto") || (req.secure ? "https" : "http"))?.toString()?.replace(":", "") || "http"
  const baseUrlFromSetting = (getSetting("NEXTAUTH_URL", "") || "").trim()
  const looksInternalHost =
    !!reqHostRaw &&
    (/^(0\.0\.0\.0|127\.0\.0\.1|localhost)(:\d+)?$/i.test(reqHostRaw) || /^backend(:\d+)?$/i.test(reqHostRaw))
  const reqHost = looksInternalHost ? "" : reqHostRaw
  let originHost: string
  let originProto: string
  if (reqHost) {
    originHost = reqHost
    originProto = reqProto
  } else if (baseUrlFromSetting) {
    try {
      const u = new URL(baseUrlFromSetting)
      originHost = u.host
      originProto = u.protocol.replace(":", "")
    } catch {
      originHost =
        process.env.NODE_ENV === "development" ? `localhost:${process.env.PORT || "3000"}` : ""
      originProto = "https"
    }
  } else {
    originHost =
      process.env.NODE_ENV === "development" ? `localhost:${process.env.PORT || "3000"}` : ""
    originProto = "https"
  }
  const headers = {
    ...(req.headers as Record<string, string | string[] | undefined>),
    "x-forwarded-host": originHost,
    "x-forwarded-proto": originProto,
  }

  currentAuthReq = req
  const reqForAuth = {
    ...req,
    query,
    cookies,
    headers,
  }

  // Ensure all 5xx responses are JSON (NextAuth sometimes returns plain "Internal Server Error" → client reports CLIENT_FETCH_ERROR / invalid JSON)
  const wrappedRes = wrapResForJsonErrors(res)

  try {
    await getNextAuthHandler()(reqForAuth, wrappedRes)
  } catch (err: any) {
    console.error("[auth] NextAuth handler error:", err?.code ?? err?.name, err?.message ?? err)
    if (!res.headersSent) {
      res.status(500).setHeader("Content-Type", "application/json").json({
        error: "Internal Server Error",
        ...(getSetting("DEBUG") === "true" && { detail: err?.message }),
      })
    }
  } finally {
    currentAuthReq = null
  }
}

function sendJsonError(res: ExpressResponse, status: number, message: string, detail?: string) {
  if (res.headersSent) return
  res.status(status).setHeader("Content-Type", "application/json").json(
    detail ? { error: message, detail } : { error: message }
  )
}

/** Wrap res so that 5xx responses with non-JSON body are rewritten as JSON (avoid NextAuth plain text → client CLIENT_FETCH_ERROR). */
function wrapResForJsonErrors(res: ExpressResponse): ExpressResponse {
  const originalEnd = res.end.bind(res)
  ;(res as any).end = function (chunk?: any, encoding?: any, cb?: any) {
    const code = (res as any).statusCode ?? 200
    if (code >= 500 && chunk != null) {
      const raw = Buffer.isBuffer(chunk) ? chunk.toString("utf8") : String(chunk ?? "")
      const body = raw.trim()
      if (body && !body.startsWith("{") && !body.startsWith("[")) {
        res.setHeader("Content-Type", "application/json")
        const json = JSON.stringify({ error: body || "Internal Server Error" })
        return originalEnd.call(res, json, "utf8", typeof encoding === "function" ? encoding : cb)
      }
    }
    return originalEnd.call(res, chunk, encoding, cb)
  }
  return res
}

router.all("*", (req: ExpressRequest, res: ExpressResponse) => {
  handleNextAuth(req, res).catch((err: any) => {
    console.error("[auth] Unhandled rejection:", err?.message ?? err)
    sendJsonError(res, 500, "Internal Server Error", getSetting("DEBUG") === "true" ? err?.message : undefined)
  })
})

export default router
