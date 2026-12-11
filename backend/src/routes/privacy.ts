/**
 * Quyền riêng tư và dữ liệu cá nhân (mọi thao tác chỉ trên dữ liệu CỦA CHÍNH người gọi). Mount: /api/privacy
 *
 *   GET  /                 trạng thái: behaviorTracking (mặc định bật), số sự kiện, ngày xác nhận thông báo
 *   PUT  /                 { behaviorTracking?: boolean, acknowledge?: boolean }  → users.settings_json.privacy
 *   GET  /levels            bốn mức dữ liệu cá nhân: công tắc và những gì hệ thống đang có của mình
 *   PUT  /levels            { level, enabled }  bật/tắt dùng một mức để cá nhân hoá (mức hành vi = công tắc theo dõi)
 *   GET  /export           tải JSON toàn bộ dữ liệu cá nhân của mình (hồ sơ, sự kiện, sở thích, bài đã lưu, nhánh thử nghiệm)
 *   POST /reset-behavior   đặt lại: đánh dấu xoá toàn bộ sự kiện + sở thích suy luận chưa xác nhận (xoá mềm, không xoá cứng)
 */
import { Router, Request, Response } from "express"
import { query } from "../lib/db"
import { getCaller } from "../lib/chat/access"
import { isSharedUserId } from "../lib/events/record"
import { allowRate } from "../lib/events/rate"
import { describeDeclared, describeIdentity, isLevelId, levelSwitches, summarizeBehaviour, LEVEL_IDS, type LevelItem } from "../lib/personalization/levels"
import { getResearchProfile } from "../lib/profile"
import { computeCurrentStage, normalizeLifecycle, LIFECYCLE_STAGES } from "../lib/project-lifecycle"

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

async function readSwitches(uid: string) {
  const r = await query<{ settings_json: unknown }>(`SELECT settings_json FROM ai_portal.users WHERE id = $1::uuid LIMIT 1`, [uid])
  return levelSwitches(r.rows[0]?.settings_json)
}

