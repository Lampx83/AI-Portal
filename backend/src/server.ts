// server.ts – Config from Settings (load from DB before creating app). Only process.env: NODE_ENV, PORT, POSTGRES_*
import "./lib/env"

import fs from "fs"
import path from "path"
import http from "http"
import express, { Request, Response, NextFunction } from "express"
import cors from "cors"
import compression from "compression"
import rateLimit from "express-rate-limit"
import slowDown from "express-slow-down"
import { getSetting, getBootstrapEnv } from "./lib/settings"
import { getCorsOrigin } from "./lib/settings"
import { resetPool, closePool } from "./lib/db"
import { createAiRateLimiters, createBodyParsers } from "./lib/ai-guard"
import { rateLimitKey } from "./lib/rate-limit-key"
import { portalCookieMiddleware } from "./lib/portal-cookies"
import { sandboxGate } from "./lib/sandbox"
import { relaxConnectAttempts } from "./lib/net-patience"

relaxConnectAttempts()
const PORT = Number(getBootstrapEnv("PORT", "3001"))
const app = express()
app.disable("x-powered-by")

// When behind reverse proxy (nginx, etc.), use X-Forwarded-Proto/Host to build correct URL
app.set("trust proxy", 1)
// Đưa cookie đăng nhập của Portal này về tên chuẩn NextAuth — phải đứng trước mọi chỗ đọc cookie.
app.use(portalCookieMiddleware())

// Gzip/Brotli compression for responses (giảm băng thông khi nhiều user)
// Không nén stream cài gói (NDJSON) — tránh buffer / chunked lỗi qua Next proxy (ERR_INCOMPLETE_CHUNKED_ENCODING).
const compressionDefaultFilter = compression.filter
app.use(
  compression({
    filter: (req, res) => {
      const p = req.path || ""
      if (
        req.method === "POST" &&
        (p === "/api/admin/tools/install-package" || p === "/api/tools/install-package")
      ) {
        return false
      }
      return compressionDefaultFilter(req, res)
    },
  })
)

// Rate limit to tránh abuse khi nhiều truy cập (tùy chọn: set RATE_LIMIT_MAX=0 để tắt)
// Khi debug/dev: tăng giới hạn mặc định để tránh 429 do nhiều request song song (tools, assistants, projects, React Strict Mode)
// Production: nhiều người cùng truy cập từ một IP công cộng (NAT Wi-Fi hội trường/trường học) — 1 lần mở trang ≈ 35 request, nên 2000/phút/IP quá chặt cho buổi ra mắt.
const defaultRateLimitMax = process.env.NODE_ENV === "development" ? "100000" : "6000"
const rateLimitMax = Number(getBootstrapEnv("RATE_LIMIT_MAX", defaultRateLimitMax))
const rateLimitWindowMs = Number(getBootstrapEnv("RATE_LIMIT_WINDOW_MS", "60000")) // 1 phút
if (rateLimitMax > 0) {
  app.use(
    rateLimit({
      windowMs: rateLimitWindowMs,
      limit: rateLimitMax,
      keyGenerator: (req) => rateLimitKey(req), // theo tài khoản nếu đã đăng nhập, ngược lại theo IP
      message: { error: "Too many requests, please try again later." },
      standardHeaders: true,
      legacyHeaders: false,
      skip: (req) => req.path === "/health" || req.path === "/" || (req.path != null && req.path.startsWith("/api/apps/")),
    })
  )
}

