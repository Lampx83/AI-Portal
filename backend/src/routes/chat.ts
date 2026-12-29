// routes/chat.ts — config from Admin → Settings
import { Router, Request, Response } from "express"
import { getAssistantConfigs, resolveAssistantBaseUrl } from "../lib/assistants"
import { query, withTransaction } from "../lib/db"
import { fetchAndParseDocument, fetchProjectFileByKey } from "../lib/document-fetcher"
import { getSetting } from "../lib/settings"
import { LEAK_REFUSAL, guardAgentAnswer } from "../lib/llm-guard"
import { refusesAsExtraction } from "../lib/orchestrator/research-answering"
import { publicAppBaseFromNextAuthUrl } from "../lib/public-app-url"
import {
  UUID_RE,
  GUEST_USER_ID,
  GUEST_LOGIN_MESSAGE,
  SYSTEM_USER_ID,
  getCurrentUserId,
  getOrCreateUserByEmail,
  createSessionIfMissing,
  getRecentTurns,
  appendMessage,
  insertAttachments,
  checkUserDailyLimit,
  checkAgentDailyLimit,
  checkEmbedDailyLimit,
  checkGuestDailyLimit,
} from "../lib/chat"
import type { HistTurn } from "../lib/chat"
import { authorizeSessionAccess, resolveListingUser, getCaller, canAccessOwner } from "../lib/chat/access"
import {
  buildReplyRefs,
  errorReplyText,
  isTimeoutError,
  resolveAgentTimeoutMs,
  shortErrorMessage,
  timeoutMessage,
  type ReplyError,
} from "../lib/chat/reply-meta"
import { describeProjectStage } from "../lib/project-lifecycle"
import { agentHistoryWindow } from "../lib/history-clip"
import { getProjectAccess, projectPeopleIds } from "../lib/project-access"

/** URL tải file đính kèm Ở CẤP DỰ ÁN (cần session cookie; nội dung được đọc trực tiếp qua S3 ở chat.ts). */
const PROJECT_FILE_URL_RE = /\/api\/users\/projects\/files\//i

const router = Router()

/** Tên hiển thị của người tạo phiên (bảng chat_sessions đặt bí danh cs). */
const AUTHOR_NAME_SQL = `(SELECT COALESCE(NULLIF(au.full_name, ''), NULLIF(au.display_name, ''), split_part(au.email::text, '@', 1)) FROM ai_portal.users au WHERE au.id = cs.user_id)`

// Bảo vệ mọi route có :sessionId — chỉ chủ phiên, quản trị viên hoặc phiên thuộc bucket công khai (Khách/nhúng ẩn danh) được truy cập.
// Riêng GET: thành viên cùng dự án được xem phiên của nhau.
router.param("sessionId", async (req, res, next, raw) => {
  const id = String(raw).trim().replace(/\/+$/g, "")
  const isSend = req.method === "POST" && /\/send\/?$/.test(req.path)
  const isListMessages = req.method === "GET" && /\/messages\/?$/.test(req.path)
  if (await authorizeSessionAccess(req, res, id, { allowMissing: isSend || isListMessages, allowProjectRead: req.method === "GET" })) next()
})
// Route chỉ có :messageId — tra phiên chứa tin nhắn rồi kiểm tra quyền.
router.param("messageId", async (req, res, next, raw) => {
  const mid = String(raw).trim()
  if (!UUID_RE.test(mid)) return next()
  try {
    const r = await query<{ session_id: string }>(`SELECT session_id FROM ai_portal.messages WHERE id = $1::uuid LIMIT 1`, [mid])
    if (!r.rows[0]) return next() // route tự trả 404
    if (await authorizeSessionAccess(req, res, r.rows[0].session_id, { allowProjectRead: req.method === "GET" })) next()
  } catch {
    res.status(500).json({ error: "Internal Server Error" })
  }
})

// GET /api/chat/sessions
router.get("/sessions", async (req: Request, res: Response) => {
  try {
    const projectId = req.query.project_id as string | undefined
    // scope=project: mọi cuộc trò chuyện của chủ và thành viên trong một dự án (người gọi phải thuộc dự án).
    let shared: { viewerId: string; peopleIds: string[] } | null = null
    let userId: string | undefined
    if (req.query.scope === "project") {
      if (!projectId || !UUID_RE.test(projectId)) return res.status(400).json({ error: "project_id is required" })
      const viewer = await getCaller(req)
      if (!viewer.id || viewer.id === GUEST_USER_ID || viewer.id === SYSTEM_USER_ID) return res.status(401).json({ error: "Authentication required" })
      const access = await getProjectAccess(projectId, viewer.id, viewer.email)
      if (!access) return res.status(403).json({ error: "Forbidden" })
      shared = { viewerId: viewer.id, peopleIds: await projectPeopleIds(access.row) }
    } else {
      const listing = await resolveListingUser(req, req.query.user_id as string | undefined)
      if (!listing.allowed) return res.status(listing.status ?? 403).json({ error: listing.status === 401 ? "Authentication required" : "Forbidden" })
      userId = listing.userId
    }
    const assistantAlias = req.query.assistant_alias as string | undefined
    const q = req.query.q as string | undefined
    const limit = Math.min(Number(req.query.limit ?? 20), 100)
    const offset = Math.max(Number(req.query.offset ?? 0), 0)

    const where: string[] = []
    const params: any[] = []

    if (userId) {
      if (UUID_RE.test(userId)) {
        params.push(userId)
        where.push(`cs.user_id = $${params.length}::uuid`)
      } else {
        params.push(userId.toLowerCase())
        where.push(`cs.user_id IN (SELECT id FROM ai_portal.users WHERE email = $${params.length})`)
      }
    }

    if (projectId !== undefined && projectId !== "") {
      if (UUID_RE.test(projectId)) {
        params.push(projectId)
        where.push(`cs.project_id = $${params.length}::uuid`)
      } else {
        where.push(`cs.project_id IS NULL`)
      }
    } else if (projectId === "") {
      where.push(`cs.project_id IS NULL`)
    }

    if (assistantAlias != null && assistantAlias !== "") {
      params.push(assistantAlias)
      where.push(`cs.assistant_alias = $${params.length}`)
    }

    where.push(`cs.deleted_at IS NULL`)

    if (shared) {
      params.push(shared.peopleIds)
      where.push(`cs.user_id = ANY($${params.length}::uuid[])`)
      // Phiên của người khác mà chưa có tin nhắn thì không có gì để xem.
      where.push(`EXISTS (SELECT 1 FROM ai_portal.messages m0 WHERE m0.session_id = cs.id)`)
    }

    if (q) {
      const like = `%${String(q).replace(/[\\%_]/g, (c) => "\\" + c)}%`
      params.push(like)
      where.push(
        `(cs.title ILIKE $${params.length} OR EXISTS (SELECT 1 FROM ai_portal.messages m WHERE m.session_id = cs.id AND m.content ILIKE $${params.length}))`
      )
    }

    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : ""

    const paramCount = params.length
    const sql = `
      WITH msg_counts AS (
        SELECT session_id, COUNT(*) AS message_count
        FROM ai_portal.messages
        GROUP BY session_id
      )
      SELECT
        cs.id,
        cs.user_id,
        cs.project_id,
        cs.created_at,
        cs.updated_at,
        cs.title,
        cs.assistant_alias,
        COALESCE(mc.message_count, 0) AS message_count${shared ? `, ${AUTHOR_NAME_SQL} AS author_name` : ""}
      FROM ai_portal.chat_sessions cs
      LEFT JOIN msg_counts mc ON mc.session_id = cs.id
      ${whereSql}
      ORDER BY cs.updated_at DESC NULLS LAST, cs.created_at DESC
      LIMIT $${paramCount + 1} OFFSET $${paramCount + 2}
    `

    const countSql = `
      SELECT COUNT(*)::int AS total
      FROM ai_portal.chat_sessions cs
      ${whereSql}
    `

    const finalParams = [...params, limit, offset]


    const [rowsRes, countRes] = await Promise.all([
      query(sql, finalParams),
      query<{ total: number }>(countSql, params),
    ])

    const viewerId = shared?.viewerId
    res.json({
      data: viewerId ? rowsRes.rows.map((r: any) => ({ ...r, is_mine: r.user_id === viewerId })) : rowsRes.rows,
      page: { limit, offset, total: countRes.rows[0]?.total ?? 0 },
    })
  } catch (err: any) {
    console.error("❌ GET /api/chat/sessions error:", err)
    console.error("   Error message:", err.message)
    console.error("   Error stack:", err.stack)
    res.status(500).json({ 
      error: "Internal Server Error",
      message: getSetting("DEBUG") === "true" ? err.message : undefined
    })
  }
})