router.get("/levels", async (req, res) => {
  try {
    const uid = await requireUser(req, res)
    if (!uid) return
    const switches = await readSwitches(uid)
    const [profile, interests, behaviour, saved, projects] = await Promise.all([
      getResearchProfile(uid).catch(() => null),
      query<{ n: string }>(
        `SELECT count(*)::text AS n FROM ai_portal.user_interests
          WHERE user_id = $1::uuid AND deleted_at IS NULL AND (source = 'declared' OR status = 'confirmed') AND status <> 'rejected'`,
        [uid]
      ),
      query<{ type: string; n: string; seconds: string | null }>(
        `SELECT type, count(*)::text AS n,
                sum(CASE WHEN type = 'read_time' AND payload->>'seconds' ~ '^[0-9]{1,5}$' THEN (payload->>'seconds')::int END)::text AS seconds
           FROM ai_portal.user_events
          WHERE user_id = $1::uuid AND deleted_at IS NULL AND created_at > now() - interval '180 days'
          GROUP BY type`,
        [uid]
      ),
      query<{ n: string }>(`SELECT count(*)::text AS n FROM ai_portal.saved_papers WHERE user_id = $1::uuid AND deleted_at IS NULL`, [uid]),
      query<{ name: string; lifecycle: unknown; research_context: any }>(
        `SELECT p.name, p.lifecycle, p.research_context FROM ai_portal.projects p, ai_portal.users u
          WHERE u.id = $1::uuid AND (p.user_id = u.id OR (jsonb_typeof(to_jsonb(p.team_members)) = 'array' AND to_jsonb(p.team_members) ? lower(u.email)))
          ORDER BY p.updated_at DESC LIMIT 50`,
        [uid]
      ),
    ])

    const profileItems: LevelItem[] = describeDeclared(profile?.declared ?? {}, profile?.autoFields)
    const nInterests = Number(interests.rows[0]?.n ?? 0)
    if (nInterests) profileItems.push({ key: "confirmedInterests", labelVi: "Chủ đề tự thêm hoặc đã xác nhận", labelEn: "Topics you added or confirmed", value: String(nInterests) })

    const projectItems: LevelItem[] = projects.rows.slice(0, 6).map((p, i) => {
      const lc = p.lifecycle ? normalizeLifecycle(p.lifecycle) : null
      const stage = lc ? LIFECYCLE_STAGES[computeCurrentStage(lc.stages)]?.name : undefined
      const due = lc?.stages.filter((s) => s.dueDate && s.status !== "done").length ?? 0
      const rc = p.research_context ?? {}
      const parts = [stage ? `Giai đoạn ${stage}` : "Chưa khai giai đoạn", rc.researchQuestion ? "có câu hỏi nghiên cứu" : "chưa có câu hỏi nghiên cứu", due ? `${due} hạn đang chờ` : ""]
      const partsEn = [stage ? `Stage: ${LIFECYCLE_STAGES[computeCurrentStage(lc!.stages)]?.id}` : "No stage set", rc.researchQuestion ? "has a research question" : "no research question", due ? `${due} open deadlines` : ""]
      return { key: `project${i}`, labelVi: p.name, labelEn: p.name, value: parts.filter(Boolean).join(" · "), valueEn: partsEn.filter(Boolean).join(" · ") }
    })

    const items: Record<(typeof LEVEL_IDS)[number], LevelItem[]> = {
      identity: profile ? describeIdentity(profile) : [],
      profile: profileItems,
      behaviour: summarizeBehaviour(
        behaviour.rows.map((r) => ({ type: r.type, n: Number(r.n), seconds: Number(r.seconds ?? 0) })),
        Number(saved.rows[0]?.n ?? 0)
      ),
      project: projectItems,
    }
    res.json({ levels: LEVEL_IDS.map((id) => ({ id, enabled: switches[id], items: items[id] })), completeness: profile?.completeness?.percent ?? 0 })
  } catch (e) {
    fail(res, "GET /levels", e)
  }
})

router.put("/levels", async (req, res) => {
  try {
    const uid = await requireUser(req, res)
    if (!uid) return
    const { level, enabled } = (req.body ?? {}) as Record<string, unknown>
    if (!isLevelId(level) || typeof enabled !== "boolean") return res.status(400).json({ error: "Cần level hợp lệ và enabled true/false" })
    // Mức hành vi dùng chung công tắc theo dõi; các mức khác nằm ở settings_json.personalization.levels.
    const sql =
      level === "behaviour"
        ? `UPDATE ai_portal.users SET updated_at = now(), settings_json = jsonb_set(
             COALESCE(settings_json, '{}'::jsonb), '{privacy}',
             (CASE WHEN jsonb_typeof(settings_json->'privacy') = 'object' THEN settings_json->'privacy' ELSE '{}'::jsonb END)
               || jsonb_build_object('behaviorTracking', $2::boolean, 'consentAckAt', to_jsonb(now())), true)
           WHERE id = $1::uuid RETURNING settings_json`
        : `UPDATE ai_portal.users SET updated_at = now(), settings_json = jsonb_set(
             COALESCE(settings_json, '{}'::jsonb), '{personalization}',
             COALESCE(settings_json->'personalization', '{}'::jsonb) || jsonb_build_object('levels',
               COALESCE(settings_json->'personalization'->'levels', '{}'::jsonb) || jsonb_build_object($3::text, $2::boolean)), true)
           WHERE id = $1::uuid RETURNING settings_json`
    const r = await query<{ settings_json: unknown }>(sql, level === "behaviour" ? [uid, enabled] : [uid, enabled, level])
    if (!r.rows[0]) return res.status(404).json({ error: "Không tìm thấy tài khoản" })
    res.json({ levels: levelSwitches(r.rows[0].settings_json) })
  } catch (e) {
    fail(res, "PUT /levels", e)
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
