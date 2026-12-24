/**
 * Manage mounted bundled apps (no separate process).
 * Mount routes at /api/apps/:alias and serve static at /embed/:alias.
 * Supports both CJS (require) and ESM (dynamic import) embed builds.
 */
import fs from "fs"
import path from "path"
import { pathToFileURL } from "url"
import net from "net"
import crypto from "crypto"
import { AsyncLocalStorage } from "async_hooks"
import express, { Request, Response } from "express"
import { query, getDatabaseName } from "./db"
import { getBootstrapEnv, getSetting } from "./settings"
import { getToken } from "next-auth/jwt"
import { parseCookies } from "./parse-cookies"
import { getToolConfigJsonByAlias, getToolRowByAlias } from "./tools"
import { enforceSandboxForApp, getRequestSandbox, renderSandboxBootstrap, SANDBOX_HEADER_NAME, type SandboxIdentity } from "./sandbox"
import { injectMobileFieldStyle } from "./embed-mobile"

import { getDataDir } from "./paths"
import { notePaperStoreApp } from "./literature/local-store"

const APPS_DIR = path.join(getDataDir(), "apps")

/**
 * Mỗi app embed dùng schema PostgreSQL riêng. Cùng một process Node, `process.env.DB_SCHEMA` bị app load trước ghi đè
 * (vd. SurveyLab set surveylab) → app sau (Writium) query nhầm schema nếu không reset trước mỗi request / trước require(embed).
 */
const EMBED_DB_SCHEMA_BY_ALIAS: Record<string, string> = {
  surveylab: "surveylab",
  writium: "writium",
  quantis: "quantis",
  bibliomap: "bibliomap",
  annota: "annota",
}

function applyEmbedDbSchemaForAlias(alias: string): void {
  const schema = EMBED_DB_SCHEMA_BY_ALIAS[alias.trim().toLowerCase()]
  if (schema) process.env.DB_SCHEMA = schema
}

/**
 * FIX RACE: trước đây mỗi request app nhúng GHI ĐÈ biến toàn cục process.env.DB_SCHEMA. Khi 2 app
 * (vd surveylab & quantis) có request đồng thời, app A set schema rồi `await`, app B set schema xen
 * vào → A query NHẦM schema của B (rò rỉ dữ liệu chéo). Sửa: mỗi request chạy trong AsyncLocalStorage
 * mang schema riêng; process.env.DB_SCHEMA đọc theo async-context (process.env không cho getter nên
 * bọc Proxy). App nhúng đọc process.env.DB_SCHEMA như cũ, không cần đổi code app.
 */
const dbSchemaStore = new AsyncLocalStorage<{ schema: string }>()
let dbSchemaEnvWrapped = false
function wrapProcessEnvForDbSchema(): void {
  if (dbSchemaEnvWrapped) return
  try {
    const realEnv = process.env
    const proxy = new Proxy(realEnv, {
      get(t, k) {
        if (k === "DB_SCHEMA") return dbSchemaStore.getStore()?.schema ?? (t as NodeJS.ProcessEnv).DB_SCHEMA
        return (t as any)[k]
      },
      set(t, k, v) {
        ;(t as any)[k] = v
        return true
      },
      deleteProperty(t, k) {
        delete (t as any)[k]
        return true
      },
      has(t, k) {
        return k in (t as object)
      },
      ownKeys(t) {
        return Reflect.ownKeys(t as object)
      },
      getOwnPropertyDescriptor(t, k) {
        return Reflect.getOwnPropertyDescriptor(t as object, k)
      },
    })
    process.env = proxy as NodeJS.ProcessEnv
    dbSchemaEnvWrapped = true
  } catch (e: any) {
    console.warn("[mounted-apps] wrapProcessEnvForDbSchema failed:", e?.message)
  }
}
wrapProcessEnvForDbSchema()

/** Chạy fn trong async-context mang schema của app nhúng (nếu app dùng schema Postgres riêng). */
function runWithEmbedSchema<T>(alias: string, fn: () => T): T {
  const schema = EMBED_DB_SCHEMA_BY_ALIAS[alias.trim().toLowerCase()]
  return schema ? dbSchemaStore.run({ schema }, fn) : fn()
}

/** Node keeps resolved modules in require.cache; after reinstall the path is the same but files are new — bust so embed.js reloads without process restart. */
function bustRequireCacheUnderDir(absDir: string): void {
  try {
    const root = path.resolve(absDir)
    if (!fs.existsSync(root)) return
    for (const key of Object.keys(require.cache)) {
      const rel = path.relative(root, key)
      if (rel && !rel.startsWith("..")) delete require.cache[key]
    }
  } catch (e: any) {
    console.warn("[mounted-apps] bustRequireCacheUnderDir:", e?.message)
  }
}

const routerCache = new Map<string, express.Router>()
const mountCache = new Set<string>()
const deletedBundledApps = new Set<string>()
let listenPatchDepth = 0
let originalNetServerListen: ((...args: any[]) => net.Server) | null = null
let activeListenBlockAlias: string | null = null

/**
 * Embedded apps must export an Express router only; they are not allowed to open ports.
 * Block `server.listen()` while loading embed modules so broken app packages cannot crash Portal.
 */