// GET /api/chat/sessions/:sessionId
router.get("/sessions/:sessionId", async (req: Request, res: Response) => {
  try {
    const sessionId = String(req.params.sessionId).trim().replace(/\/+$/g, "")
    if (!UUID_RE.test(sessionId)) {
      return res.status(400).json({ error: "Invalid sessionId" })
    }
    const r = await query(
      `SELECT id, user_id, project_id, created_at, updated_at, title, assistant_alias
       FROM ai_portal.chat_sessions WHERE id = $1::uuid LIMIT 1`,
      [sessionId]
    )
    const row = r.rows[0] as { user_id: string } | undefined
    if (!row) {
      return res.status(404).json({ error: "Session not found" })
    }
    // Đang xem phiên của người khác: báo giao diện chuyển sang chỉ đọc. Áp dụng cả cho quản trị viên,
    // để không vô ý gửi tin vào cuộc trò chuyện của thành viên trong dự án mình tham gia.
    if (row.user_id !== (await getCaller(req)).id && row.user_id !== GUEST_USER_ID && row.user_id !== SYSTEM_USER_ID) {
      const a = await query<{ author_name: string | null }>(`SELECT ${AUTHOR_NAME_SQL} AS author_name FROM ai_portal.chat_sessions cs WHERE cs.id = $1::uuid`, [sessionId])
      return res.json({ data: { ...row, read_only: true, author_name: a.rows[0]?.author_name ?? null } })
    }
    res.json({ data: row })
  } catch (err: any) {
    console.error("❌ GET /api/chat/sessions/:sessionId error:", err)
    res.status(500).json({ error: "Internal Server Error" })
  }
})

// POST /api/chat/sessions
router.post("/sessions", async (req: Request, res: Response) => {
  try {
    const { title = null, assistant_alias = null, source: bodySource = null, project_id = null } = req.body ?? {}

    // BẢO MẬT: chủ phiên lấy từ phiên đăng nhập (JWT), KHÔNG tin body.user_id (tránh tạo/ghi phiên dưới danh nghĩa người khác).
    const sessionCaller = await getCaller(req)
    const finalUserId: string = sessionCaller.id ?? SYSTEM_USER_ID
    const finalAssistantAlias = assistant_alias || "central"
    const finalSource = bodySource === "embed" ? "embed" : "web"
    const finalProjectId = project_id && UUID_RE.test(project_id) ? project_id : null

    const sql = `
      INSERT INTO ai_portal.chat_sessions (user_id, title, assistant_alias, source, project_id, created_at, updated_at)
      VALUES ($1::uuid, $2, $3, $4, $5::uuid, NOW(), NOW())
      RETURNING id, user_id, project_id, created_at, updated_at, title
    `
    const r = await query(sql, [finalUserId, title, finalAssistantAlias, finalSource, finalProjectId])
    res.status(201).json({ data: r.rows[0] })
  } catch (e: any) {
    console.error("❌ POST /api/chat/sessions error:", e)
    console.error("   Error message:", e.message)
    console.error("   Error stack:", e.stack)
    res.status(500).json({ 
      error: "Internal Server Error",
      message: getSetting("DEBUG") === "true" ? e.message : undefined
    })
  }
})

// GET /api/chat/daily-usage — daily message limit for user (public). Query: user_id (UUID or email).
router.get("/daily-usage", async (req: Request, res: Response) => {
  try {
    const userId = req.query.user_id as string | undefined
    if (!userId || typeof userId !== "string" || !userId.trim()) {
      return res.status(400).json({ error: "user_id là bắt buộc" })
    }
    // BẢO MẬT: chỉ trả hạn mức của chính người gọi (hoặc admin); không tra hạn mức người khác theo email/UUID.
    const usageCaller = await getCaller(req)
    const asked = userId.trim().toLowerCase()
    const isOwnQuery =
      !!usageCaller.id && (asked === usageCaller.id.toLowerCase() || (!!usageCaller.email && asked === usageCaller.email.toLowerCase()))
    if (!usageCaller.isAdmin && !isOwnQuery && asked !== GUEST_USER_ID && asked !== SYSTEM_USER_ID) {
      return res.status(403).json({ error: "Forbidden" })
    }
    const resolvedUserId = await getOrCreateUserByEmail(userId.trim())
    const row = await query<{ daily_message_limit: number; extra: number | null; used: string }>(
      `SELECT
         COALESCE(u.daily_message_limit, 10) AS daily_message_limit,
         (SELECT o.extra_messages FROM ai_portal.user_daily_limit_overrides o
          WHERE o.user_id = u.id AND o.override_date = current_date LIMIT 1) AS extra,
         COALESCE((SELECT ud.count::text FROM ai_portal.user_daily_message_sends ud
          WHERE ud.user_id = u.id AND ud.send_date = current_date LIMIT 1), '0') AS used
       FROM ai_portal.users u WHERE u.id = $1::uuid LIMIT 1`,
      [resolvedUserId]
    )
    if (!row.rows[0]) {
      return res.status(404).json({ error: "User không tồn tại" })
    }
    const { daily_message_limit: baseLimit, extra, used } = row.rows[0]
    const extraNum = typeof extra === "number" ? extra : (extra != null ? parseInt(String(extra), 10) : 0)
    const limit = Math.max(0, (baseLimit ?? 10) + (Number.isInteger(extraNum) ? extraNum : 0))
    const usedNum = parseInt(used ?? "0", 10)
    res.json({
      limit,
      used: usedNum,
      remaining: Math.max(0, limit - usedNum),
    })
  } catch (err: any) {
    console.error("GET /api/chat/daily-usage error:", err)
    res.status(500).json({ error: "Internal Server Error" })
  }
})

