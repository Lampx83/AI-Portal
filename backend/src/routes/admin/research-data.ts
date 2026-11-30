/**
 * Dữ liệu nghiên cứu cho Admin (mọi đường qua adminOnly). Mount: /api/admin/research-data
 *
 *   GET /summary?days=30 | ?from=YYYY-MM-DD&to=YYYY-MM-DD   đếm sự kiện theo loại/ngày/nhánh, tỷ lệ 👍 theo nhánh, cấu hình thử nghiệm
 *   GET /export.csv?from=&to=&includeQueries=1               xuất ẨN DANH (user_id băm HMAC; không email/tên); câu truy vấn chỉ khi includeQueries=1
 *   PUT /experiment  { enabled?: boolean, ratio?: number }   bật/tắt thử nghiệm; ratio = tỷ lệ vào nhánh ĐỐI CHỨNG (0..1)
 *
 * Sự kiện người dùng đã «đặt lại» (deleted_at) không được đếm hay xuất.
 */
import { Router, Request, Response } from "express"
import crypto from "crypto"
import { adminOnly } from "./middleware"
import { query } from "../../lib/db"
import { getSetting } from "../../lib/settings"
import { DEFAULT_EXPERIMENT, getExperimentConfig, readAppSetting, setExperimentConfig } from "../../lib/experiments"

const router = Router()
router.use(adminOnly)

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const MAX_RANGE_DAYS = 400
const PAGE = 5000
const MAX_ROWS = 1_000_000

function fail(res: Response, where: string, e: unknown) {
  console.error(`[admin/research-data] ${where}:`, (e as Error)?.message || e)
  res.status(500).json({ error: "Internal Server Error" })
}

/** Khoảng ngày [from, to] theo giờ Việt Nam; mặc định `days` ngày gần nhất. */
export function resolveRange(q: Record<string, unknown>, now: Date = new Date()): { from: string; to: string } | { error: string } {
  const vn = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(d)
  const today = vn(now)
  const f = typeof q.from === "string" ? q.from : ""
  const t = typeof q.to === "string" ? q.to : ""
  if (f || t) {
    if (!DATE_RE.test(f) || !DATE_RE.test(t)) return { error: "from/to phải dạng YYYY-MM-DD" }
    const days = (Date.parse(`${t}T00:00:00Z`) - Date.parse(`${f}T00:00:00Z`)) / 86_400_000
    if (!(days >= 0) || days > MAX_RANGE_DAYS) return { error: `Khoảng ngày không hợp lệ (tối đa ${MAX_RANGE_DAYS} ngày)` }
    return { from: f, to: t }
  }
  const days = Math.max(1, Math.min(MAX_RANGE_DAYS, Number(q.days) || 30))
  const from = vn(new Date(now.getTime() - (days - 1) * 86_400_000))
  return { from, to: today }
}

// Mốc [from 00:00, to+1 00:00) theo giờ Việt Nam (UTC+7, không có DST).
const RANGE_SQL = `created_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')
                   AND created_at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')`