async function withEmbeddedListenBlocked<T>(alias: string, fn: () => Promise<T>): Promise<T> {
  if (listenPatchDepth === 0) {
    originalNetServerListen = net.Server.prototype.listen as unknown as (...args: any[]) => net.Server
    ;(net.Server.prototype.listen as unknown as (...args: any[]) => net.Server) = function blockedListen(this: net.Server, ..._args: any[]): net.Server {
      const appAlias = activeListenBlockAlias ?? "unknown"
      throw new Error(
        `[mounted-apps] Embedded app "${appAlias}" attempted to call server.listen(). ` +
          `Embedded mode only supports exporting a router (createEmbedRouter/default).`
      )
    }
  }
  listenPatchDepth += 1
  activeListenBlockAlias = alias
  try {
    return await fn()
  } finally {
    listenPatchDepth -= 1
    if (listenPatchDepth <= 0 && originalNetServerListen) {
      ;(net.Server.prototype.listen as unknown as (...args: any[]) => net.Server) = originalNetServerListen
      originalNetServerListen = null
      listenPatchDepth = 0
      activeListenBlockAlias = null
    }
  }
}

/** Get Portal user from JWT session */
async function getPortalUser(req: Request): Promise<{ id: string; email?: string; name?: string; isAdmin: boolean } | null> {
  const secret = getSetting("NEXTAUTH_SECRET")
  if (!secret) return null
  const cookies = parseCookies(req.headers.cookie)
  const token = await getToken({
    req: { cookies, headers: req.headers } as any,
    secret,
  })
  const id = (token as { id?: string })?.id
  if (!id) return null
  const email = (token as { email?: string })?.email as string | undefined
  let name: string | undefined = (token as { name?: string })?.name as string | undefined
  if (!name && id) {
    try {
      const { query: q } = await import("./db")
      const r = await q<{ display_name?: string; full_name?: string }>(
        "SELECT COALESCE(full_name, display_name) AS display_name, full_name FROM ai_portal.users WHERE id = $1::uuid LIMIT 1",
        [id]
      )
      name = r.rows[0]?.full_name ?? r.rows[0]?.display_name ?? undefined
    } catch {
      name = email?.split("@")[0]
    }
  }
  // Dùng lại đúng luật admin của adminOnly (routes/admin/middleware.ts) — không tự định nghĩa lại ở đây,
  // để mọi app nhúng nhận biết "isAdmin" nhất quán với trang Admin.
  let isAdmin = false
  try {
    const { isAuthenticatedAdmin } = await import("../routes/admin/middleware")
    isAdmin = await isAuthenticatedAdmin(req)
  } catch {
    isAdmin = false
  }
  return { id, email, name: name ?? email?.split("@")[0], isAdmin }
}

function buildPortalDatabaseUrl(): string {
  const host = getBootstrapEnv("POSTGRES_HOST", "localhost")
  const port = getBootstrapEnv("POSTGRES_PORT", "5432")
  const user = getBootstrapEnv("POSTGRES_USER", "postgres")
  const password = getBootstrapEnv("POSTGRES_PASSWORD", "postgres") || ""
  const db = getDatabaseName()
  const ssl = getBootstrapEnv("POSTGRES_SSL", "").toLowerCase() === "true"
  const enc = encodeURIComponent
  return `postgresql://${enc(user)}:${enc(password)}@${host}:${port}/${enc(db)}${ssl ? "?sslmode=require" : ""}`
}

/** Load router from extracted app (dist/embed.js). Supports CJS (require) and ESM (dynamic import). */
async function loadAppRouter(alias: string): Promise<express.Router | null> {
  const cached = routerCache.get(alias)
  if (cached) return cached
  const appDir = path.join(APPS_DIR, alias)
  const embedPath = path.join(appDir, "dist", "embed.js")
  if (!fs.existsSync(embedPath)) return null
  const dbUrl = buildPortalDatabaseUrl()
  process.env.PORTAL_DATABASE_URL = dbUrl
  process.env.AUTH_MODE = "portal"
  process.env.RUN_MODE = "embedded"
  applyEmbedDbSchemaForAlias(alias)
  // Surveylab: truyền OLLAMA_BASE_URL từ Portal (env hoặc Cài đặt) để kiểm tra Ollama trong dialog cấu hình.
  if (alias === "surveylab") {
    const ollamaBase =
      (typeof process.env.OLLAMA_BASE_URL === "string" && process.env.OLLAMA_BASE_URL.trim()) ||
      getBootstrapEnv("OLLAMA_BASE_URL", "") ||
      getSetting("OLLAMA_BASE_URL", "")
    if (ollamaBase) process.env.OLLAMA_BASE_URL = ollamaBase.trim()
  }
  try {
    return await withEmbeddedListenBlocked(alias, async () => {
      let mod: { createEmbedRouter?: () => express.Router; default?: () => express.Router }
      try {
        mod = require(embedPath)
      } catch {
        mod = await import(pathToFileURL(embedPath).href) as typeof mod
      }
      const createRouter = mod?.createEmbedRouter ?? mod?.default
      if (typeof createRouter !== "function") return null
      const router = createRouter()
      routerCache.set(alias, router)
      return router
    })
  } catch (e: any) {
    console.error("[mounted-apps] Failed to load", alias, "—", e?.message ?? e, embedPath)
    if (e?.stack) console.error(e.stack)
    return null
  }
}
const GUEST_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function getGuestFromRequest(req: Request): { id: string; email: string; name: string } | null {
  const guestId = (req.headers["x-guest-id"] as string)?.trim()
  if (guestId && GUEST_UUID_RE.test(guestId)) {
    return { id: guestId, email: "guest@local", name: "Guest" }
  }
  return null
}

/** Generate guest UUID once per request (when iframe does not send cookie/X-Guest-Id). */
function randomGuestId(): string {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    const v = c === "x" ? r : (r & 0x3) | 0x8
    return v.toString(16)
  })
}

/** Địa chỉ IP mạng nội bộ (RFC1918) kèm cổng tuỳ chọn — không được lộ cho người dùng không phải quản trị viên. */
const PRIVATE_IP_RE = /\b(?:10\.\d{1,3}|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}(?::\d{2,5})?\b/g