// GET /api/chat/sessions/:sessionId/messages
router.get("/sessions/:sessionId/messages", async (req: Request, res: Response) => {
  try {
    const sessionId = String(req.params.sessionId).trim().replace(/\/+$/g, "")

    if (!UUID_RE.test(sessionId)) {
      console.warn("⚠️  Invalid sessionId format:", sessionId)
      return res.status(400).json({ error: "Invalid sessionId" })
    }

    let limit = Number(req.query.limit ?? 100)
    let offset = Number(req.query.offset ?? 0)
    if (!Number.isFinite(limit) || limit <= 0) limit = 100
    if (limit > 200) limit = 200
    if (!Number.isFinite(offset) || offset < 0) offset = 0

    const currentUserId = await getCurrentUserId(req)

    const sql = `
      SELECT
        m.id,
        m.assistant_alias,
        m.role,
        m.content_type,
        m.content,
        m.model_id,
        m.prompt_tokens,
        m.completion_tokens,
        m.response_time_ms,
        m.status,
        m.refs,
        m.created_at,
        COALESCE(
          json_agg(
            json_build_object(
              'file_name', ma.file_name,
              'file_url', ma.file_url
            )
          ) FILTER (WHERE ma.id IS NOT NULL),
          '[]'::json
        ) AS attachments,
        (SELECT mf.feedback FROM ai_portal.message_feedback mf WHERE mf.message_id = m.id AND mf.user_id = COALESCE(
          $4::uuid,
          (SELECT cs.user_id FROM ai_portal.chat_sessions cs WHERE cs.id = $1::uuid AND cs.user_id IN ($5::uuid, $6::uuid))
        ) LIMIT 1) AS feedback
      FROM ai_portal.messages m
      LEFT JOIN ai_portal.message_attachments ma ON ma.message_id = m.id
      WHERE m.session_id = $1::uuid
      GROUP BY m.id, m.created_at, m.role
      ORDER BY m.created_at ASC, (CASE m.role WHEN 'user' THEN 0 WHEN 'assistant' THEN 1 ELSE 2 END) ASC
      LIMIT $2 OFFSET $3
    `

    const result = await query(sql, [sessionId, limit, offset, currentUserId ?? null, GUEST_USER_ID, SYSTEM_USER_ID])
    res.json({ data: result.rows })
  } catch (err: any) {
    console.error("❌ GET /api/chat/sessions/:sessionId/messages error:", err)
    console.error("   Error message:", err.message)
    console.error("   Error stack:", err.stack)
    console.error("   Error code:", err.code)
    
    if (err.code === "ECONNREFUSED" || err.code === "ENOTFOUND" || err.message?.includes("connect")) {
      console.error("❌ Database connection error detected!")
      return res.status(500).json({ 
        error: "Database Connection Error",
        message: getSetting("DEBUG") === "true" 
          ? `Cannot connect to database: ${err.message}` 
          : "Cannot connect to database. Please check database configuration."
      })
    }
    
    res.status(500).json({ 
      error: "Internal Server Error",
      message: getSetting("DEBUG") === "true" ? err.message : undefined
    })
  }
})

// POST /api/chat/sessions/:sessionId/messages
router.post("/sessions/:sessionId/messages", async (req: Request, res: Response) => {
  try {
    const sessionId = String(req.params.sessionId).trim().replace(/\/+$/g, "")
    if (!UUID_RE.test(sessionId)) {
      return res.status(400).json({ error: "Invalid sessionId" })
    }

    const {
      role,
      content,
      model_id = null,
      assistant_alias = null,
      status = "ok",
      content_type = "markdown",
      prompt_tokens = null,
      completion_tokens = null,
      total_tokens = null,
      response_time_ms = null,
      refs = null,
    } = req.body ?? {}

    if (!role) {
      return res.status(400).json({ error: "role is required" })
    }
    const contentStr = content != null ? String(content) : ""

    const insertMsg = `
      INSERT INTO ai_portal.messages (
        session_id, assistant_alias,
        role, status, content_type, content,
        model_id, prompt_tokens, completion_tokens, total_tokens,
        response_time_ms, refs, created_at
      )
      VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, NOW()
      )
      RETURNING id, session_id, role, content, model_id, created_at
    `
    const toIntOrNull = (v: any) => {
      if (v === null || v === undefined) return null
      const n = typeof v === "number" ? v : Number(v)
      return Number.isFinite(n) ? Math.round(n) : null
    }
    const r = await query(insertMsg, [
      sessionId,
      assistant_alias,
      role,
      status,
      content_type,
      contentStr,
      model_id,
      toIntOrNull(prompt_tokens),
      toIntOrNull(completion_tokens),
      toIntOrNull(total_tokens),
      toIntOrNull(response_time_ms),
      refs,
    ])

    await query(
      `UPDATE ai_portal.chat_sessions SET updated_at = NOW() WHERE id = $1`,
      [sessionId]
    )

    res.status(201).json({ data: r.rows[0] })
  } catch (e) {
    console.error("POST /api/chat/sessions/:sessionId/messages error:", e)
    res.status(500).json({ error: "Internal Server Error" })
  }
})