// Chống crawl cho các app nhúng (/api/apps): global limiter ở trên cố tình bỏ qua path này
// (nó phục vụ tra cứu XetTuyen/Scorum…), nên áp riêng: giới hạn theo IP + làm chậm luỹ tiến.
// Tắt hoàn toàn bằng APP_RATE_LIMIT_MAX=0. IP lấy đúng nhờ trust proxy đã set ở trên.
const defaultAppRateLimitMax = process.env.NODE_ENV === "development" ? "100000" : "60"
const appRateLimitMax = Number(getBootstrapEnv("APP_RATE_LIMIT_MAX", defaultAppRateLimitMax))
const appRateLimitWindowMs = Number(getBootstrapEnv("APP_RATE_LIMIT_WINDOW_MS", "60000")) // 1 phút
const appSlowDownAfter = Number(
  getBootstrapEnv("APP_SLOW_DOWN_AFTER", process.env.NODE_ENV === "development" ? "100000" : "20")
)
const appAntiCrawlMiddlewares: express.RequestHandler[] = []
if (appRateLimitMax > 0) {
  // Lớp 2: làm chậm luỹ tiến — sau APP_SLOW_DOWN_AFTER request/cửa sổ, mỗi request thêm 300ms (tối đa 5s).
  // Người dùng thật gần như không thấy; crawler bắn liên tục sẽ bị bò chậm.
  appAntiCrawlMiddlewares.push(
    slowDown({
      windowMs: appRateLimitWindowMs,
      delayAfter: appSlowDownAfter,
      delayMs: (used) => (used - appSlowDownAfter) * 300,
      maxDelayMs: 5000,
    })
  )
  // Lớp 1: chặn cứng (429) khi vượt ngưỡng request/IP trong cửa sổ.
  appAntiCrawlMiddlewares.push(
    rateLimit({
      windowMs: appRateLimitWindowMs,
      limit: appRateLimitMax,
      message: { error: "Bạn tra cứu quá nhiều lần trong thời gian ngắn. Vui lòng thử lại sau ít phút." },
      standardHeaders: true,
      legacyHeaders: false,
    })
  )
}

// Header bảo mật cơ bản (gateway chưa đặt). Không đặt X-Frame-Options/CSP frame-ancestors vì Portal chủ đích cho nhúng widget.
app.use((req: Request, res: Response, next: NextFunction) => {
  res.setHeader("X-Content-Type-Options", "nosniff")
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin")
  res.setHeader("Permissions-Policy", "camera=(), geolocation=(), payment=()")
  if (req.headers["x-forwarded-proto"] === "https") res.setHeader("Strict-Transport-Security", "max-age=15552000")
  next()
})

// Không trả chi tiết lỗi nội bộ (message/stack/details) cho client khi lỗi 5xx, trừ khi bật DEBUG.
app.use((req: Request, res: Response, next: NextFunction) => {
  const origJson = res.json.bind(res)
  res.json = ((body: unknown) => {
    if (res.statusCode >= 500 && body && typeof body === "object" && !Array.isArray(body) && getSetting("DEBUG") !== "true") {
      const { message: _m, details: _d, stack: _s, ...rest } = body as Record<string, unknown>
      return origJson(rest)
    }
    return origJson(body)
  }) as typeof res.json
  next()
})

// Middleware (CORS from Settings – read on each request to apply config after DB load)
app.use(cors({
  origin: (origin, cb) => {
    const allowed = getCorsOrigin()
    if (!origin) return cb(null, true)
    if (Array.isArray(allowed)) return cb(null, allowed.includes(origin))
    return cb(null, allowed === origin)
  },
  credentials: true,
}))
// Chặn lạm dụng đường AI công khai: giới hạn tốc độ theo IP (đặt TRƯỚC bộ đọc body) + thân yêu cầu nhỏ hơn cho đường AI.
// Đường không phải AI vẫn giữ giới hạn 50MB như cũ. Xem lib/ai-guard.ts.
app.use(sandboxGate())
app.use(...createAiRateLimiters())
app.use(...createBodyParsers("50mb"))

// Startup: load config, mount /api/apps, then add 404. Avoid 404 blocking /api/apps when mount runs in callback.
let isShuttingDown = false
const server = http.createServer(app)

// Graceful shutdown: Docker/K8s gửi SIGTERM — không nhận request mới, đợi request hiện tại xong rồi thoát
function gracefulShutdown(signal: string) {
  if (isShuttingDown) return
  isShuttingDown = true
  console.log(`[server] ${signal} received, stopping...`)
  server.close(() => {
    closePool()
      .then(() => {
        console.log("[server] Closed")
        process.exit(0)
      })
      .catch(() => process.exit(1))
  })
  const forceExit = setTimeout(() => {
    console.error("[server] Forced exit after 25s")
    process.exit(1)
  }, 25_000)
  forceExit.unref()
}
process.on("SIGTERM", () => gracefulShutdown("SIGTERM"))
process.on("SIGINT", () => gracefulShutdown("SIGINT"))

// Unhandled rejection không làm crash process — log và giữ server chạy khi nhiều user
process.on("unhandledRejection", (reason, promise) => {
  console.error("[server] Unhandled Rejection at:", promise, "reason:", reason)
})