/** Bọc res.json: che IP nội bộ trong phản hồi JSON của app nhúng (health / upstream-health / lỗi proxy…). */
function redactInternalAddresses(res: Response): void {
  const origJson = res.json.bind(res)
  res.json = ((body?: unknown) => {
    try {
      const text = JSON.stringify(body)
      if (typeof text === "string" && PRIVATE_IP_RE.test(text)) {
        PRIVATE_IP_RE.lastIndex = 0
        return origJson(JSON.parse(text.replace(PRIVATE_IP_RE, "[internal]")))
      }
      PRIVATE_IP_RE.lastIndex = 0
    } catch {
      PRIVATE_IP_RE.lastIndex = 0
    }
    return origJson(body)
  }) as Response["json"]
}

/** Middleware: add X-User-* and handle GET /api/auth/me. Ưu tiên X-User-Id đã được proxy Next.js gửi xuống (session đã giải mã). */
function createMountedMiddleware(alias: string) {
  return async (req: Request, res: Response, next: express.NextFunction) => {
    if (deletedBundledApps.has(alias)) {
      return res.status(404).json({ error: "Application has been uninstalled" })
    }
    let user: { id: string; email?: string; name?: string; isAdmin?: boolean } | null = null
    // Môi trường thực hành: sandboxGate đã xoá mọi thông tin xác thực thật; danh tính lấy từ đó, không bao giờ admin.
    const sandbox = getRequestSandbox(req)
    if (sandbox) {
      user = { id: sandbox.id, email: sandbox.email, name: sandbox.name, isAdmin: false }
      if (!(await enforceSandboxForApp(alias, req, res, sandbox))) return
    }
    const forwardedId = (req.headers["x-user-id"] as string)?.trim()
    // BẢO MẬT: header x-user-id chỉ được tin khi có chữ ký HMAC do proxy Next.js ký (client có thể gọi thẳng backend
    // và giả x-user-id). Không có/sai chữ ký → bỏ qua, danh tính lấy từ cookie phiên (getPortalUser) bên dưới.
    const sig = (req.headers["x-proxy-user-sig"] as string | undefined) ?? ""
    const sigSecret = getSetting("NEXTAUTH_SECRET")
    let forwardedTrusted = false
    if (forwardedId && sig && sigSecret) {
      const expect = crypto
        .createHmac("sha256", sigSecret)
        .update(`${forwardedId}|${(req.headers["x-user-email"] as string) ?? ""}|${(req.headers["x-user-name"] as string) ?? ""}`)
        .digest("hex")
      const a = Buffer.from(expect)
      const b = Buffer.from(sig)
      forwardedTrusted = a.length === b.length && crypto.timingSafeEqual(a, b)
    }
    if (!user && forwardedTrusted && forwardedId && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(forwardedId)) {
      user = {
        id: forwardedId,
        email: (req.headers["x-user-email"] as string) ?? "",
        name: (req.headers["x-user-name"] as string) ?? "",
      }
      // Admin status comes from the forwarded session cookie, never from the forwarded id: without this
      // every write proxied through Next.js was sent to the app with x-user-is-admin "0".
      try {
        const { isAuthenticatedAdmin } = await import("../routes/admin/middleware")
        user.isAdmin = await isAuthenticatedAdmin(req)
      } catch {
        user.isAdmin = false
      }
    }
    if (!user) {
      user = await getPortalUser(req)
    }
    if (!user) {
      const guest = getGuestFromRequest(req)
      if (guest) user = guest
    }
    if (!user) {
      user = { id: randomGuestId(), email: "guest@local", name: "Guest" }
    }
    if (user) {
      ;(req as express.Request & { portalUser?: { id: string; email?: string; name?: string } }).portalUser = user
      req.headers["x-user-id"] = user.id
      req.headers["x-user-email"] = user.email ?? ""
      req.headers["x-user-name"] = sandbox ? SANDBOX_HEADER_NAME : user.name ?? ""
      // Ghi đè VÔ ĐIỀU KIỆN (bất kể client gửi gì) ngay trước khi giao cho router app nhúng — app nhúng
      // (chạy require() trong CÙNG process) tin trực tiếp header này khi cần chặn ghi (POST/PUT/DELETE)
      // thay vì phải tự giải mã JWT lại. window.__PORTAL_USER__.isAdmin ở frontend chỉ để hiện/ẩn nút,
      // KHÔNG phải chỗ chặn thật — chặn thật phải ở backend app nhúng, dựa vào header này.
      req.headers["x-user-is-admin"] = user.isAdmin ? "1" : "0"
      if (!user.isAdmin) redactInternalAddresses(res)
    }
    const relPath = req.path || "/"
    if (relPath === "/api/auth/me" && req.method === "GET") {
      if (!user) return res.status(401).json({ error: "Not logged in" })
      return res.json({
        user: { id: user.id, email: user.email ?? "", name: user.name ?? "" },
      })
    }
    next()
  }
}

/**
 * Mount app at /api/apps/:alias (only cache router + alias; requests handled by mountedAppsDispatcher).
 * Called from server on install or startup. Avoid app.use() so routes registered after /api/apps
 * do not cause requests to be proxied instead of hitting the mounted app.
 * Không throw — lỗi chỉ log và return false để server luôn khởi động được.
 */
export async function mountBundledApp(_app: express.Application, alias: string): Promise<boolean> {
  try {
    if (mountCache.has(alias)) return true
    const router = await loadAppRouter(alias)
    if (!router) return false
    mountCache.add(alias)
    notePaperStoreApp(alias, true, getBootstrapEnv("PORT", "3001"))
    console.log("[mounted-apps] Mounted", alias, "at /api/apps/" + alias)
    return true
  } catch (e: any) {
    console.warn("[mounted-apps] Failed to mount", alias, "—", e?.message)
    return false
  }
}