// POST /api/chat/sessions/:sessionId/send
router.post("/sessions/:sessionId/send", async (req: Request, res: Response) => {
  const t0 = Date.now()

  try {
    const sessionId = String(req.params.sessionId).trim().replace(/\/+$/g, "")
    if (!UUID_RE.test(sessionId)) {
      return res.status(400).json({ error: "Invalid sessionId" })
    }

    const {
      assistant_base_url,
      model_id,
      prompt,
      user = "anonymous",
      context = {},
      session_title,
      assistant_alias,
      user_id: _clientUserId,
      project_id: bodyProjectId,
      source: bodySource,
      guest_device_id: bodyGuestDeviceId,
      stream: streamFlag,
    } = req.body || {}
    const wantsStream = streamFlag === true
    // BẢO MẬT: danh tính người gửi lấy từ JWT; body.user_id (client tự khai) bị bỏ qua → không thể mạo danh chủ dự án/hạn mức của người khác.
    const sendCaller = await getCaller(req)
    const user_id: string | null = sendCaller.id
      ? sendCaller.id === GUEST_USER_ID
        ? GUEST_USER_ID
        : sendCaller.email || sendCaller.id
      : null
    const sourceFromContext = (context as any)?.source
    const projectIdFromContext = (context as any)?.project_id
    const effectiveProjectId = bodyProjectId ?? projectIdFromContext ?? null
    const sessionSource = bodySource === "embed" || sourceFromContext === "embed" ? "embed" : "web"
    const effectiveAlias = assistant_alias || "central"
    const guestDeviceId = typeof bodyGuestDeviceId === "string" && bodyGuestDeviceId.trim() ? bodyGuestDeviceId.trim() : null

    const isGuest = !user_id || (typeof user_id === "string" && user_id.trim() === "")
    const resolvedUserId = isGuest
      ? GUEST_USER_ID
      : await getOrCreateUserByEmail(user_id ?? null)

    const userLimitResult = await checkUserDailyLimit(resolvedUserId)
    if (!userLimitResult.allowed) {
      return res.status(userLimitResult.status).json(userLimitResult.body)
    }

    const agentLimitResult = await checkAgentDailyLimit(effectiveAlias)
    if (!agentLimitResult.allowed) {
      return res.status(agentLimitResult.status).json(agentLimitResult.body)
    }

    if (sessionSource === "embed") {
      const embedLimitResult = await checkEmbedDailyLimit(effectiveAlias)
      if (!embedLimitResult.allowed) {
        return res.status(embedLimitResult.status).json(embedLimitResult.body)
      }
    }

    if (isGuest) {
      const guestLimitResult = await checkGuestDailyLimit(guestDeviceId ?? "anonymous", effectiveAlias)
      if (!guestLimitResult.allowed) {
        await createSessionIfMissing({
          sessionId,
          userId: GUEST_USER_ID,
          assistantAlias: effectiveAlias,
          title: session_title ?? null,
          modelId: model_id ?? null,
          source: sessionSource,
          projectId: effectiveProjectId,
        })
        await withTransaction(async (client) => {
          await appendMessage(
            sessionId,
            {
              role: "user",
              content: String(prompt ?? "").trim() || "(file đính kèm)",
              content_type: "markdown",
              model_id,
              status: "ok",
              assistant_alias: effectiveAlias,
            },
            client
          )
          await appendMessage(
            sessionId,
            {
              role: "assistant",
              content: GUEST_LOGIN_MESSAGE,
              content_type: "text",
              model_id,
              status: "ok",
              assistant_alias: effectiveAlias,
            },
            client
          )
        })
        return res.json({
          status: "success",
          content_markdown: GUEST_LOGIN_MESSAGE,
          meta: { guest_limit_reached: true },
        })
      }
    }

    const rawDocList = Array.isArray((context as any)?.extra_data?.document)
      ? (context as any).extra_data.document
      : []
    const hasAttachments = rawDocList.length > 0
    const hasPrompt = typeof prompt === "string" && prompt.trim().length > 0
    if (!assistant_base_url || !model_id) {
      return res.status(400).json({
        error: "Missing assistant_base_url | model_id",
      })
    }
    if (!hasPrompt && !hasAttachments) {
      return res.status(400).json({
        error: "Cần nhập tin nhắn hoặc đính kèm ít nhất một file",
      })
    }

    let history: HistTurn[] = []
    try {
      history = agentHistoryWindow(await getRecentTurns(sessionId, 60))
    } catch (e) {
      console.warn("getRecentTurns failed:", e)
      history = []
    }

    let userUrl: string | null = null
    if (resolvedUserId !== SYSTEM_USER_ID) {
      let userEmail: string | null = null
      if (typeof user === "string" && user.includes("@")) {
        userEmail = user.trim().toLowerCase()
      } else if (user_id && typeof user_id === "string" && user_id.includes("@")) {
        userEmail = String(user_id).trim().toLowerCase()
      } else {
        const emailRow = await query<{ email: string }>(
          `SELECT email FROM ai_portal.users WHERE id = $1::uuid LIMIT 1`,
          [resolvedUserId]
        )
        userEmail = emailRow.rows[0]?.email ?? null
      }
      if (userEmail) {
        const nextAuthSetting = getSetting("NEXTAUTH_URL")
        const baseUrl =
          getSetting("BACKEND_URL") ||
          (nextAuthSetting ? publicAppBaseFromNextAuthUrl(nextAuthSetting) : "") ||
          getSetting("API_BASE_URL") ||
          (req.get("host")
            ? req.protocol + "://" + req.get("host")
            : process.env.NODE_ENV === "development"
              ? `http://localhost:${process.env.PORT || "3001"}`
              : "")
        const base = (typeof baseUrl === "string" ? baseUrl : "").replace(/\/+$/, "")
        userUrl = `${base}/api/users/email/${encodeURIComponent(userEmail)}`
      }
    }

    const promptForAgent = hasPrompt ? prompt : (context as any)?.prompt_placeholder ?? "User sent an attachment."

    // ─── Làm giàu context INLINE cho các trợ lý (đặc biệt trợ lý ngoài host, KHÔNG fetch được URL của Portal) ───
    // Portal chạy cùng host với DB + storage nên tự đọc được; truyền sẵn để trợ lý có 4 khả năng nâng cao:
    //  - user_profile: hồ sơ người dùng đăng nhập (cá nhân hóa)
    //  - project_info: dự án đang chọn (tên + mô tả)
    //  - extra_data.document[i].text: nội dung file đã trích xuất (đọc file đính kèm)
    let userProfileInline: Record<string, unknown> | null = null
    if (resolvedUserId !== SYSTEM_USER_ID && resolvedUserId !== GUEST_USER_ID) {
      try {
        const r = await query<any>(
          `SELECT email, full_name, display_name, position, academic_title, academic_degree, direction, department_id
           FROM ai_portal.users WHERE id = $1::uuid LIMIT 1`,
          [resolvedUserId]
        )
        const u = r.rows[0]
        if (u) {
          let deptName = ""
          if (u.department_id) {
            const d = await query<any>(`SELECT name FROM ai_portal.departments WHERE id = $1::uuid`, [u.department_id])
            deptName = d.rows[0]?.name ?? ""
          }
          userProfileInline = {
            email: u.email, full_name: u.full_name, display_name: u.display_name,
            position: u.position, academic_title: u.academic_title, academic_degree: u.academic_degree,
            direction: u.direction, department_name: deptName,
          }
        }
      } catch (e: any) {
        console.warn("[chat] enrich user_profile lỗi:", e?.message || e)
      }
    }
    let projectInfoInline: { name: string; description: string; tags?: string[]; stage?: string } | null = null
    // File đính kèm Ở CẤP PROJECT (project.file_keys, gắn qua "Chỉnh sửa dự án", không phải file gửi kèm 1 tin nhắn).
    // Route tải file này (/api/users/projects/files/:key) yêu cầu session cookie nên KHÔNG thể để mỗi
    // assistant (kể cả Central) tự fetch qua URL như file đính kèm tin nhắn — phải đọc trực tiếp qua S3
    // ở đây (đã xác thực quyền sở hữu/chia sẻ) rồi đưa thẳng nội dung vào context cho mọi assistant.
    let projectDocsInline: { name: string; text: string }[] = []
    if (effectiveProjectId && UUID_RE.test(effectiveProjectId)) {
      try {
        const r = await query<any>(
          `SELECT * FROM ai_portal.projects WHERE id = $1::uuid LIMIT 1`, // SELECT * : cột tags/lifecycle có thể chưa có ở bản cài cũ,
          [effectiveProjectId]
        )
        const p = r.rows[0]
        if (p) {
          const callerEmail = typeof user_id === "string" ? user_id.trim().toLowerCase() : ""
          const teamMembers: string[] = Array.isArray(p.team_members) ? p.team_members : []
          const isOwner = !!resolvedUserId && resolvedUserId === p.user_id
          const isSharedMember = !!callerEmail && teamMembers.some((m) => String(m).trim().toLowerCase() === callerEmail)
          // Chỉ chủ dự án / thành viên được chia sẻ / quản trị viên mới đưa thông tin dự án vào ngữ cảnh (project_id do client gửi).
          if (isOwner || isSharedMember || sendCaller.isAdmin) {
            const tags = (Array.isArray(p.tags) ? p.tags : []).map((t: unknown) => String(t ?? "").trim()).filter(Boolean).slice(0, 20)
            const stage = describeProjectStage(p.lifecycle)
            projectInfoInline = {
              name: p.name,
              description: p.description ?? "",
              ...(tags.length ? { tags } : {}),
              ...(stage ? { stage } : {}),
            }
          }
          const fileKeys: string[] = Array.isArray(p.file_keys) ? p.file_keys : []
          if ((isOwner || isSharedMember) && fileKeys.length > 0) {
            const parsedFiles = await Promise.all(fileKeys.map((key) => fetchProjectFileByKey(key)))
            projectDocsInline = parsedFiles
              .map((parsed, i) => ({ parsed, key: fileKeys[i] }))
              .filter(({ parsed }) => parsed.type === "text")
              .map(({ parsed, key }) => ({
                name: (parsed as { filename?: string }).filename || key.split("/").pop() || key,
                text: (parsed as { content: string }).content,
              }))
          }
        }
      } catch (e: any) {
        console.warn("[chat] enrich project_info/project files lỗi:", e?.message || e)
      }
    }
    // Trích xuất text file ĐÍNH KÈM TIN NHẮN cho trợ lý NGOÀI (Central tự fetch+parse riêng nên bỏ qua để khỏi làm 2 lần).
    // File dự án (URL /api/users/projects/files/...) đã được đọc trực tiếp qua S3 ở trên (projectDocsInline, có kiểm tra quyền).
    // Frontend vẫn gửi kèm URL đó; nếu để lại, Central/trợ lý sẽ tự fetch qua địa chỉ công khai → luôn lỗi "fetch failed"
    // (hairpin, và route cần session cookie) và đọc trùng nội dung. Chỉ giữ file đính kèm tin nhắn thật.
    let documentsInline = rawDocList.filter((d: any) => {
      const u = typeof d === "string" ? d : d?.url
      return !(typeof u === "string" && PROJECT_FILE_URL_RE.test(u))
    })
    if (hasAttachments && effectiveAlias !== "central") {
      try {
        documentsInline = await Promise.all(
          documentsInline.map(async (d: any) => {
            const url = typeof d === "string" ? d : d?.url
            const name = typeof d === "string" ? undefined : d?.name
            if (typeof url !== "string" || !url) return d
            const parsed = await fetchAndParseDocument(url)
            const text = parsed.type === "text" ? parsed.content : ""
            return { url, ...(name ? { name } : {}), ...(text ? { text } : {}) }
          })
        )
      } catch (e: any) {
        console.warn("[chat] enrich document text lỗi:", e?.message || e)
      }
    }
    const finalDocumentList = [...documentsInline, ...projectDocsInline]

    const aiReqBody = {
      session_id: sessionId,
      model_id,
      user,
      prompt: promptForAgent,
      output_type: "markdown",
      context: {
        ...context,
        ...(userUrl ? { user_url: userUrl } : {}),
        ...(userProfileInline ? { user_profile: userProfileInline } : {}),
        ...(projectInfoInline ? { project_info: projectInfoInline } : {}),
        ...(finalDocumentList.length > 0
          ? { extra_data: { ...(context as any)?.extra_data, document: finalDocumentList } }
          : {}),
        history,
      },
    }

    // assistant_base_url có thể là tham chiếu công khai (/api/assistants/ref/<alias>) — phân giải về địa chỉ thật.
    const agentBase = String(await resolveAssistantBaseUrl(String(assistant_base_url ?? ""))).replace(/\/+$/, "")
    // BẢO MẬT (SSRF): assistant_base_url do client gửi — chỉ chấp nhận địa chỉ đã đăng ký trong danh sách trợ lý.
    let agentConfigJson: Record<string, unknown> | null = null
    try {
      const configs = await getAssistantConfigs()
      const normalize = (u: string) => {
        try {
          const x = new URL(u)
          return `${x.protocol}//${x.host}${x.pathname.replace(/\/+$/, "")}`
        } catch {
          return u
        }
      }
      const target = normalize(agentBase)
      const matched = configs.filter((a) => normalize(String(a.baseUrl ?? "").replace(/\/+$/, "")) === target)
      if (matched.length === 0) {
        return res.status(400).json({ error: "assistant_base_url không nằm trong danh sách trợ lý đã đăng ký" })
      }
      agentConfigJson = (matched.find((a) => a.alias === effectiveAlias) ?? matched[0]).configJson ?? null
    } catch (e) {
      console.error("[chat] không kiểm tra được danh sách trợ lý:", (e as Error)?.message)
      return res.status(503).json({ error: "Không xác minh được trợ lý" })
    }

    // ─── Lưu lượt hỏi/đáp (dùng chung cho mọi nhánh, kể cả khi trợ lý lỗi / hết giờ / người dùng dừng) ───
    const replyLang = (context as any)?.language
    const traffic = (context as any)?.traffic // "test" | "load": lượt kiểm thử, đo tải (xem reply-meta.ts)
    const attachmentDocs = rawDocList
      .map((d: any) => {
        if (typeof d === "string") return { url: d.trim(), name: d.split("/").pop()?.split("?")[0] }
        if (d && typeof d.url === "string") return { url: d.url.trim(), name: d.name ?? d.file_name ?? d.url.split("/").pop()?.split("?")[0] }
        return null
      })
      .filter(Boolean) as { url: string; name?: string }[]

    /** Tin người dùng + đính kèm; countSend = tính vào hạn mức tin/ngày của tài khoản. */
    const saveUserMessage = async (client: any, countSend: boolean): Promise<string | null> => {
      const userMsgId = await appendMessage(
        sessionId,
        {
          role: "user",
          content: String(prompt ?? ""),
          content_type: "markdown",
          model_id,
          status: "ok",
          assistant_alias: assistant_alias ?? null,
        },
        client
      )
      if (countSend && userMsgId && resolvedUserId !== SYSTEM_USER_ID && resolvedUserId !== GUEST_USER_ID) {
        await client.query(
          `INSERT INTO ai_portal.user_daily_message_sends (user_id, send_date, count)
           VALUES ($1::uuid, current_date, 1)
           ON CONFLICT (user_id, send_date) DO UPDATE
           SET count = ai_portal.user_daily_message_sends.count + 1`,
          [resolvedUserId]
        )
      }
      if (userMsgId && attachmentDocs.length > 0) {
        await insertAttachments(userMsgId, attachmentDocs, client)
      }
      return userMsgId
    }

    type AssistantRow = {
      content: string
      status: "ok" | "error" | "partial"
      content_type?: "markdown" | "text"
      refs: unknown
      prompt_tokens?: number | null
      completion_tokens?: number | null
      total_tokens?: number | null
      response_time_ms?: number | null
    }
    const saveAssistantMessage = (client: any, a: AssistantRow) =>
      appendMessage(
        sessionId,
        {
          role: "assistant",
          content: a.content,
          content_type: a.content_type ?? "markdown",
          model_id,
          status: a.status,
          assistant_alias: assistant_alias ?? null,
          prompt_tokens: a.prompt_tokens ?? null,
          completion_tokens: a.completion_tokens ?? null,
          total_tokens: a.total_tokens ?? null,
          response_time_ms: a.response_time_ms ?? Math.max(1, Date.now() - t0),
          refs: a.refs,
        },
        client
      )
    const ensureSession = () =>
      createSessionIfMissing({
        sessionId,
        userId: resolvedUserId,
        assistantAlias: assistant_alias ?? null,
        title: session_title ?? null,
        modelId: model_id ?? null,
        source: sessionSource,
        projectId: effectiveProjectId,
      })
    const bumpGuestUsage = async () => {
      if (!isGuest) return
      await query(
        `INSERT INTO ai_portal.guest_device_daily_usage (device_id, assistant_alias, usage_date, message_count)
         VALUES ($1, $2, current_date, 1)
         ON CONFLICT (device_id, assistant_alias, usage_date) DO UPDATE SET message_count = COALESCE(guest_device_daily_usage.message_count, 0) + 1`,
        [guestDeviceId || "anonymous", effectiveAlias]
      )
    }
    /**
     * Lượt không có câu trả lời (trợ lý lỗi, hết giờ, người dùng dừng): vẫn lưu tin người dùng + một tin trả lời
     * status 'error' | 'partial' (refs.error = mã/thông điệp ngắn) để thống kê và để lịch sử không có câu hỏi «treo».
     * Không tính vào hạn mức tin/ngày. Không bao giờ ném lỗi.
     */
    const persistFailedTurn = async (
      error: ReplyError,
      content: string,
      opts: { userSaved?: boolean; status?: "error" | "partial"; meta?: any; stream?: boolean } = {}
    ): Promise<string | null> => {
      try {
        if (!opts.userSaved) await ensureSession()
        let id: string | null = null
        await withTransaction(async (client) => {
          if (!opts.userSaved) await saveUserMessage(client, false)
          id = await saveAssistantMessage(client, {
            content,
            content_type: "text",
            status: opts.status ?? "error",
            refs: buildReplyRefs({ meta: opts.meta, stream: opts.stream, error, traffic }),
          })
        })
        console.warn(`[chat] lượt trả lời ${opts.status ?? "error"} (${effectiveAlias}, ${error.code}):`, error.message ?? "")
        return id
      } catch (e: any) {
        console.error("[chat] không lưu được tin lỗi:", e?.message || e)
        return null
      }
    }

    // ─── Streaming branch (only for Central) ──────────────────────────────
    if (wantsStream && effectiveAlias === "central") {
      let upstreamRes: globalThis.Response
      try {
        upstreamRes = await fetch(`${agentBase}/ask`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
          body: JSON.stringify({ ...aiReqBody, stream: true }),
        })
      } catch (e: any) {
        const content = errorReplyText("network", replyLang)
        await persistFailedTurn({ code: "network", message: shortErrorMessage(e), step: "agent_fetch" }, content)
        return res.status(502).json({ error: content, error_message: content, error_step: "agent_fetch" })
      }
      const ct = upstreamRes.headers.get("content-type") || ""
      const isSse = ct.includes("text/event-stream")
      if (!isSse) {
        // Fallback: upstream returned JSON despite stream:true. Forward as block.
        const errText = await upstreamRes.text().catch(() => "")
        let parsed: any = null
        try { parsed = JSON.parse(errText) } catch {}
        if (!upstreamRes.ok || parsed?.status !== "success") {
          await persistFailedTurn(
            {
              code: upstreamRes.ok ? "agent_failed" : "upstream_http",
              message: parsed?.error_message ?? parsed?.error ?? errText,
              step: parsed?.error_step,
              ...(upstreamRes.ok ? {} : { http_status: upstreamRes.status }),
            },
            errorReplyText("upstream_error", replyLang),
            { meta: parsed?.meta }
          )
          if (!upstreamRes.ok) {
            return res.status(upstreamRes.status >= 400 && upstreamRes.status < 600 ? upstreamRes.status : 502).json(parsed || { error: errText })
          }
          return res.status(200).json(parsed || {})
        }
        // Thành công nhưng trả JSON: lưu lượt như nhánh không luồng.
        let assistantMessageId: string | null = null
        try {
          await ensureSession()
          await withTransaction(async (client) => {
            await saveUserMessage(client, true)
            assistantMessageId = await saveAssistantMessage(client, {
              content: String(parsed?.content_markdown ?? ""),
              status: "ok",
              refs: buildReplyRefs({ meta: parsed?.meta, traffic }),
              total_tokens: parsed?.meta?.tokens_used ?? null,
              response_time_ms: parsed?.meta?.response_time_ms ?? null,
            })
          })
          await bumpGuestUsage()
        } catch (e: any) {
          console.error("[stream] Failed saving JSON fallback turn:", e?.message || e)
        }
        return res.status(200).json({ ...parsed, ...(assistantMessageId ? { assistant_message_id: assistantMessageId } : {}) })
      }

      res.status(200)
      res.setHeader("Content-Type", "text/event-stream; charset=utf-8")
      res.setHeader("Cache-Control", "no-cache, no-transform")
      res.setHeader("Connection", "keep-alive")
      res.setHeader("X-Accel-Buffering", "no")
      res.flushHeaders?.()

      // Save user message + session before piping (so userMsgId exists if FE wants it)
      let userMsgIdGlobal: string | null = null
      let userSaved = false
      try {
        await ensureSession()
        await withTransaction(async (client) => {
          userMsgIdGlobal = await saveUserMessage(client, true)
        })
        userSaved = true
      } catch (e: any) {
        console.error("[stream] Failed saving user message:", e?.message || e)
      }

      // Pipe SSE chunks while accumulating final content & meta
      const reader = (upstreamRes.body as any).getReader()
      const decoder = new TextDecoder()
      let buffer = ""
      let fullContent = ""
      let finalMeta: any = null
      let metaAgents: any = null
      let attachmentsOut: any = null
      let upstreamError: { error_message?: string; error_step?: string; meta?: any } | null = null
      let pipeError: string | null = null
      let gotDone = false

      // Người dùng bấm dừng / đóng trang: theo dõi trên res (req 'close' có thể bắn ngay khi đọc xong body).
      const aborted = { v: false }
      res.on("close", () => {
        if (res.writableEnded) return
        aborted.v = true
        try { reader.cancel().catch(() => {}) } catch {}
      })

      try {
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          buffer += decoder.decode(value, { stream: true })
          // Process complete events separated by blank line
          let idx: number
          while ((idx = buffer.indexOf("\n\n")) !== -1) {
            const rawEvent = buffer.slice(0, idx)
            buffer = buffer.slice(idx + 2)
            const lines = rawEvent.split("\n")
            for (const line of lines) {
              if (!line.startsWith("data:")) continue
              const data = line.slice(5).trimStart()
              if (!data) continue
              let evt: any
              try { evt = JSON.parse(data) } catch { continue }
              if (evt?.type === "chunk" && typeof evt.delta === "string") {
                fullContent += evt.delta
                res.write(`data: ${JSON.stringify({ type: "chunk", delta: evt.delta })}\n\n`)
              } else if (evt?.type === "status" && typeof evt.step === "string") {
                res.write(`data: ${JSON.stringify({ type: "status", step: evt.step, ...(Array.isArray(evt.tools) ? { tools: evt.tools.filter((x: unknown) => typeof x === "string") } : {}) })}\n\n`)
              } else if (evt?.type === "reset") {
                fullContent = ""
                res.write(`data: ${JSON.stringify({ type: "reset" })}\n\n`)
              } else if (evt?.type === "done") {
                gotDone = true
                // content_final: Central đã hoàn thiện nội dung (sửa link, mục «Nguồn», chặn lộ prompt) → lưu đúng bản đó.
                if (evt.content_final === true && typeof evt.content_markdown === "string" && evt.content_markdown.trim()) {
                  fullContent = evt.content_markdown
                } else if (typeof evt.content_markdown === "string" && evt.content_markdown.length > fullContent.length) {
                  fullContent = evt.content_markdown
                }
                finalMeta = evt.meta || null
                metaAgents = evt?.meta?.agents
                attachmentsOut = evt.attachments ?? null
              } else if (evt?.type === "error") {
                upstreamError = {
                  error_message: evt.error_message,
                  error_step: evt.error_step,
                  meta: evt.meta,
                }
              }
            }
          }
        }
      } catch (streamErr: any) {
        if (!aborted.v) {
          pipeError = shortErrorMessage(streamErr) ?? "stream error"
          console.error("[stream] pipe error:", pipeError)
        }
      }

      const responseTimeMs: number = finalMeta?.response_time_ms ?? Math.max(1, Date.now() - t0)

      if (aborted.v) {
        // Người dùng dừng giữa chừng: lưu phần đã nhận (nếu có), status 'partial', refs.error.code = 'aborted'.
        await persistFailedTurn(
          { code: "aborted", message: fullContent ? `partial ${fullContent.length} chars` : undefined },
          fullContent.trim() ? fullContent : errorReplyText("aborted", replyLang),
          { userSaved, status: "partial", meta: finalMeta, stream: true }
        )
        try { res.end() } catch {}
        return
      }

      if (upstreamError || pipeError || (!gotDone && !fullContent.trim())) {
        const err: ReplyError = upstreamError
          ? { code: "upstream_error", message: upstreamError.error_message, step: upstreamError.error_step }
          : pipeError
            ? { code: "network", message: pipeError, step: "stream_pipe" }
            : { code: "empty", step: "stream_done" }
        const content = errorReplyText(err.code, replyLang)
        const errorMessageId = await persistFailedTurn(err, content, { userSaved, meta: upstreamError?.meta ?? finalMeta, stream: true })
        const payload = upstreamError ?? { error_message: content, error_step: err.step }
        res.write(`data: ${JSON.stringify({ type: "error", ...payload, ...(errorMessageId ? { assistant_message_id: errorMessageId } : {}) })}\n\n`)
        res.end()
        return
      }

      // Save assistant message
      let assistantMessageId: string | null = null
      const totalTokens: number | null = finalMeta?.tokens_used ?? null
      try {
        await withTransaction(async (client) => {
          assistantMessageId = await saveAssistantMessage(client, {
            content: fullContent,
            status: "ok",
            refs: buildReplyRefs({ meta: finalMeta, stream: true, traffic }),
            prompt_tokens: finalMeta?.prompt_tokens ?? null,
            completion_tokens: finalMeta?.completion_tokens ?? null,
            total_tokens: totalTokens,
            response_time_ms: responseTimeMs,
          })
        })
        await bumpGuestUsage()
      } catch (e: any) {
        console.error("[stream] Failed saving assistant message:", e?.message || e)
      }

      res.write(
        `data: ${JSON.stringify({
          type: "done",
          status: "success",
          content_markdown: fullContent,
          assistant_message_id: assistantMessageId,
          user_message_id: userMsgIdGlobal,
          meta: {
            model: model_id,
            response_time_ms: responseTimeMs,
            tokens_used: totalTokens,
            ...(Array.isArray(metaAgents) && metaAgents.length > 0 ? { agents: metaAgents } : {}),
            ...(Array.isArray(finalMeta?.tools_used) ? { tools_used: finalMeta.tools_used.filter((x: unknown) => typeof x === "string").slice(0, 10) } : {}),
          },
          ...(attachmentsOut ? { attachments: attachmentsOut } : {}),
        })}\n\n`
      )
      res.end()
      return
    }
    // ─── End streaming branch ─────────────────────────────────────────────

    // ─── Non-streaming: giới hạn thời gian chờ theo trợ lý + phát hiện người dùng huỷ ───
    const timeoutMs = resolveAgentTimeoutMs(effectiveAlias, agentConfigJson)
    const ac = new AbortController()
    let timedOut = false
    let clientGone = false
    const timer = setTimeout(() => {
      timedOut = true
      ac.abort()
    }, timeoutMs)
    const onClientClose = () => {
      if (res.writableEnded) return
      clientGone = true
      ac.abort()
    }
    res.on("close", onClientClose)

    let aiRes: globalThis.Response
    let aiText = ""
    try {
      // Moi chỉ dẫn hệ thống: từ chối ngay tại Portal cho mọi trợ lý, không chuyển câu hỏi đi.
      aiRes = refusesAsExtraction(String(prompt ?? ""))
        ? new globalThis.Response(JSON.stringify({ status: "success", content_markdown: LEAK_REFUSAL, meta: { model: model_id } }), { status: 200 })
        : await fetch(`${agentBase}/ask`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(aiReqBody),
            signal: ac.signal,
          })
      aiText = await aiRes.text()
    } catch (e: any) {
      if (clientGone && !timedOut) {
        await persistFailedTurn({ code: "aborted", step: "agent_wait" }, errorReplyText("aborted", replyLang), { status: "partial" })
        return
      }
      if (isTimeoutError(e, timedOut)) {
        const msg = timeoutMessage(effectiveAlias, timeoutMs, replyLang)
        await persistFailedTurn({ code: "timeout", message: `no reply after ${timeoutMs} ms`, step: "agent_timeout" }, msg)
        return res.status(504).json({ error: msg, error_message: msg, error_step: "agent_timeout", error_code: "timeout" })
      }
      const content = errorReplyText("network", replyLang)
      await persistFailedTurn({ code: "network", message: shortErrorMessage(e), step: "agent_fetch" }, content)
      return res.status(502).json({ error: content, error_message: content, error_step: "agent_fetch" })
    } finally {
      clearTimeout(timer)
      res.off("close", onClientClose)
    }

    if (!aiRes.ok) {
      const errText = aiText
      let errorPayload: { error: string; error_message?: string; error_step?: string } = {
        error: `Agent error: ${aiRes.status} ${errText}`,
      }
      try {
        const errJson = JSON.parse(errText)
        if (typeof errJson?.error_message === "string") {
          errorPayload.error = errJson.error_message
          errorPayload.error_message = errJson.error_message
          if (errJson.error_step) errorPayload.error_step = errJson.error_step
        }
      } catch (_) {}
      await persistFailedTurn(
        { code: "upstream_http", http_status: aiRes.status, message: errorPayload.error_message ?? errText, step: errorPayload.error_step },
        errorReplyText("upstream_error", replyLang)
      )
      return res.status(aiRes.status >= 400 && aiRes.status < 600 ? aiRes.status : 502).json(errorPayload)
    }

    let aiJson: any = {}
    try { aiJson = JSON.parse(aiText) } catch { aiJson = {} }

    if (aiJson?.status !== "success") {
      console.error("❌ AI agent returned non-success status:", aiJson)
      await persistFailedTurn(
        { code: "agent_failed", message: aiJson?.error_message ?? aiJson?.error ?? aiText, step: aiJson?.error_step },
        errorReplyText("upstream_error", replyLang),
        { meta: aiJson?.meta }
      )
      return res.status(502).json({ error: aiJson?.error_message || "Agent failed" })
    }

    const contentMarkdown: string = guardAgentAnswer(String(aiJson?.content_markdown ?? ""), String(prompt ?? ""))
    const promptTokens: number | null = aiJson?.meta?.prompt_tokens ?? null
    const completionTokens: number | null = aiJson?.meta?.completion_tokens ?? null
    const totalTokens: number | null = aiJson?.meta?.tokens_used ?? null
    const responseTimeMs: number =
      aiJson?.meta?.response_time_ms ?? Math.max(1, Date.now() - t0)
    const metaAgents = aiJson?.meta?.agents
    let assistantMessageId: string | null = null

    try {
      await ensureSession()

      await withTransaction(async (client) => {
        await saveUserMessage(client, true)
        assistantMessageId = await saveAssistantMessage(client, {
          content: contentMarkdown,
          status: "ok",
          refs: buildReplyRefs({ meta: aiJson?.meta, traffic }),
          prompt_tokens: promptTokens,
          completion_tokens: completionTokens,
          total_tokens: totalTokens,
          response_time_ms: responseTimeMs,
        })
      })

      await bumpGuestUsage()
    } catch (e: any) {
      console.error("❌ CRITICAL: Failed to save messages to database")
      console.error("   Session ID:", sessionId)
      console.error("   Assistant alias:", effectiveAlias)
      console.error("   User ID:", resolvedUserId)
      console.error("   Error code:", e?.code)
      console.error("   Error message:", e?.message)
      console.error("   Error detail:", e?.detail)
      console.error("   Error constraint:", e?.constraint)
      console.error("   Error column:", e?.column)
      console.error("   Error table:", e?.table)
      console.error("   Error where:", e?.where)
      console.error("   Error stack:", e?.stack)

      return res.status(500).json({
        error: "Không lưu được tin nhắn vào cơ sở dữ liệu",
        error_message: e?.message || "Unknown database error",
        error_step: "db_persist",
        error_code: e?.code,
        error_detail: e?.detail,
        error_constraint: e?.constraint,
        error_column: e?.column,
      })
    }

    if (clientGone || res.writableEnded) return
    res.json({
      status: "success",
      content_markdown: contentMarkdown,
      ...(assistantMessageId ? { assistant_message_id: assistantMessageId } : {}),
      meta: {
        model: model_id,
        response_time_ms: responseTimeMs,
        tokens_used: totalTokens,
        ...(Array.isArray(metaAgents) && metaAgents.length > 0 ? { agents: metaAgents } : {}),
        ...(Array.isArray(aiJson?.meta?.tools_used) ? { tools_used: aiJson.meta.tools_used.filter((x: unknown) => typeof x === "string").slice(0, 10) } : {}),
      },
    })
  } catch (err: any) {
    console.error("POST /api/chat/sessions/:sessionId/send error:", err)
    if (res.headersSent) {
      try { res.end() } catch {}
      return
    }
    res.status(500).json({
      error: err?.message || "Internal Server Error",
      error_message: `Lỗi ở bước xử lý tin nhắn (backend): ${err?.message || "Lỗi không xác định"}`,
      error_step: "backend_send",
    })
  }
})

