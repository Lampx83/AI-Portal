/**
 * /api/deadlines — lịch hạn áp dụng cho người dùng hiện tại.
 *
 *   GET /mine?pastDays=0..60&projectType=...  → { today, deadlines: [{ id, title, description, dueDate, daysLeft, scope, unitLabel?, projectType, linkUrl }] }
 *
 * Áp dụng = hạn toàn trường + hạn của đơn vị người dùng (users.department_id → tên đơn vị; và đơn vị nhập từ hồ sơ nghiên cứu
 * user_research_profiles.imported.unit nếu có). Mỗi người chỉ thấy hạn áp dụng cho mình; không lộ danh sách người.
 * Sắp theo ngày hạn; daysLeft âm = đã quá hạn (chỉ trả khi pastDays > 0).
 */
import { Router, Request, Response } from "express"
import { query } from "../lib/db"
import { getCaller } from "../lib/chat/access"
import { GUEST_USER_ID } from "../lib/chat/constants"
import { vnNow } from "../lib/lifecycle-due-notifier"
import { daysBetween, deadlineApplies, unitKeysOfUser, type DeadlineRow } from "../lib/deadline-calendar"

const router = Router()

router.get("/mine", async (req: Request, res: Response) => {
  try {
    const caller = await getCaller(req)
    if (!caller.id) return res.status(401).json({ error: "Chưa đăng nhập" })
    if (caller.id === GUEST_USER_ID) return res.json({ today: vnNow().date, deadlines: [] })
    const today = vnNow().date
    const pastDays = Math.min(Math.max(parseInt(String(req.query.pastDays ?? "0"), 10) || 0, 0), 60)
    const projectType = typeof req.query.projectType === "string" && req.query.projectType.trim() ? req.query.projectType.trim().slice(0, 60) : null

    const u = await query<{ department_id: string | null; department_name: string | null }>(
      `SELECT u.department_id::text AS department_id, d.name AS department_name
         FROM ai_portal.users u LEFT JOIN ai_portal.departments d ON d.id = u.department_id
        WHERE u.id = $1::uuid`,
      [caller.id]
    )
    let importedUnit: string | null = null
    try {
      // Bảng do migration 028 tạo; chưa có thì bỏ qua.
      const p = await query<{ unit: string | null }>(`SELECT imported->>'unit' AS unit FROM ai_portal.user_research_profiles WHERE user_id = $1::uuid`, [caller.id])
      importedUnit = p.rows[0]?.unit ?? null
    } catch {
      /* chưa có bảng hồ sơ nghiên cứu */
    }
    const keys = unitKeysOfUser({ departmentId: u.rows[0]?.department_id, departmentName: u.rows[0]?.department_name, importedUnit })

    const r = await query<DeadlineRow>(
      `SELECT id::text AS id, title, description, to_char(due_date, 'YYYY-MM-DD') AS due_date, scope, unit_key, project_type, link_url
         FROM ai_portal.deadline_calendar
        WHERE archived_at IS NULL AND due_date >= ($1::date - $2::int)
          AND ($3::text IS NULL OR project_type IS NULL OR project_type = $3::text)
        ORDER BY due_date ASC, created_at ASC
        LIMIT 500`,
      [today, pastDays, projectType]
    )
    const deadlines = r.rows
      .filter((d) => deadlineApplies(d, keys))
      .slice(0, 200)
      .map((d) => ({
        id: d.id,
        title: d.title,
        description: d.description,
        dueDate: d.due_date,
        daysLeft: daysBetween(today, d.due_date),
        scope: d.scope,
        // Tên đơn vị chỉ để hiển thị nhãn «Khoa …»; không phải id.
        unitLabel: d.scope === "school" ? null : d.unit_key && !/^[0-9a-f-]{36}$/i.test(d.unit_key) ? d.unit_key : u.rows[0]?.department_name ?? null,
        projectType: d.project_type,
        linkUrl: d.link_url,
      }))
    res.json({ today, deadlines })
  } catch (err: any) {
    console.error("GET /api/deadlines/mine error:", err)
    res.status(500).json({ error: "Internal Server Error", message: err?.message })
  }
})

export default router