const API_APPS_PREFIX = "/api/apps"

/** Sau khi gán `req.url`, parseurl cache có thể lệch — xóa để `req.path` / downstream parse đúng (POST /v1/review embed). */
function clearReqUrlParseCache(req: Request): void {
  const r = req as Request & { _parsedUrl?: unknown; _parsedOriginalUrl?: unknown }
  delete r._parsedUrl
  delete r._parsedOriginalUrl
}

/**
 * Middleware dispatcher: for each request /api/apps/:alias/*, if alias is mounted run that app, else next() to proxy.
 * Must be registered before appsProxyRouter so newly installed (runtime) apps receive requests.
 * req.path is the full path (e.g. /api/apps/surveylab/api/data), so we strip the mount prefix to get alias.
 */
export function mountedAppsDispatcher(): express.RequestHandler {
  return async (req: Request, res: Response, next: express.NextFunction) => {
    try {
      const rawPath = (req.path || req.url || "").split("?")[0] || ""
      const rest = rawPath.startsWith(API_APPS_PREFIX)
        ? rawPath.slice(API_APPS_PREFIX.length).replace(/^\/+/, "")
        : rawPath.replace(/^\/+/, "")
      const pathSegments = rest.split("/").filter(Boolean)
      const alias = pathSegments[0]?.trim().toLowerCase()
      if (!alias || !mountCache.has(alias)) return next()
      if (deletedBundledApps.has(alias)) return next()
      await runWithEmbedSchema(alias, async () => {
        const router = await loadAppRouter(alias)
        if (!router) {
          next()
          return
        }
        const restPath = "/" + pathSegments.slice(1).join("/") || "/"
        const originalUrl = req.url
        req.url = restPath
        clearReqUrlParseCache(req)
        const mw = createMountedMiddleware(alias)
        mw(req, res, (err: unknown) => {
          if (err) {
            req.url = originalUrl
            return next(err as Error)
          }
          router(req, res, (err2: unknown) => {
            req.url = originalUrl
            if (err2) return next(err2 as Error)
            if (!res.headersSent) next()
          })
        })
      })
    } catch (e: any) {
      console.warn("[mounted-apps] Dispatcher error:", e?.message)
      if (!res.headersSent) res.status(503).json({ error: "App temporarily unavailable" })
      else next(e as Error)
    }
  }
}

/**
 * Try to handle a request for a bundled app by loading its router and running it.
 * Used when the request reaches apps-proxy (dispatcher did not have the app in mountCache).
 * Returns true if the app handled the request (response was sent), false if the app could not be loaded.
 */
export async function tryHandleBundledAppRequest(
  req: Request,
  res: Response,
  alias: string,
  restPath: string
): Promise<boolean> {
  if (deletedBundledApps.has(alias)) return false
  return runWithEmbedSchema(alias, async () => {
    const router = await loadAppRouter(alias)
    if (!router) return false
    const pathWithLeadingSlash = restPath.startsWith("/") ? restPath : `/${restPath}`
    const originalUrl = req.url
    req.url = pathWithLeadingSlash
    clearReqUrlParseCache(req)
    const mw = createMountedMiddleware(alias)
    return new Promise<boolean>((resolve) => {
      mw(req, res, (err: unknown) => {
        if (err) {
          req.url = originalUrl
          if (!res.headersSent) res.status(500).json({ error: "App request failed", message: (err as Error)?.message })
          return resolve(true)
        }
        router(req, res, (err2: unknown) => {
          req.url = originalUrl
          if (err2) {
            if (!res.headersSent) res.status(500).json({ error: "App request failed", message: (err2 as Error)?.message })
            return resolve(true)
          }
          if (!res.headersSent) res.status(404).json({ error: "Not Found" })
          resolve(true)
        })
      })
    })
  })
}

/**
 * Clear cache for a bundled app so it can be reloaded (e.g. after re-install / overwrite).
 * Does not add to deletedBundledApps — use unmountBundledApp when admin deletes the app.
 */
export function clearBundledAppCache(alias: string): void {
  bustRequireCacheUnderDir(path.join(APPS_DIR, alias))
  routerCache.delete(alias)
  mountCache.delete(alias)
  console.log("[mounted-apps] Cache cleared for", alias)
}

/**
 * Unmount bundled app (mark deleted, stop serving API immediately).
 * Called when admin removes the app.
 */
export function unmountBundledApp(alias: string): void {
  deletedBundledApps.add(alias)
  routerCache.delete(alias)
  mountCache.delete(alias)
  notePaperStoreApp(alias, false, "")
  console.log("[mounted-apps] Unmounted", alias)
}

/**
 * Mount all apps with bundledPath on startup.
 * Mỗi app mount trong try/catch riêng — một app lỗi không chặn các app khác và không chặn server khởi động.
 */
export async function mountAllBundledApps(app: express.Application): Promise<void> {
  try {
    const result = await query<{ alias: string }>(
      `SELECT alias FROM ai_portal.tools
       WHERE is_active = true AND config_json->>'bundledPath' IS NOT NULL`
    )
    for (const row of result.rows) {
      try {
        await mountBundledApp(app, row.alias)
      } catch (e: any) {
        console.warn("[mounted-apps] Skipped mounting", row.alias, "—", e?.message)
      }
    }
  } catch (e: any) {
    console.warn("[mounted-apps] mountAllBundledApps failed:", e?.message)
  }
}

/**
 * Clear in-memory caches and remount all bundled apps from current DB.
 * Use after restore so tools/assistants appear without server restart.
 */