// PATCH /api/chat/sessions/:sessionId
router.patch("/sessions/:sessionId", async (req: Request, res: Response) => {
  try {
    const sessionId = String(req.params.sessionId).trim().replace(/\/+$/g, "")
    if (!UUID_RE.test(sessionId)) {
      return res.status(400).json({ error: "Invalid sessionId" })
    }
    const { title } = req.body ?? {}
    if (title == null || typeof title !== "string") {
      return res.status(400).json({ error: "title is required" })
    }

    const result = await query(
      `UPDATE ai_portal.chat_sessions SET title = $1, updated_at = NOW() WHERE id = $2::uuid RETURNING id, title`,
      [title.trim(), sessionId]
    )
    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Session not found" })
    }
    res.json({ data: result.rows[0] })
  } catch (err: any) {
    console.error("❌ PATCH /api/chat/sessions/:sessionId error:", err)
    res.status(500).json({
      error: "Internal Server Error",
      message: getSetting("DEBUG") === "true" ? err.message : undefined,
    })
  }
})

// DELETE /api/chat/sessions/:sessionId
router.delete("/sessions/:sessionId", async (req: Request, res: Response) => {
  try {
    const sessionId = String(req.params.sessionId).trim().replace(/\/+$/g, "")
    if (!UUID_RE.test(sessionId)) {
      return res.status(400).json({ error: "Invalid sessionId" })
    }

    // Xoá mềm: giữ dữ liệu để người dùng hoàn tác khi lỡ xoá nhầm.
    const result = await query(
      `UPDATE ai_portal.chat_sessions SET deleted_at = now() WHERE id = $1::uuid AND deleted_at IS NULL RETURNING id`,
      [sessionId]
    )
    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Session not found" })
    }
    res.json({ status: "success", message: "Session deleted" })
  } catch (err: any) {
    console.error("❌ DELETE /api/chat/sessions/:sessionId error:", err)
    res.status(500).json({ 
      error: "Internal Server Error",
      message: getSetting("DEBUG") === "true" ? err.message : undefined
    })
  }
})