router.get("/summary", async (req: Request, res: Response) => {
  try {
    const rg = resolveRange(req.query as Record<string, unknown>)
    if ("error" in rg) return res.status(400).json(rg)
    const p = [rg.from, rg.to]
    const num = `CASE WHEN payload->>'value' ~ '^-?[0-9]+(\\.[0-9]+)?$' THEN (payload->>'value')::numeric END`
    const [cfg, totals, byType, byDay, byArm, assign] = await Promise.all([
      getExperimentConfig(),
      query(`SELECT count(*)::int AS events, count(DISTINCT user_id)::int AS users FROM ai_portal.user_events WHERE deleted_at IS NULL AND ${RANGE_SQL}`, p),
      query(
        `SELECT type, count(*)::int AS events, count(DISTINCT user_id)::int AS users
           FROM ai_portal.user_events WHERE deleted_at IS NULL AND ${RANGE_SQL} GROUP BY type ORDER BY events DESC`,
        p
      ),
      query(
        `SELECT to_char(created_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD') AS day, count(*)::int AS events, count(DISTINCT user_id)::int AS users
           FROM ai_portal.user_events WHERE deleted_at IS NULL AND ${RANGE_SQL} GROUP BY 1 ORDER BY 1`,
        p
      ),
      query(
        `SELECT COALESCE(arm, 'none') AS arm,
                count(*)::int AS events,
                count(DISTINCT user_id)::int AS users,
                count(*) FILTER (WHERE type = 'search')::int AS searches,
                count(*) FILTER (WHERE type = 'paper_feedback' AND (${num}) > 0)::int AS likes,
                count(*) FILTER (WHERE type = 'paper_feedback' AND (${num}) < 0)::int AS dislikes,
                count(*) FILTER (WHERE type = 'paper_save')::int AS saves,
                count(*) FILTER (WHERE type IN ('paper_open','paper_view'))::int AS opens
           FROM ai_portal.user_events WHERE deleted_at IS NULL AND ${RANGE_SQL} GROUP BY 1 ORDER BY 1`,
        p
      ),
      query(`SELECT arm, count(*)::int AS users FROM ai_portal.experiment_assignments WHERE experiment = $1 GROUP BY arm ORDER BY arm`, [DEFAULT_EXPERIMENT]),
    ])
    const byArmOut = byArm.rows.map((r: any) => {
      const rated = r.likes + r.dislikes
      return { ...r, ratedCount: rated, likeRate: rated > 0 ? Math.round((r.likes / rated) * 1000) / 1000 : null }
    })
    res.json({
      range: rg,
      experiment: { key: DEFAULT_EXPERIMENT, enabled: cfg.enabled, ratio: cfg.controlRatio, assignments: assign.rows },
      totals: totals.rows[0],
      byType: byType.rows,
      byDay: byDay.rows,
      byArm: byArmOut,
    })
  } catch (e) {
    fail(res, "GET /summary", e)
  }
})

/** Khoá HMAC để băm danh tính khi xuất: setting RESEARCH_EXPORT_SALT, nếu trống thì dẫn xuất từ NEXTAUTH_SECRET. null nếu không có gì. */
export async function getExportKey(): Promise<Buffer | null> {
  const explicit = getSetting("RESEARCH_EXPORT_SALT") || (await readAppSetting("RESEARCH_EXPORT_SALT"))
  if (explicit) return crypto.createHash("sha256").update(`research-export:v1:${explicit}`).digest()
  const secret = getSetting("NEXTAUTH_SECRET")
  if (secret) return crypto.createHmac("sha256", secret).update("research-export:v1").digest()
  return null
}

export function anonId(key: Buffer, scope: string, value: string): string {
  return crypto.createHmac("sha256", key).update(`${scope}:${value.toLowerCase()}`).digest("hex").slice(0, 24)
}