app.get("/health", async (req: Request, res: Response) => {
  if (isShuttingDown) {
    return res.status(503).json({ status: "shutting_down", timestamp: new Date().toISOString() })
  }
  try {
    // Check database connection
    const { query } = await import("./lib/db")
    await query("SELECT 1")
    res.json({ 
      status: "ok", 
      timestamp: new Date().toISOString(),
      database: "connected"
    })
  } catch (err: any) {
    console.error("❌ Health check failed:", err)
    res.status(503).json({ 
      status: "error",
      timestamp: new Date().toISOString(),
      database: "disconnected",
      error: getSetting("DEBUG") === "true" ? err.message : undefined
    })
  }
})

// Helper: check if request has valid admin code (cookie or header). Code configured in Admin → Settings.
function hasValidAdminSecret(req: Request): boolean {
  const secret = getSetting("ADMIN_SECRET")
  if (!secret) return true
  const cookieMatch = req.headers.cookie?.match(/admin_secret=([^;]+)/)
  const fromCookie = cookieMatch ? decodeURIComponent(cookieMatch[1].trim()) : null
  const fromHeader = req.headers["x-admin-secret"] as string | undefined
  return fromCookie === secret || fromHeader === secret
}

// Admin login page (form to enter code)
const adminLoginHtml = `
<!DOCTYPE html>
<html lang="vi">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Đăng nhập quản trị</title>
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #e9ecef; min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 20px; }
  .box { background: white; padding: 32px; border-radius: 12px; box-shadow: 0 2px 12px rgba(0,0,0,0.08); max-width: 360px; width: 100%; }
  h1 { font-size: 20px; color: #212529; margin-bottom: 20px; }
  input { width: 100%; padding: 12px 16px; border: 1px solid #dee2e6; border-radius: 6px; font-size: 14px; margin-bottom: 16px; }
  button { width: 100%; padding: 12px; background: #495057; color: white; border: none; border-radius: 6px; font-size: 14px; cursor: pointer; }
  button:hover { background: #343a40; }
  .error { color: #dc3545; font-size: 13px; margin-top: 8px; }
</style>
</head>
<body>
  <div class="box">
    <h1>Mã truy cập quản trị</h1>
    <form method="POST" action="/api/admin/auth">
      <input type="password" name="secret" placeholder="Nhập mã truy cập" required autofocus>
      <button type="submit">Đăng nhập</button>
    </form>
    <p id="err" class="error"></p>
  </div>
  <script>
    const params = new URLSearchParams(location.search);
    if (params.get('error') === 'invalid') document.getElementById('err').textContent = 'Mã không đúng.';
  </script>
</body>
</html>`

// GET /login - Redirect to frontend login page (base URL từ request để vào bằng IP/domain nào thì redirect về đó)
app.get("/login", (req: Request, res: Response) => {
  const { getFrontendBaseUrl } = require("./routes/admin/shared")
  const base = getFrontendBaseUrl(req)
  const callbackUrl = typeof req.query.callbackUrl === "string" ? req.query.callbackUrl : undefined
  const next = typeof req.query.next === "string" ? req.query.next : undefined
  const params = new URLSearchParams()
  if (callbackUrl) params.set("callbackUrl", callbackUrl)
  if (next) params.set("next", next)
  const qs = params.toString()
  return res.redirect(302, `${base}/login${qs ? `?${qs}` : ""}`)
})

// Root route - Backend is API only. No redirect to frontend; always return API info or login form if needed.
app.get("/", async (req: Request, res: Response) => {
  const apiInfo = {
    message: "Backend API Server",
    version: "1.0.0",
    endpoints: {
      health: "/health",
      chat: "/api/chat",
      orchestrator: "/api/orchestrator",
      agents: "/api/agents",
      assistants: "/api/assistants",
      storage: "/api/storage",
    },
    note: "Trang quản trị tại frontend: NEXTAUTH_URL/admin",
  }

  // If ADMIN_SECRET is set and no code yet: show code entry form
  if (getSetting("ADMIN_SECRET") && !hasValidAdminSecret(req)) {
    return res.type("html").send(adminLoginHtml)
  }

  // No redirect; always return API info for direct backend access
  return res.json(apiInfo)
})