export async function remountAllBundledApps(app: express.Application): Promise<void> {
  bustRequireCacheUnderDir(APPS_DIR)
  routerCache.clear()
  mountCache.clear()
  deletedBundledApps.clear()
  embedAccessRowCache.clear()
  embedBasePathCache.clear()
  embedTextContentCache.clear()
  await mountAllBundledApps(app)
}

/**
 * Router to serve static files at /embed/:alias.
 * Injects window.__WRITE_API_BASE__ / __DATA_API_BASE__ into index.html.
 * Nếu tool có apiProxyTarget (frontend-only): inject URL đầy đủ để iframe gọi trực tiếp API host, không qua proxy.
 */
/**
 * Cache cho serve static app nhúng khi tải cao (mùa tuyển sinh: hàng nghìn lượt/phút).
 * Trước đây MỖI file JS/CSS/ảnh đều: query Postgres (checkEmbedAccess) + đọc embed-config.json
 * + đọc file từ đĩa + regex-rewrite → nguồn tải chính của backend. Cache theo TTL/mtime.
 */
const EMBED_LOOKUP_TTL_MS = 30_000
const embedAccessRowCache = new Map<string, { userId: string | null; missing: boolean; expires: number }>()
const embedBasePathCache = new Map<string, { value: string; expires: number }>()
/** Nội dung file text đã rewrite, key = filePath, invalid theo mtime (reinstall app → mtime mới → tự làm mới). */
const embedTextContentCache = new Map<string, { mtimeMs: number; content: string }>()

/** File build có hash trong tên (Vite assets/, Next _next/static) → cache 1 năm immutable; còn lại 10 phút. */
function isImmutableAsset(filePath: string): boolean {
  return /[/\\](assets|_next)[/\\]/.test(filePath) || /\.[0-9a-f]{8,}\./i.test(path.basename(filePath))
}