// POST /api/chat/sessions/:sessionId/restore — hoàn tác xoá phiên (router.param đã kiểm tra quyền)
router.post("/sessions/:sessionId/restore", async (req: Request, res: Response) => {
  try {
    const sessionId = String(req.params.sessionId).trim()
    if (!UUID_RE.test(sessionId)) return res.status(400).json({ error: "Invalid sessionId" })
    const result = await query(
      `UPDATE ai_portal.chat_sessions SET deleted_at = NULL WHERE id = $1::uuid AND deleted_at IS NOT NULL RETURNING id`,
      [sessionId]
    )
    if (result.rows.length === 0) return res.status(404).json({ error: "Session not found" })
    res.json({ status: "success", message: "Session restored" })
  } catch (err: any) {
    console.error("❌ POST /api/chat/sessions/:sessionId/restore error:", err)
    res.status(500).json({ error: "Internal Server Error" })
  }
})

// DELETE /api/chat/sessions/:sessionId/messages/:messageId
router.delete("/sessions/:sessionId/messages/:messageId", async (req: Request, res: Response) => {
  try {
    const sessionId = String(req.params.sessionId).trim().replace(/\/+$/g, "")
    const messageId = String(req.params.messageId).trim().replace(/\/+$/g, "")
    
    if (!UUID_RE.test(sessionId)) {
      return res.status(400).json({ error: "Invalid sessionId" })
    }
    if (!UUID_RE.test(messageId)) {
      return res.status(400).json({ error: "Invalid messageId" })
    }

    const result = await query(
      `DELETE FROM ai_portal.messages 
       WHERE id = $1::uuid AND session_id = $2::uuid 
       RETURNING id`,
      [messageId, sessionId]
    )

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Message not found" })
    }

    res.json({ status: "success", message: "Message deleted" })
  } catch (err: any) {
    console.error("❌ DELETE /api/chat/sessions/:sessionId/messages/:messageId error:", err)
    res.status(500).json({
      error: "Internal Server Error",
      message: getSetting("DEBUG") === "true" ? err.message : undefined
    })
  }
})