// Routes
import chatRouter from "./routes/chat"
import orchestratorRouter from "./routes/orchestrator"
import agentsRouter from "./routes/agents"
import uploadRouter from "./routes/upload"
import centralAgentRouter from "./routes/central-agent"
import scoreAdvisorAgentRouter from "./routes/score-advisor-agent"
import hosoAgentRouter from "./routes/hoso-agent"
import usersRouter from "./routes/users"
import adminRouter from "./routes/admin"
import assistantsRouter from "./routes/assistants"
import toolsRouter from "./routes/tools"
import storageRouter from "./routes/storage"
import categoriesRouter from "./routes/categories"
import authRouter from "./routes/auth"
import projectsRouter from "./routes/projects"
import feedbackRouter from "./routes/feedback"
import feedbackHubRouter from "./routes/feedback-hub"
import surveyRouter from "./routes/survey"
import trackRouter from "./routes/track"
import siteStringsRouter from "./routes/site-strings"
import setupRouter from "./routes/setup"
import appsProxyRouter from "./routes/apps-proxy"
import quantisRouter from "./routes/quantis"
import aiCompleteRouter from "./routes/ai-complete"
import toolAssistantsRouter from "./routes/tool-assistants"
import shortUrlRouter from "./routes/short-url"
import centralFollowupsRouter from "./routes/central-followups"
import desktopRouter from "./routes/desktop"
import researchProfileRouter from "./routes/research-profile"
import eventsRouter from "./routes/events"
import interestsRouter from "./routes/interests"
import savedPapersRouter from "./routes/saved-papers"
import privacyRouter from "./routes/privacy"
import literatureRouter from "./routes/literature"
import projectContextRouter from "./routes/project-context"
import deadlinesRouter from "./routes/deadlines"
import { mountAllBundledApps, mountedAppsDispatcher, createEmbedStaticRouter } from "./lib/mounted-apps"

// Load agents from src/agents (each dir has manifest.json + index.ts)
const agentsDir = path.join(__dirname, "agents")
const mountedAgentPaths = new Set<string>()
if (fs.existsSync(agentsDir)) {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const req = require
  for (const name of fs.readdirSync(agentsDir)) {
    const dir = path.join(agentsDir, name)
    if (!fs.statSync(dir).isDirectory()) continue
    const manifestPath = path.join(dir, "manifest.json")
    if (!fs.existsSync(manifestPath)) continue
    let manifest: { mountPath?: string }
    try {
      manifest = JSON.parse(fs.readFileSync(manifestPath, "utf-8"))
    } catch {
      continue
    }
    const mountPath = manifest.mountPath
    if (!mountPath || typeof mountPath !== "string") continue
    const entryPath = path.join(dir, "index.js")
    const entryPathTs = path.join(dir, "index.ts")
    const resolved = fs.existsSync(entryPath) ? entryPath : fs.existsSync(entryPathTs) ? entryPathTs : null
    if (!resolved) continue
    try {
      const mod = req(resolved)
      const router = mod?.default
      if (router) {
        app.use(mountPath, router)
        mountedAgentPaths.add(mountPath)
        console.log("[agents] mounted", name, "at", mountPath)
      }
    } catch (e: any) {
      console.warn("[agents] failed to load", name, e?.message || e)
    }
  }
}

// eslint-disable-next-line @typescript-eslint/no-require-imports
require("./lib/app-ref").setApp(app, mountedAgentPaths)

app.use("/api/auth", authRouter)
app.use("/api/chat", chatRouter)
app.use("/api/orchestrator", orchestratorRouter)
app.use("/api/agents", agentsRouter)
app.use("/api/upload", uploadRouter)
app.use("/api/central_agent", centralAgentRouter)
app.use("/api/score_advisor_agent", scoreAdvisorAgentRouter)
app.use("/api/hoso_agent", hosoAgentRouter)
app.use("/api/users", usersRouter)
app.use("/api/admin", adminRouter)
app.use("/api/assistants", assistantsRouter)
app.use("/api/tools", toolsRouter)
app.use("/api/storage", storageRouter)
app.use("/api/categories", categoriesRouter)
app.use("/api/projects", projectsRouter)
app.use("/api/feedback", feedbackRouter)
app.use("/api/feedback-hub", feedbackHubRouter)
app.use("/api/survey", surveyRouter)
app.use("/api/track", trackRouter)
app.use("/api/site-strings", siteStringsRouter)
app.use("/api/setup", setupRouter)
app.use("/api/quantis", quantisRouter)
app.use("/api/ai", aiCompleteRouter)
app.use("/api/tool-assistants", toolAssistantsRouter)
app.use("/api/short", shortUrlRouter)
// Ứng dụng máy tính NEU Research (token riêng của app + LLM cho trợ lý thư mục) — xem routes/desktop.ts
app.use("/api/desktop", desktopRouter)
// Cá nhân hoá: hồ sơ nghiên cứu, sự kiện hành vi, sở thích, bài báo đã lưu, quyền riêng tư.
app.use("/api/research-profile", researchProfileRouter)
app.use("/api/events", eventsRouter)
app.use("/api/interests", interestsRouter)
app.use("/api/saved-papers", savedPapersRouter)
app.use("/api/privacy", privacyRouter)
app.use("/api/literature", literatureRouter)
app.use("/api/project-context", projectContextRouter)
app.use("/api/deadlines", deadlinesRouter)
// Đặt dưới tiền tố /api/chat để đi qua sẵn rewrite của frontend (chatRouter không có POST /followups nên chuyển tiếp xuống đây).
app.use("/api/chat/followups", centralFollowupsRouter)
app.use("/embed", createEmbedStaticRouter())

