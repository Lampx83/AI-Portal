/**
 * Quyền riêng tư và dữ liệu cá nhân (mọi thao tác chỉ trên dữ liệu CỦA CHÍNH người gọi). Mount: /api/privacy
 *
 *   GET  /                 trạng thái: behaviorTracking (mặc định bật), số sự kiện, ngày xác nhận thông báo
 *   PUT  /                 { behaviorTracking?: boolean, acknowledge?: boolean }  → users.settings_json.privacy
 *   GET  /export           tải JSON toàn bộ dữ liệu cá nhân của mình (hồ sơ, sự kiện, sở thích, bài đã lưu, nhánh thử nghiệm)
 *   POST /reset-behavior   đặt lại: đánh dấu xoá toàn bộ sự kiện + sở thích suy luận chưa xác nhận (xoá mềm, không xoá cứng)
 */
import { Router, Request, Response } from "express"
import { query } from "../lib/db"
import { getCaller } from "../lib/chat/access"
import { isSharedUserId } from "../lib/events/record"
import { allowRate } from "../lib/events/rate"

const router = Router()
export const EXPORT_EVENT_LIMIT = 50_000

async function requireUser(req: Request, res: Response): Promise<string | null> {
  const caller = await getCaller(req)
  if (!caller.id || isSharedUserId(caller.id)) {
    res.status(401).json({ error: "Cần đăng nhập" })
    return null
  }
  return caller.id
}

function fail(res: Response, where: string, e: unknown) {
  console.error(`[privacy] ${where}:`, (e as Error)?.message || e)
  res.status(500).json({ error: "Internal Server Error" })
}

router.get("/", async (req, res) => {
  try {
    const uid = await requireUser(req, res)
    if (!uid) return
    const u = await query(
      `SELECT settings_json->'privacy'->>'behaviorTracking' AS bt, settings_json->'privacy'->>'consentAckAt' AS ack
         FROM ai_portal.users WHERE id = $1::uuid LIMIT 1`,
      [uid]
    )
    const c = await query<{ n: string }>(
      `SELECT count(*)::text AS n FROM ai_portal.user_events WHERE user_id = $1::uuid AND deleted_at IS NULL`,
      [uid]
    )
    res.json({
      behaviorTracking: (u.rows[0]?.bt ?? "true") !== "false",
      eventCount: Number(c.rows[0]?.n ?? 0),
      consentAckAt: u.rows[0]?.ack ?? null,
    })
  } catch (e) {
    fail(res, "GET /", e)
  }
})

router.put("/", async (req, res) => {
  try {
    const uid = await requireUser(req, res)
    if (!uid) return
    const b = (req.body ?? {}) as Record<string, unknown>
    const patch: Record<string, unknown> = {}
    if (b.behaviorTracking !== undefined) {
      if (typeof b.behaviorTracking !== "boolean") return res.status(400).json({ error: "behaviorTracking phải là true/false" })
      patch.behaviorTracking = b.behaviorTracking
    }
    if (b.acknowledge === true || b.behaviorTracking !== undefined) patch.consentAckAt = new Date().toISOString()
    if (!Object.keys(patch).length) return res.status(400).json({ error: "Không có gì để cập nhật" })
    const r = await query(
      `UPDATE ai_portal.users
          SET settings_json = jsonb_set(
                COALESCE(settings_json, '{}'::jsonb), '{privacy}',
                (CASE WHEN jsonb_typeof(settings_json->'privacy') = 'object' THEN settings_json->'privacy' ELSE '{}'::jsonb END) || $2::jsonb,
                true),
              updated_at = now()
        WHERE id = $1::uuid
        RETURNING settings_json->'privacy'->>'behaviorTracking' AS bt, settings_json->'privacy'->>'consentAckAt' AS ack`,
      [uid, JSON.stringify(patch)]
    )
    if (!r.rows[0]) return res.status(404).json({ error: "Không tìm thấy tài khoản" })
    res.json({ behaviorTracking: (r.rows[0].bt ?? "true") !== "false", consentAckAt: r.rows[0].ack ?? null })
  } catch (e) {
    fail(res, "PUT /", e)
  }
})