export function createEmbedStaticRouter(): express.Router {
  const router = express.Router()
  /** Rewrite root-relative /assets/ in HTML/JS/CSS so they load under /embed/:alias when page is at /embed/:alias.
   * Built apps (e.g. Vite with base "/") emit /assets/... which would 404 when served at /embed/:alias. */
  function rewriteRootRelativeAssets(content: string, alias: string, prefix: string): string {
    const assetsPath = prefix ? `${prefix}/embed/${alias}/assets/` : `/embed/${alias}/assets/`
    return content.replace(/(\s*(src|href)=["'])\/assets\//g, `$1${assetsPath}`)
  }

  /** Rewrite /embed/:alias and /embed/:alias/ in content so assets load under Portal basePath.
   * Chỉ thêm prefix khi path chưa có prefix (tránh /basePath/embed/... bị thành /basePath/basePath/embed/...). */
  function rewriteEmbedPaths(content: string, alias: string, prefix: string): string {
    if (!prefix) return content
    const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    const withSlash = new RegExp(`/embed/${escaped}/`, "g")
    const noTrailing = new RegExp(`/embed/${escaped}(?![/?])`, "g")
    const prefixWithEmbed = prefix + "/embed/" + alias
    return content
      .replace(withSlash, (match, offset, full) => {
        const before = full.slice(0, offset)
        if (before.endsWith(prefix)) return match
        return prefix + match
      })
      .replace(noTrailing, (match, offset, full) => {
        const before = full.slice(0, offset)
        if (before.endsWith(prefix)) return match
        return prefixWithEmbed
      })
  }

  function serveIndexHtml(
    alias: string,
    html: string,
    apiBase: string,
    baseHref: string,
    theme?: string,
    portalBasePath?: string,
    locale?: string,
    portalUser?: { id: string; email?: string; name?: string; isAdmin?: boolean } | null,
    sandbox?: SandboxIdentity | null
  ): string {
    const baseTag = `<base href="${baseHref}">`
    const portalBaseScript = portalBasePath ? `<script>window.__PORTAL_BASE_PATH__="${String(portalBasePath).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}";</script>` : ""
    const scriptTag = `<script>window.__WRITE_API_BASE__='${apiBase}';window.__DATA_API_BASE__='${apiBase}';</script>${portalBaseScript}`
    const themeVal: "dark" | "light" | null = theme === "dark" || theme === "light" ? theme : null
    const themeScript =
      themeVal === null
        ? ""
        : `<script>window.__PORTAL_THEME__='${themeVal}';document.documentElement.classList.remove('light','dark');document.documentElement.classList.add('${themeVal}');</script>`
    const localeVal = typeof locale === "string" && locale.trim() ? locale.trim() : ""
    const localeScript = localeVal ? `<script>window.__AI_PORTAL_LOCALE__="${String(localeVal).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}";</script>` : ""
    // Tên tài khoản Khách đặt cứng tiếng Việt ở tầng auth; app nhúng chỉ hiển thị lại chuỗi này
    // nên phải dịch theo locale tại đây, nếu không giao diện tiếng Anh vẫn hiện "Khách".
    const rawUserName = portalUser?.name ?? portalUser?.email ?? ""
    const displayUserName =
      localeVal === "en" && (rawUserName === "Khách" || rawUserName === "Tài khoản khách")
        ? "Guest"
        : rawUserName
    const userJson = portalUser ? JSON.stringify({
      id: portalUser.id,
      email: portalUser.email ?? "",
      name: displayUserName,
      isAdmin: !!portalUser.isAdmin
    }).replace(/</g, "\\u003c").replace(/>/g, "\\u003e") : ""
    const portalUserScript = userJson ? `<script>window.__PORTAL_USER__=${userJson};</script>` : ""
    // Script thực hành phải đứng đầu tiên: nó bọc fetch/XHR/localStorage trước khi bất kỳ script nào của app chạy.
    const sandboxScript = sandbox ? renderSandboxBootstrap(sandbox) : ""
    const inject = `<head>${sandboxScript}${baseTag}${scriptTag}${themeScript}${localeScript}${portalUserScript}`
    const out = html.includes("<head>") ? html.replace("<head>", inject) : inject + html
    return injectMobileFieldStyle(out)
  }

  const getEmbedBasePathGlobal = (): string => (getBootstrapEnv("BASE_PATH") || getSetting("PORTAL_PUBLIC_BASE_PATH") || "").replace(/\/+$/, "")

  /** Base path for this app: from embed-config.json (set at install) or global Portal basePath. Cache TTL — gọi trên mỗi request static. */
  function getEmbedBasePathForAlias(alias: string): string {
    const cached = embedBasePathCache.get(alias)
    if (cached && Date.now() < cached.expires) return cached.value
    let value: string | null = null
    const configPath = path.join(APPS_DIR, alias, "public", "embed-config.json")
    try {
      if (fs.existsSync(configPath)) {
        const raw = fs.readFileSync(configPath, "utf-8")
        const config = JSON.parse(raw) as { basePath?: string }
        if (config.basePath && typeof config.basePath === "string") value = config.basePath.replace(/\/+$/, "")
      }
    } catch {
      /* ignore */
    }
    if (value === null) value = getEmbedBasePathGlobal()
    embedBasePathCache.set(alias, { value, expires: Date.now() + EMBED_LOOKUP_TTL_MS })
    return value
  }

  /** apiProxyTarget từ DB, nếu không có thì đọc từ public/embed-config.json (ghi lúc cài gói). */
  async function getApiProxyTargetForEmbed(alias: string): Promise<string | undefined> {
    const dbConfig = await getToolConfigJsonByAlias(alias)
    const fromDb = dbConfig && (dbConfig as { apiProxyTarget?: string }).apiProxyTarget
    if (typeof fromDb === "string" && fromDb.trim()) return fromDb.trim().replace(/\/+$/, "")
    const configPath = path.join(APPS_DIR, alias, "public", "embed-config.json")
    try {
      if (fs.existsSync(configPath)) {
        const raw = fs.readFileSync(configPath, "utf-8")
        const config = JSON.parse(raw) as { apiProxyTarget?: string }
        const fromFile = config?.apiProxyTarget
        if (typeof fromFile === "string" && fromFile.trim()) return fromFile.trim().replace(/\/+$/, "")
      }
    } catch {
      /* ignore */
    }
    return undefined
  }


  /**
   * Nút chat nổi cho chế độ nhúng: trong AI Portal, trang /tools/<alias> tự vẽ FloatingChatWidget bên ngoài iframe.
   * Khi mở thẳng /embed/<alias> (không có Portal bao quanh) thì không có nút đó → chèn một iframe trong suốt trỏ tới
   * /widget-embed/<trợ lý> (cùng nguồn gốc, dùng chung phiên đăng nhập). Cùng cấu hình công cụ
   * (config_json.floatingAssistantEnabled + floatingAssistantAlias) như trang Portal. Tắt bằng ?widget=0.
   * Không chèn khi trang đang nằm trong iframe (đã có nút của Portal hoặc của trang chủ nhúng).
   */
  async function injectFloatingWidget(html: string, alias: string, prefix: string, req: Request): Promise<string> {
    // Trợ lý nổi chạy bằng phiên thật (đường /api/chat riêng), không gắn nó vào trang thực hành mở trực tiếp.
    if (String(req.query.widget ?? "") === "0" || getRequestSandbox(req)) return html
    const cfg = (await getToolConfigJsonByAlias(alias)) as { floatingAssistantEnabled?: boolean; floatingAssistantAlias?: string } | null
    const assistant = typeof cfg?.floatingAssistantAlias === "string" ? cfg.floatingAssistantAlias.trim() : ""
    if (!cfg || cfg.floatingAssistantEnabled !== true || !/^[a-z0-9_-]{1,64}$/i.test(assistant)) return html
    const theme = typeof req.query.theme === "string" ? req.query.theme.trim().toLowerCase() : ""
    const locale = typeof req.query.locale === "string" ? req.query.locale.trim() : ""
    const q = new URLSearchParams()
    if (theme === "dark" || theme === "light") q.set("theme", theme)
    if (locale) q.set("locale", locale)
    const src = `${prefix || ""}/widget-embed/${encodeURIComponent(assistant)}${q.toString() ? "?" + q.toString() : ""}`
    const script = `<script>(function(){try{if(window.self!==window.top)return;var o=false,f=document.createElement('iframe');f.src=${JSON.stringify(src)};f.title='AI';f.setAttribute('allowtransparency','true');` +
      `var z='position:fixed;right:0;bottom:0;border:0;background:transparent;color-scheme:normal;z-index:2147483000;';` +
      `function size(d){o=!!(d&&d.open);f.style.cssText=z+(d&&d.open?(d.expanded?'width:100%;height:100%;':'width:min(100%,470px);height:min(100%,730px);'):'width:84px;height:108px;');}size(null);` +
      `window.addEventListener('message',function(e){if(e.source!==f.contentWindow)return;var d=e.data;if(d&&d.type==='portal-floating-widget')size(d);});` +
      `document.addEventListener('pointerdown',function(){if(o&&f.contentWindow)f.contentWindow.postMessage({type:'portal-floating-widget-close'},'*');},true);` +
      `(document.body||document.documentElement).appendChild(f);}catch(e){}})();</script>`
    return html.includes("</body>") ? html.replace(/<\/body>(?![\s\S]*<\/body>)/, script + "</body>") : html + script
  }

  /**
   * Trang embed mở riêng (không nằm trong khung Portal) mà chưa đăng nhập: không có chỗ nào để đăng nhập.
   * Chèn một nút nhỏ «Đăng nhập» ở góc phải trên, dẫn tới trang đăng nhập của Portal rồi quay lại đúng trang này.
   * Chỉ hiện khi trang là cửa sổ gốc (không nằm trong iframe), người dùng là khách, không phải môi trường thực hành,
   * và không phải trang trả lời công khai (?respond=). Tắt bằng ?login=0.
   */
  function injectLoginBar(html: string, prefix: string, req: Request, portalUser: { id: string; email?: string } | null, sandbox: unknown): string {
    if (sandbox || String(req.query.login ?? "") === "0" || typeof req.query.respond === "string") return html
    if (portalUser && portalUser.email && portalUser.email !== "guest@local") return html
    const locale = typeof req.query.locale === "string" ? req.query.locale.trim().toLowerCase() : ""
    const label = locale.startsWith("en") ? "Sign in" : "Đăng nhập"
    const loginPath = `${prefix || ""}/login`
    const script = `<script>(function(){try{if(window.self!==window.top)return;` +
      `var a=document.createElement('a');a.textContent=${JSON.stringify(label)};` +
      `a.href=${JSON.stringify(loginPath)}+'?callbackUrl='+encodeURIComponent(location.pathname+location.search);` +
      `a.setAttribute('data-portal-login','1');` +
      `a.style.cssText='position:fixed;top:14px;right:64px;z-index:2147482000;padding:7px 16px;border-radius:8px;background:#1d4ed8;color:#fff;font:600 14px/1.2 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;text-decoration:none;box-shadow:0 1px 4px rgba(0,0,0,.25);';` +
      `(document.body||document.documentElement).appendChild(a);}catch(e){}})();</script>`
    return html.includes("</body>") ? html.replace(/<\/body>(?![\s\S]*<\/body>)/, script + "</body>") : html + script
  }

  /** Nếu tool thuộc user (user_id not null), chỉ user đó mới được truy cập embed.
   * Cache row theo TTL: trước đây MỖI file tĩnh (JS/CSS/ảnh) của app nhúng tốn 1 query Postgres. */
  async function checkEmbedAccess(alias: string, req: Request, res: Response): Promise<boolean> {
    let ownerUserId: string | null
    const cached = embedAccessRowCache.get(alias)
    if (cached && Date.now() < cached.expires) {
      ownerUserId = cached.userId
    } else {
      const row = await getToolRowByAlias(alias)
      ownerUserId = row?.user_id ?? null
      embedAccessRowCache.set(alias, { userId: ownerUserId, missing: !row, expires: Date.now() + EMBED_LOOKUP_TTL_MS })
    }
    if (!ownerUserId) return true
    const user = await getPortalUser(req)
    if (!user || user.id !== ownerUserId) {
      res.status(403).json({ error: "Bạn không có quyền truy cập ứng dụng này" })
      return false
    }
    return true
  }

  router.get("/:alias", async (req: Request, res: Response, next: express.NextFunction) => {
    const alias = String(req.params.alias ?? "").trim().toLowerCase()
    if (!alias) return res.status(400).json({ error: "Missing alias" })
    const indexPath = path.join(APPS_DIR, alias, "public", "index.html")
    if (!fs.existsSync(indexPath)) return next()
    if (!(await checkEmbedAccess(alias, req, res))) return
    const sandbox = getRequestSandbox(req)
    const portalUser = sandbox
      ? { id: sandbox.id, email: sandbox.email, name: sandbox.name, isAdmin: false }
      : await getPortalUser(req)
    let html = fs.readFileSync(indexPath, "utf-8")
    const prefix = getEmbedBasePathForAlias(alias)
    let apiBase: string
    const proxyTarget = await getApiProxyTargetForEmbed(alias)
    if (proxyTarget) {
      apiBase = proxyTarget + "/api"
    } else {
      apiBase = prefix ? `${prefix}/api/apps/${alias}` : `/api/apps/${alias}`
    }
    const baseHref = prefix ? `${prefix}/embed/${alias}/` : `/embed/${alias}/`
    const theme = typeof req.query.theme === "string" ? req.query.theme.trim().toLowerCase() : undefined
    const locale = typeof req.query.locale === "string" ? req.query.locale.trim() : undefined
    html = serveIndexHtml(alias, html, apiBase, baseHref, theme === "dark" || theme === "light" ? theme : undefined, prefix || undefined, locale, portalUser, sandbox)
    html = rewriteRootRelativeAssets(html, alias, prefix)
    html = rewriteEmbedPaths(html, alias, prefix)
    html = await injectFloatingWidget(html, alias, prefix, req)
    html = injectLoginBar(html, prefix, req, portalUser, sandbox)
    // Referer của mọi yêu cầu phát đi từ trang thực hành phải giữ ?sandbox=1: đó là dấu hiệu dự phòng khi thiếu header.
    if (sandbox) res.setHeader("Referrer-Policy", "same-origin")
    res.setHeader("Cache-Control", sandbox ? "no-store" : "no-cache")
    res.type("html").send(html)
  })
  router.get("/:alias/", async (req: Request, res: Response, next: express.NextFunction) => {
    const alias = String(req.params.alias ?? "").trim().toLowerCase()
    if (!alias) return res.status(400).json({ error: "Missing alias" })
    const indexPath = path.join(APPS_DIR, alias, "public", "index.html")
    if (!fs.existsSync(indexPath)) return next()
    if (!(await checkEmbedAccess(alias, req, res))) return
    const sandbox = getRequestSandbox(req)
    const portalUser = sandbox
      ? { id: sandbox.id, email: sandbox.email, name: sandbox.name, isAdmin: false }
      : await getPortalUser(req)
    let html = fs.readFileSync(indexPath, "utf-8")
    const prefix = getEmbedBasePathForAlias(alias)
    let apiBase: string
    const proxyTarget = await getApiProxyTargetForEmbed(alias)
    if (proxyTarget) {
      apiBase = proxyTarget + "/api"
    } else {
      apiBase = prefix ? `${prefix}/api/apps/${alias}` : `/api/apps/${alias}`
    }
    const baseHref = prefix ? `${prefix}/embed/${alias}/` : `/embed/${alias}/`
    const theme = typeof req.query.theme === "string" ? req.query.theme.trim().toLowerCase() : undefined
    const locale = typeof req.query.locale === "string" ? req.query.locale.trim() : undefined
    html = serveIndexHtml(alias, html, apiBase, baseHref, theme === "dark" || theme === "light" ? theme : undefined, prefix || undefined, locale, portalUser, sandbox)
    html = rewriteRootRelativeAssets(html, alias, prefix)
    html = rewriteEmbedPaths(html, alias, prefix)
    html = await injectFloatingWidget(html, alias, prefix, req)
    html = injectLoginBar(html, prefix, req, portalUser, sandbox)
    // Referer của mọi yêu cầu phát đi từ trang thực hành phải giữ ?sandbox=1: đó là dấu hiệu dự phòng khi thiếu header.
    if (sandbox) res.setHeader("Referrer-Policy", "same-origin")
    res.setHeader("Cache-Control", sandbox ? "no-store" : "no-cache")
    res.type("html").send(html)
  })
  const REWRITE_EXT = /\.(js|mjs|cjs|css|html|htm|json|map|txt|xml|svg)$/i
  function sendEmbedFile(req: Request, res: Response, filePath: string, alias: string): void {
    const prefix = getEmbedBasePathForAlias(alias)
    const ext = path.extname(filePath).toLowerCase()
    const isText = REWRITE_EXT.test(path.basename(filePath))
    // Cache-Control: trước đây không có → mỗi lượt xem trang tải lại toàn bộ bundle qua
    // Next proxy → Express (nguồn quá tải chính mùa tuyển sinh). File có hash → immutable.
    const immutable = isImmutableAsset(filePath)
    if (prefix && isText) {
      try {
        const mtimeMs = fs.statSync(filePath).mtimeMs
        const cachedContent = embedTextContentCache.get(filePath)
        let content: string
        if (cachedContent && cachedContent.mtimeMs === mtimeMs) {
          content = cachedContent.content
        } else {
          content = rewriteEmbedPaths(fs.readFileSync(filePath, "utf-8"), alias, prefix)
          embedTextContentCache.set(filePath, { mtimeMs, content })
          // Chặn cache phình vô hạn (nhiều app × nhiều file): xoá bớt entry cũ nhất khi quá lớn
          if (embedTextContentCache.size > 2000) {
            const firstKey = embedTextContentCache.keys().next().value
            if (firstKey) embedTextContentCache.delete(firstKey)
          }
        }
        const ct =
          ext === ".js" || ext === ".mjs" || ext === ".cjs" ? "application/javascript"
          : ext === ".css" ? "text/css"
          : ext === ".json" ? "application/json"
          : ext === ".map" ? "application/json"
          : "text/plain"
        res.setHeader("Cache-Control", immutable ? "public, max-age=31536000, immutable" : "public, max-age=600")
        res.type(ct).send(content)
        return
      } catch {
        /* fallback to sendFile */
      }
    }
    res.sendFile(path.resolve(filePath), immutable ? { maxAge: "365d", immutable: true } : { maxAge: "10m" })
  }

  /** Chống path traversal: đường dẫn sau khi resolve phải nằm TRONG thư mục public của app. */
  function safePublicPath(alias: string, rest: string): string | null {
    if (!alias || /[\\/]|\.\./.test(alias)) return null
    const pubDir = path.resolve(APPS_DIR, alias, "public")
    const full = path.resolve(pubDir, rest)
    return full === pubDir || full.startsWith(pubDir + path.sep) ? full : null
  }

  // Multiple segments (e.g. _next/static/...) — must register before /:alias/:file
  router.get(/^\/([^/]+)\/(.+)$/, async (req: Request, res: Response, next: express.NextFunction) => {
    const alias = String((req.params as any)[0] ?? "").trim().toLowerCase()
    let rest = String((req.params as any)[1] ?? "").trim()
    if (!alias || !rest) return next()
    if (!(await checkEmbedAccess(alias, req, res))) return
    let filePath = safePublicPath(alias, rest)
    if (!filePath) return next()
    // Some builds may request "next/static/..." instead of "_next/static/..." — try _next
    if (!fs.existsSync(filePath) && rest.startsWith("next/")) {
      rest = "_next/" + rest.slice(5)
      filePath = safePublicPath(alias, rest)
      if (!filePath) return next()
    }
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) return next()
    sendEmbedFile(req, res, filePath, alias)
  })
  // Single segment (e.g. favicon.ico)
  router.get("/:alias/:file", async (req: Request, res: Response, next: express.NextFunction) => {
    const alias = String(req.params.alias ?? "").trim().toLowerCase()
    const file = String(req.params.file ?? "").trim()
    if (!alias || !file) return next()
    if (!(await checkEmbedAccess(alias, req, res))) return
    const filePath = safePublicPath(alias, file)
    if (!filePath) return next()
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) return next()
    sendEmbedFile(req, res, filePath, alias)
  })
  return router
}