// Error handling middleware
app.use((err: Error, req: Request, res: Response, next: NextFunction) => {
  // Lỗi client (thân quá lớn 413, JSON hỏng 400…) do body-parser ném: trả đúng mã 4xx thay vì 500.
  const clientStatus = Number((err as any)?.status ?? (err as any)?.statusCode)
  if (clientStatus >= 400 && clientStatus < 500) {
    return res.status(clientStatus).json({ error: clientStatus === 413 ? "Payload Too Large" : "Bad Request" })
  }
  console.error("Error:", err)
  res.status(500).json({
    error: "Internal Server Error",
    message: getSetting("DEBUG") === "true" ? err.message : undefined
  })
})

// Startup: load config, mount /api/apps, then add 404. Backend luôn gọi listen kể cả khi migrate/mount lỗi.
async function startServer() {
  try {
    const { runMigrations } = await import("./lib/migrate")
    const migrateResult = await runMigrations().catch((e) => ({ ok: false as const, message: e?.message }))
    if (!migrateResult.ok) {
      console.warn("[migrate] run failed:", migrateResult.message)
    }

    const { loadRuntimeConfigFromDb } = await import("./lib/runtime-config")
    await loadRuntimeConfigFromDb().catch((e) => console.warn("[runtime-config] load failed:", e?.message))
    await mountAllBundledApps(app).catch((e) => console.warn("[mounted-apps] mount failed:", e?.message))
  } catch (e: any) {
    console.warn("[server] Startup step failed (continuing to listen):", e?.message)
  }
  app.use("/api/apps", ...appAntiCrawlMiddlewares, mountedAppsDispatcher(), appsProxyRouter)
  app.use((req: Request, res: Response) => {
    res.status(404).json({ error: "Not Found" })
  })
  server.listen(PORT, () => {
    console.log(`[server] Backend listening on port ${PORT}`)
    // Giám sát nền: kiểm tra sức khoẻ dịch vụ + kiểm thử Central hằng đêm (tắt bằng MONITORING_DISABLED=true).
    import("./lib/monitoring/scheduler")
      .then((m) => m.startMonitoringScheduler())
      .catch((e) => console.warn("[monitoring] scheduler not started:", e?.message ?? e))
    // Thông báo hạn giai đoạn vòng đời (mỗi giờ; tắt bằng app_settings.lifecycle_due_notifications_enabled=false).
    import("./lib/lifecycle-due-notifier")
      .then((m) => m.startLifecycleDueNotifier())
      .catch((e) => console.warn("[lifecycle-due] không khởi động được:", e?.message ?? e))
    // Đồng bộ hồ sơ từ HRM/API sinh viên (hằng ngày; tắt bằng app_settings.profile_sync_enabled=false).
    import("./lib/profile")
      .then((m) => m.startProfileSyncJob())
      .catch((e) => console.warn("[profile-sync] không khởi động được:", e?.message ?? e))
    // Suy luận sở thích từ hành vi (hằng ngày; tắt bằng app_settings.interest_job_enabled=false).
    import("./lib/interests/store")
      .then((m) => m.startInterestJob())
      .catch((e) => console.warn("[interests] tác vụ nền không khởi động được:", e?.message ?? e))
    // Nhắc hạn theo lịch khoa/viện/trường (mỗi giờ; tắt bằng app_settings.deadline_calendar_notifications_enabled=false).
    import("./lib/deadline-calendar-notifier")
      .then((m) => m.startDeadlineCalendarNotifier())
      .catch((e) => console.warn("[deadline-calendar] không khởi động được:", e?.message ?? e))
  })
}
startServer()

export default app
