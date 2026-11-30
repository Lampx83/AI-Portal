/**
 * /api/project-context — bối cảnh nghiên cứu của dự án + trợ lý phát hiện điểm bất hợp lý.
 *
 *   GET  /methods                          → { methods: METHOD_CATALOG, groups, dataTypes, dependentTypes }  (công khai, không có dữ liệu người dùng)
 *   GET  /:projectId/advice                → { projectId, advice: Advice[], dismissedCount }   (chủ / thành viên / admin)
 *   POST /:projectId/advice/dismiss {ruleId} → { ok: true }                                    (chủ / thành viên / admin)
 *
 * Việc đọc/ghi research_context nằm ở routes/users.ts (cùng quyền như các trường dự án: chủ và biên tập viên được sửa).
 * Gợi ý đã «Bỏ qua» được nhớ theo (người dùng, dự án, mã quy tắc) trong project_advice_dismissals và không hiện lại cho người đó.
 */
import { Router, Request, Response } from "express"
import { query } from "../lib/db"
import { getCaller } from "../lib/chat/access"
import { GUEST_USER_ID } from "../lib/chat/constants"
import { getProjectAccess } from "../lib/project-access"
import { ensureProjectLifecycleColumn } from "../lib/project-lifecycle"
import {
  DATA_TYPE_LABELS,
  DEPENDENT_TYPE_LABELS,
  METHOD_CATALOG,
  METHOD_GROUP_LABELS,
  ensureResearchContextColumn,
} from "../lib/project-context"
import { ALL_RULE_IDS, evaluateAdvice } from "../lib/project-advisor/rules"
import { recordEvent } from "../lib/events/record"

const router = Router()

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function projectIdParam(req: Request): string | null {
  const v = Array.isArray(req.params.projectId) ? req.params.projectId[0] : req.params.projectId
  return typeof v === "string" && UUID_RE.test(v) ? v : null
}

router.get("/methods", (_req: Request, res: Response) => {
  res.setHeader("Cache-Control", "public, max-age=3600")
  res.json({ methods: METHOD_CATALOG, groups: METHOD_GROUP_LABELS, dataTypes: DATA_TYPE_LABELS, dependentTypes: DEPENDENT_TYPE_LABELS })
})

interface LoadedProject {
  id: string
  research_context: unknown
  lifecycle: unknown
  /** true nếu người gọi là chủ/thành viên (admin không thuộc dự án → false) */
  isMember: boolean
}

/** Chủ/thành viên → dự án; admin (không thuộc dự án) → dự án; ngược lại null. */
async function loadProject(req: Request, projectId: string): Promise<{ project: LoadedProject; callerId: string } | { status: number; error: string }> {
  const caller = await getCaller(req)
  if (!caller.id) return { status: 401, error: "Chưa đăng nhập" }
  if (caller.id === GUEST_USER_ID) return { status: 403, error: "Tài khoản khách không có dự án." }
  await ensureProjectLifecycleColumn()
  await ensureResearchContextColumn()
  const acc = await getProjectAccess(projectId, caller.id, caller.email)
  if (acc) {
    const r = await query<{ research_context: unknown }>(`SELECT research_context FROM ai_portal.projects WHERE id = $1::uuid`, [projectId])
    return { callerId: caller.id, project: { id: projectId, research_context: r.rows[0]?.research_context ?? null, lifecycle: acc.row.lifecycle, isMember: true } }
  }
  if (caller.isAdmin) {
    const r = await query<{ research_context: unknown; lifecycle: unknown }>(
      `SELECT research_context, lifecycle FROM ai_portal.projects WHERE id = $1::uuid`,
      [projectId]
    )
    if (r.rows[0]) return { callerId: caller.id, project: { id: projectId, research_context: r.rows[0].research_context, lifecycle: r.rows[0].lifecycle, isMember: false } }
  }
  return { status: 404, error: "Không tìm thấy dự án" }
}

// Giảm ghi sự kiện «advice_shown» lặp: mỗi (người, dự án, quy tắc) tối đa một lần mỗi 6 giờ (trong bộ nhớ tiến trình).
const SHOWN_TTL_MS = 6 * 60 * 60 * 1000
const shownAt = new Map<string, number>()
function shouldRecordShown(key: string, now = Date.now()): boolean {
  const last = shownAt.get(key)
  if (last !== undefined && now - last < SHOWN_TTL_MS) return false
  if (shownAt.size > 5000) {
    for (const [k, t] of shownAt) if (now - t >= SHOWN_TTL_MS) shownAt.delete(k)
    if (shownAt.size > 5000) shownAt.clear()
  }
  shownAt.set(key, now)
  return true
}

router.get("/:projectId/advice", async (req: Request, res: Response) => {
  try {
    const projectId = projectIdParam(req)
    if (!projectId) return res.status(400).json({ error: "Mã dự án không hợp lệ" })
    const loaded = await loadProject(req, projectId)
    if ("status" in loaded) return res.status(loaded.status).json({ error: loaded.error })
    const all = evaluateAdvice({ researchContext: loaded.project.research_context, lifecycle: loaded.project.lifecycle })
    const d = await query<{ rule_id: string }>(
      `SELECT rule_id FROM ai_portal.project_advice_dismissals WHERE user_id = $1::uuid AND project_id = $2::uuid`,
      [loaded.callerId, projectId]
    )
    const dismissed = new Set(d.rows.map((x) => x.rule_id))
    const advice = all.filter((a) => !dismissed.has(a.id))
    if (loaded.project.isMember) {
      for (const a of advice) {
        if (!shouldRecordShown(`${loaded.callerId}:${projectId}:${a.id}`)) continue
        void recordEvent({ userId: loaded.callerId, type: "advice_shown", objectType: "project", objectId: projectId, payload: { ruleId: a.id, severity: a.severity }, source: "web" })
      }
    }
    res.setHeader("Cache-Control", "no-store")
    res.json({ projectId, advice, dismissedCount: all.length - advice.length })
  } catch (err: any) {
    console.error("GET /api/project-context/:id/advice error:", err)
    res.status(500).json({ error: "Internal Server Error", message: err?.message })
  }
})

router.post("/:projectId/advice/dismiss", async (req: Request, res: Response) => {
  try {
    const projectId = projectIdParam(req)
    if (!projectId) return res.status(400).json({ error: "Mã dự án không hợp lệ" })
    const ruleId = (req.body as { ruleId?: unknown } | undefined)?.ruleId
    if (typeof ruleId !== "string" || !ALL_RULE_IDS.includes(ruleId)) return res.status(400).json({ error: "Mã gợi ý không hợp lệ" })
    const loaded = await loadProject(req, projectId)
    if ("status" in loaded) return res.status(loaded.status).json({ error: loaded.error })
    await query(
      `INSERT INTO ai_portal.project_advice_dismissals (user_id, project_id, rule_id) VALUES ($1::uuid, $2::uuid, $3)
       ON CONFLICT (user_id, project_id, rule_id) DO NOTHING`,
      [loaded.callerId, projectId, ruleId]
    )
    if (loaded.project.isMember) {
      void recordEvent({ userId: loaded.callerId, type: "advice_dismiss", objectType: "project", objectId: projectId, payload: { ruleId }, source: "web" })
    }
    res.json({ ok: true })
  } catch (err: any) {
    console.error("POST /api/project-context/:id/advice/dismiss error:", err)
    res.status(500).json({ error: "Internal Server Error", message: err?.message })
  }
})

export default router
