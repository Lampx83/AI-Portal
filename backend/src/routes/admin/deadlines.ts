/**
 * /api/admin/deadlines — quản trị lịch hạn theo trường/khoa/đơn vị (bảng deadline_calendar).
 * Chỉ quản trị viên. Không xoá cứng: «lưu trữ» = đặt archived_at (khôi phục được).
 *
 *   GET    /                  ?includeArchived=1&from=YYYY-MM-DD&limit=  → { deadlines: [...] }
 *   POST   /                  body { title, description?, due_date, scope, unit_key?, project_type?, link_url? } → 201 { deadline }
 *   PATCH  /:id               sửa từng phần → { deadline }
 *   POST   /:id/archive       lưu trữ → { deadline }
 *   POST   /:id/restore       bỏ lưu trữ → { deadline }
 */
import { Router, Request, Response } from "express"
import { query } from "../../lib/db"
import { adminOnly } from "./middleware"
import { getCaller } from "../../lib/chat/access"
import { DeadlineValidationError, isValidIsoDate, parseDeadlineInput, type DeadlineScope } from "../../lib/deadline-calendar"

const router = Router()

const COLS = `id::text AS id, title, description, to_char(due_date, 'YYYY-MM-DD') AS due_date, scope, unit_key, project_type, link_url,
              created_by::text AS created_by, created_at, updated_at, archived_at`
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function idParam(req: Request): string | null {
  const v = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id
  return typeof v === "string" && UUID_RE.test(v) ? v : null
}

router.get("/", adminOnly, async (req: Request, res: Response) => {
  try {
    const includeArchived = req.query.includeArchived === "1" || req.query.includeArchived === "true"
    const from = typeof req.query.from === "string" && isValidIsoDate(req.query.from) ? req.query.from : null
    const limit = Math.min(Math.max(parseInt(String(req.query.limit ?? "300"), 10) || 300, 1), 1000)
    const r = await query(
      `SELECT ${COLS} FROM ai_portal.deadline_calendar
        WHERE ($1::boolean OR archived_at IS NULL) AND ($2::date IS NULL OR due_date >= $2::date)
        ORDER BY due_date ASC, created_at ASC LIMIT $3`,
      [includeArchived, from, limit]
    )
    res.json({ deadlines: r.rows })
  } catch (err: any) {
    console.error("GET /api/admin/deadlines error:", err)
    res.status(500).json({ error: "Internal Server Error", message: err?.message })
  }
})

router.post("/", adminOnly, async (req: Request, res: Response) => {
  try {
    const v = parseDeadlineInput(req.body, false)
    const caller = await getCaller(req)
    const r = await query(
      `INSERT INTO ai_portal.deadline_calendar (title, description, due_date, scope, unit_key, project_type, link_url, created_by)
       VALUES ($1, $2, $3::date, $4, $5, $6, $7, $8::uuid)
       RETURNING ${COLS}`,
      [v.title, v.description ?? null, v.due_date, v.scope, v.scope === "school" ? null : v.unit_key ?? null, v.project_type ?? null, v.link_url ?? null, caller.id]
    )
    res.status(201).json({ deadline: r.rows[0] })
  } catch (err: any) {
    if (err instanceof DeadlineValidationError) return res.status(400).json({ error: err.message })
    console.error("POST /api/admin/deadlines error:", err)
    res.status(500).json({ error: "Internal Server Error", message: err?.message })
  }
})

router.patch("/:id", adminOnly, async (req: Request, res: Response) => {
  try {
    const id = idParam(req)
    if (!id) return res.status(400).json({ error: "Mã không hợp lệ" })
    const cur = await query<{ scope: DeadlineScope; unit_key: string | null }>(`SELECT scope, unit_key FROM ai_portal.deadline_calendar WHERE id = $1::uuid`, [id])
    if (!cur.rows[0]) return res.status(404).json({ error: "Không tìm thấy hạn" })
    const v = parseDeadlineInput(req.body, true, cur.rows[0])
    const sets: string[] = ["updated_at = now()"]
    const vals: unknown[] = []
    const add = (col: string, val: unknown, cast = "") => {
      vals.push(val)
      sets.push(`${col} = $${vals.length}${cast}`)
    }
    if (v.title !== undefined) add("title", v.title)
    if (v.description !== undefined) add("description", v.description)
    if (v.due_date !== undefined) add("due_date", v.due_date, "::date")
    if (v.scope !== undefined) add("scope", v.scope)
    if (v.unit_key !== undefined) add("unit_key", v.unit_key)
    if (v.project_type !== undefined) add("project_type", v.project_type)
    if (v.link_url !== undefined) add("link_url", v.link_url)
    if (sets.length === 1) return res.status(400).json({ error: "Không có trường nào để cập nhật" })
    vals.push(id)
    const r = await query(`UPDATE ai_portal.deadline_calendar SET ${sets.join(", ")} WHERE id = $${vals.length}::uuid RETURNING ${COLS}`, vals)
    res.json({ deadline: r.rows[0] })
  } catch (err: any) {
    if (err instanceof DeadlineValidationError) return res.status(400).json({ error: err.message })
    console.error("PATCH /api/admin/deadlines error:", err)
    res.status(500).json({ error: "Internal Server Error", message: err?.message })
  }
})

async function setArchived(req: Request, res: Response, archived: boolean) {
  try {
    const id = idParam(req)
    if (!id) return res.status(400).json({ error: "Mã không hợp lệ" })
    const r = await query(
      `UPDATE ai_portal.deadline_calendar SET archived_at = ${archived ? "COALESCE(archived_at, now())" : "NULL"}, updated_at = now()
        WHERE id = $1::uuid RETURNING ${COLS}`,
      [id]
    )
    if (!r.rows[0]) return res.status(404).json({ error: "Không tìm thấy hạn" })
    res.json({ deadline: r.rows[0] })
  } catch (err: any) {
    console.error("POST /api/admin/deadlines archive error:", err)
    res.status(500).json({ error: "Internal Server Error", message: err?.message })
  }
}
router.post("/:id/archive", adminOnly, (req, res) => void setArchived(req, res, true))
router.post("/:id/restore", adminOnly, (req, res) => void setArchived(req, res, false))

export default router