// PUT /api/chat/sessions/:sessionId/messages/:messageId/feedback
router.put("/sessions/:sessionId/messages/:messageId/feedback", async (req: Request, res: Response) => {
  try {
    const currentUserId = await getCurrentUserId(req)
    const sessionId = String(req.params.sessionId).trim().replace(/\/+$/g, "")
    const messageId = String(req.params.messageId).trim().replace(/\/+$/g, "")
    const body = req.body as { feedback?: string; comment?: string }
    const feedback = body?.feedback
    const comment = typeof body?.comment === "string" ? body.comment.trim().slice(0, 2000) : null
    if (feedback !== "like" && feedback !== "dislike" && feedback !== "none") {
      return res.status(400).json({ error: "feedback phải là 'like', 'dislike' hoặc 'none' (để xóa)" })
    }
    if (!UUID_RE.test(sessionId) || !UUID_RE.test(messageId)) {
      return res.status(400).json({ error: "ID không hợp lệ" })
    }
    const sessionRow = await query(
      `SELECT user_id FROM ai_portal.chat_sessions WHERE id = $1::uuid LIMIT 1`,
      [sessionId]
    )
    const session = sessionRow.rows[0] as { user_id: string } | undefined
    if (!session) {
      return res.status(404).json({ error: "Không có quyền đánh giá tin nhắn trong phiên này" })
    }
    // Phiên của khách (chưa đăng nhập) thuộc SYSTEM/GUEST user: cho phép đánh giá, ghi theo chủ phiên.
    // Mỗi tin nhắn chỉ thuộc một phiên nên không bị lẫn giữa các khách.
    const isGuestSession = session.user_id === GUEST_USER_ID || session.user_id === SYSTEM_USER_ID
    let userId: string
    if (isGuestSession) {
      userId = session.user_id
    } else if (!currentUserId) {
      return res.status(401).json({ error: "Chưa đăng nhập" })
    } else if (session.user_id !== currentUserId) {
      return res.status(404).json({ error: "Không có quyền đánh giá tin nhắn trong phiên này" })
    } else {
      userId = currentUserId
    }
    const msgRow = await query(
      `SELECT id, role FROM ai_portal.messages WHERE id = $1::uuid AND session_id = $2::uuid LIMIT 1`,
      [messageId, sessionId]
    )
    const msg = msgRow.rows[0] as { id: string; role: string } | undefined
    if (!msg || msg.role !== "assistant") {
      return res.status(404).json({ error: "Chỉ đánh giá được câu trả lời của trợ lý" })
    }
    if (feedback === "none") {
      await query(
        `DELETE FROM ai_portal.message_feedback WHERE message_id = $1::uuid AND user_id = $2::uuid`,
        [messageId, userId]
      )
      return res.json({ feedback: null })
    }
    await query(
      `INSERT INTO ai_portal.message_feedback (message_id, user_id, feedback, comment)
       VALUES ($1::uuid, $2::uuid, $3, $4)
       ON CONFLICT (message_id, user_id) DO UPDATE SET feedback = $3, comment = $4`,
      [messageId, userId, feedback, feedback === "dislike" ? comment : null]
    )
    res.json({ feedback })
  } catch (err: any) {
    console.error("❌ PUT /api/chat/sessions/:sessionId/messages/:messageId/feedback error:", err)
    res.status(500).json({
      error: "Internal Server Error",
      message: getSetting("DEBUG") === "true" ? err.message : undefined
    })
  }
})

// GET /api/chat/messages/:messageId
router.get("/messages/:messageId", async (req: Request, res: Response) => {
  try {
    const messageId = String(req.params.messageId)
    const sql = `
      SELECT
        m.*,
        COALESCE(
          json_agg(
            json_build_object(
              'id', ma.id,
              'file_name', ma.file_name,
              'file_type', ma.mime_type,
              'file_size', ma.byte_size,
              'storage_url', ma.file_url
            )
          ) FILTER (WHERE ma.id IS NOT NULL),
          '[]'::json
        ) AS attachments
      FROM ai_portal.messages m
      LEFT JOIN ai_portal.message_attachments ma ON ma.message_id = m.id
      WHERE m.id = $1
      GROUP BY m.id
      LIMIT 1
    `
    const result = await query(sql, [messageId])
    if (!result.rowCount) return res.status(404).json({ error: "Not found" })
    res.json({ data: result.rows[0] })
  } catch (e) {
    console.error(e)
    res.status(500).json({ error: "Internal Server Error" })
  }
})

export default router