router.get("/export", async (req, res) => {
  try {
    const uid = await requireUser(req, res)
    if (!uid) return
    if (!allowRate(`privacy-export:${uid}`, 5, 10 * 60_000)) return res.status(429).json({ error: "Xuất quá nhiều lần, thử lại sau ít phút" })
    const [acct, events, interests, saved, arms] = await Promise.all([
      query(`SELECT id, email, display_name, full_name, position, academic_title, academic_degree, intro, direction, created_at FROM ai_portal.users WHERE id = $1::uuid`, [uid]),
      query(
        `SELECT type, object_type, object_id, payload, arm, session_key, source, created_at
           FROM ai_portal.user_events WHERE user_id = $1::uuid AND deleted_at IS NULL
          ORDER BY created_at DESC LIMIT $2`,
        [uid, EXPORT_EVENT_LIMIT]
      ),
      query(
        `SELECT topic_key, label, weight, source, status, evidence, created_at, updated_at
           FROM ai_portal.user_interests WHERE user_id = $1::uuid AND deleted_at IS NULL ORDER BY weight DESC`,
        [uid]
      ),
      query(
        `SELECT paper_key, doi, title, authors, year, venue, url, oa_url, abstract, source, project_id, note, tags, created_at
           FROM ai_portal.saved_papers WHERE user_id = $1::uuid AND deleted_at IS NULL ORDER BY created_at DESC`,
        [uid]
      ),
      query(`SELECT experiment, arm, assigned_at FROM ai_portal.experiment_assignments WHERE user_id = $1::uuid`, [uid]),
    ])
    // Bảng do mảng P tạo: có thể chưa tồn tại → bọc try/catch.
    let researchProfile: unknown = null
    try {
      const p = await query(
        `SELECT imported, imported_source, imported_at, declared, declared_updated_at FROM ai_portal.user_research_profiles WHERE user_id = $1::uuid`,
        [uid]
      )
      researchProfile = p.rows[0] ?? null
    } catch {
      researchProfile = null
    }
    const stamp = new Date().toISOString()
    res.setHeader("Content-Type", "application/json; charset=utf-8")
    res.setHeader("Content-Disposition", `attachment; filename="du-lieu-ca-nhan-${stamp.slice(0, 10)}.json"`)
    res.setHeader("Cache-Control", "no-store")
    res.send(
      JSON.stringify(
        {
          exportedAt: stamp,
          note: "Dữ liệu cá nhân của chính bạn trên hệ thống. Sự kiện đã đặt lại không được liệt kê.",
          account: acct.rows[0] ?? null,
          researchProfile,
          events: events.rows,
          eventsTruncated: events.rows.length >= EXPORT_EVENT_LIMIT,
          interests: interests.rows,
          savedPapers: saved.rows,
          experimentAssignments: arms.rows,
        },
        null,
        2
      )
    )
  } catch (e) {
    fail(res, "GET /export", e)
  }
})

router.post("/reset-behavior", async (req, res) => {
  try {
    const uid = await requireUser(req, res)
    if (!uid) return
    const ev = await query(
      `UPDATE ai_portal.user_events SET deleted_at = now() WHERE user_id = $1::uuid AND deleted_at IS NULL`,
      [uid]
    )
    // Chỉ sở thích hệ thống suy luận và chưa được xác nhận. Giữ: dòng người dùng đã xác nhận/tự khai, và dấu «đã bỏ» (để không đề xuất lại).
    const it = await query(
      `UPDATE ai_portal.user_interests SET deleted_at = now(), updated_at = now()
        WHERE user_id = $1::uuid AND source = 'inferred' AND status = 'active' AND deleted_at IS NULL`,
      [uid]
    )
    res.json({ eventsReset: ev.rowCount ?? 0, interestsReset: it.rowCount ?? 0 })
  } catch (e) {
    fail(res, "POST /reset-behavior", e)
  }
})

export default router