/** Ô CSV: số giữ nguyên; chuỗi được bọc dấu nháy kép khi cần và chống «CSV injection» (=,+,-,@ ở đầu). */
export function csvCell(v: unknown): string {
  if (v === null || v === undefined) return ""
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : ""
  if (typeof v === "boolean") return v ? "true" : "false"
  let s = String(v).replace(/\r?\n|\r/g, " ")
  if (/^[=+\-@\t]/.test(s)) s = `'${s}`
  return /[",;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

const CSV_HEADER = ["event_id", "anon_user", "type", "object_type", "object_id", "arm", "source", "anon_session", "created_at", "stage", "value", "rank", "result_count", "seconds", "experiment"]

function numOrNull(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN
  return Number.isFinite(n) ? n : null
}

/** Một dòng CSV ẩn danh từ bản ghi sự kiện (hàm thuần, có test). */
export function eventToCsvRow(
  r: { id: string | number; user_id: string; type: string; object_type: string | null; object_id: string | null; arm: string | null; source: string | null; session_key: string | null; created_at: Date | string; payload: any },
  key: Buffer,
  includeQueries: boolean
): string {
  const p = r.payload && typeof r.payload === "object" ? r.payload : {}
  // Chỉ giữ object_id khi là bài báo/công cụ (khoá công khai); id khác (dự án, chủ đề…) có thể định danh → bỏ.
  const keepObj = r.object_type === "paper" || r.object_type === "tool"
  const cells: unknown[] = [
    r.id,
    anonId(key, "user", r.user_id),
    r.type,
    r.object_type,
    keepObj ? r.object_id : null,
    r.arm,
    r.source,
    r.session_key ? anonId(key, "session", r.session_key) : null,
    r.created_at instanceof Date ? r.created_at.toISOString() : r.created_at,
    typeof p.stage === "string" ? p.stage.slice(0, 20) : null,
    numOrNull(p.value),
    numOrNull(p.rank),
    numOrNull(p.resultCount),
    numOrNull(p.seconds),
    typeof p.experiment === "string" ? p.experiment.slice(0, 60) : null,
  ]
  if (includeQueries) cells.push(typeof p.query === "string" ? p.query.slice(0, 300) : null)
  return cells.map(csvCell).join(",")
}

router.get("/export.csv", async (req: Request, res: Response) => {
  try {
    const rg = resolveRange(req.query as Record<string, unknown>)
    if ("error" in rg) return res.status(400).json(rg)
    const key = await getExportKey()
    if (!key) return res.status(500).json({ error: "Chưa cấu hình RESEARCH_EXPORT_SALT (hoặc NEXTAUTH_SECRET) để băm danh tính" })
    const includeQueries = req.query.includeQueries === "1"
    res.setHeader("Content-Type", "text/csv; charset=utf-8")
    res.setHeader("Content-Disposition", `attachment; filename="su-kien-an-danh-${rg.from}_${rg.to}.csv"`)
    res.setHeader("Cache-Control", "no-store")
    res.write("﻿" + [...CSV_HEADER, ...(includeQueries ? ["query"] : [])].join(",") + "\n")
    let last = "0"
    let total = 0
    for (;;) {
      const r = await query(
        `SELECT id::text AS id, user_id::text AS user_id, type, object_type, object_id, arm, source, session_key, created_at, payload
           FROM ai_portal.user_events
          WHERE deleted_at IS NULL AND ${RANGE_SQL} AND id > $3::bigint
          ORDER BY id LIMIT ${PAGE}`,
        [rg.from, rg.to, last]
      )
      if (!r.rows.length) break
      res.write(r.rows.map((row: any) => eventToCsvRow(row, key, includeQueries)).join("\n") + "\n")
      total += r.rows.length
      last = r.rows[r.rows.length - 1].id
      if (r.rows.length < PAGE || total >= MAX_ROWS) break
    }
    console.log(`[admin/research-data] xuất ${total} sự kiện ẩn danh (includeQueries=${includeQueries})`)
    res.end()
  } catch (e) {
    console.error("[admin/research-data] export lỗi:", (e as Error)?.message || e)
    if (!res.headersSent) res.status(500).json({ error: "Internal Server Error" })
    else res.end()
  }
})

router.put("/experiment", async (req: Request, res: Response) => {
  try {
    const b = (req.body ?? {}) as Record<string, unknown>
    const patch: { enabled?: boolean; controlRatio?: number } = {}
    if (b.enabled !== undefined) {
      if (typeof b.enabled !== "boolean") return res.status(400).json({ error: "enabled phải là true/false" })
      patch.enabled = b.enabled
    }
    if (b.ratio !== undefined) {
      const n = Number(b.ratio)
      if (!Number.isFinite(n) || n < 0 || n > 1) return res.status(400).json({ error: "ratio phải trong [0, 1]" })
      patch.controlRatio = n
    }
    if (!Object.keys(patch).length) return res.status(400).json({ error: "Không có gì để cập nhật" })
    const cfg = await setExperimentConfig(patch)
    res.json({ key: DEFAULT_EXPERIMENT, enabled: cfg.enabled, ratio: cfg.controlRatio })
  } catch (e) {
    fail(res, "PUT /experiment", e)
  }
})

export default router
