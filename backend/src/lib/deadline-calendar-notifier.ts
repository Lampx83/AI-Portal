/**
 * Nhắc hạn theo lịch hạn của trường/khoa/đơn vị (ai_portal.deadline_calendar) — tác vụ nền, KHÔNG gửi email.
 *
 * Mỗi giờ kiểm tra một lần, chỉ tạo thông báo từ 07:00 giờ Việt Nam trở đi. Người nhận: người dùng có ÍT NHẤT MỘT dự án
 * (là chủ hoặc thành viên) và hạn áp dụng cho họ (toàn trường, hoặc đơn vị của họ khớp unit_key) còn 0–7 ngày.
 * Mốc nhắc: còn 2–7 ngày → "d7", còn 1 ngày → "d1", hôm nay → "d0". Mỗi (hạn, người, mốc, ngày hạn) tối đa 1 thông báo —
 * khoá payload.dedupe_key + chỉ mục UNIQUE (migration 031) + INSERT … ON CONFLICT DO NOTHING; nhiều bản sao backend dùng khoá advisory.
 *
 * Tắt: app_settings.deadline_calendar_notifications_enabled = 'false' hoặc biến môi trường DEADLINE_CALENDAR_NOTIFY=off.
 * Mẫu theo lifecycle-due-notifier.ts.
 */
import { query, withTransaction } from "./db"
import { getBootstrapEnv } from "./settings"
import { GUEST_USER_ID, SYSTEM_USER_ID } from "./chat/constants"
import { vnNow, NOTIFY_FROM_HOUR_VN } from "./lifecycle-due-notifier"
import {
  daysBetween,
  deadlineApplies,
  deadlineDedupeKey,
  deadlineNoticeText,
  milestoneFor,
  unitKeysOfUser,
  type DeadlineRow,
  type Milestone,
} from "./deadline-calendar"

export const NOTIFICATION_TYPE = "deadline_calendar"
export const NOTIFY_WINDOW_DAYS = 7
const CHECK_INTERVAL_MS = 60 * 60 * 1000
const ADVISORY_LOCK_KEY = 2026113001

export interface CandidateUser {
  id: string
  departmentId: string | null
  departmentName: string | null
  importedUnit: string | null
}

export interface PlannedNotice {
  userId: string
  deadlineId: string
  title: string
  dueDate: string
  linkUrl: string | null
  milestone: Milestone
  days: number
  dedupeKey: string
}

/** Chọn các thông báo cần tạo hôm nay (hàm thuần): mỗi (hạn, người) một mốc theo số ngày còn lại. */
export function planNotices(deadlines: DeadlineRow[], users: CandidateUser[], today: string): PlannedNotice[] {
  const out: PlannedNotice[] = []
  const due = deadlines
    .map((d) => ({ d, days: daysBetween(today, d.due_date) }))
    .filter((x) => x.days >= 0 && x.days <= NOTIFY_WINDOW_DAYS)
  if (due.length === 0) return out
  for (const u of users) {
    const keys = unitKeysOfUser({ departmentId: u.departmentId, departmentName: u.departmentName, importedUnit: u.importedUnit })
    for (const { d, days } of due) {
      if (!deadlineApplies(d, keys)) continue
      const milestone = milestoneFor(days)
      if (!milestone) continue
      out.push({
        userId: u.id,
        deadlineId: d.id,
        title: d.title,
        dueDate: d.due_date,
        linkUrl: d.link_url,
        milestone,
        days,
        dedupeKey: deadlineDedupeKey(d.id, u.id, milestone, d.due_date),
      })
    }
  }
  return out
}

async function isEnabled(): Promise<boolean> {
  const env = getBootstrapEnv("DEADLINE_CALENDAR_NOTIFY", "").trim().toLowerCase()
  if (env === "off" || env === "false" || env === "0") return false
  try {
    const r = await query<{ value: string }>(
      `SELECT value FROM ai_portal.app_settings WHERE key = 'deadline_calendar_notifications_enabled' LIMIT 1`
    )
    const v = String(r.rows[0]?.value ?? "").trim().toLowerCase()
    return !(v === "false" || v === "0" || v === "off")
  } catch {
    return false
  }
}

let ensureIndexPromise: Promise<void> | null = null
/** Lưới an toàn khi migration 031 chưa chạy: chỉ mục UNIQUE chống trùng thông báo. */
function ensureDedupeIndex(): Promise<void> {
  if (!ensureIndexPromise) {
    ensureIndexPromise = query(
      `CREATE UNIQUE INDEX IF NOT EXISTS uq_notifications_deadline_calendar
         ON ai_portal.notifications ((payload->>'dedupe_key')) WHERE type = 'deadline_calendar'`
    )
      .then(() => undefined)
      .catch((e) => {
        ensureIndexPromise = null
        throw e
      })
  }
  return ensureIndexPromise
}

const HAS_PROJECT_SQL = `(
  EXISTS (SELECT 1 FROM ai_portal.projects p WHERE p.user_id = u.id)
  OR EXISTS (SELECT 1 FROM ai_portal.projects p WHERE p.team_members @> to_jsonb(lower(u.email::text)))
)`

type CandidateRow = { id: string; department_id: string | null; department_name: string | null; imported_unit?: string | null }

async function loadCandidates(client: { query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }> }): Promise<CandidateUser[]> {
  const params = [GUEST_USER_ID, SYSTEM_USER_ID]
  let rows: CandidateRow[]
  // user_research_profiles do migration 028 tạo; chưa có thì dùng truy vấn không có đơn vị nhập từ HRM
  // (kiểm tra trước bằng to_regclass: một câu lỗi trong giao dịch sẽ làm hỏng cả giao dịch).
  const reg = await client.query(`SELECT to_regclass('ai_portal.user_research_profiles') IS NOT NULL AS ok`)
  if ((reg.rows[0] as { ok?: boolean } | undefined)?.ok) {
    const r = await client.query(
      `SELECT u.id::text AS id, u.department_id::text AS department_id, d.name AS department_name, urp.imported->>'unit' AS imported_unit
         FROM ai_portal.users u
         LEFT JOIN ai_portal.departments d ON d.id = u.department_id
         LEFT JOIN ai_portal.user_research_profiles urp ON urp.user_id = u.id
        WHERE u.id <> $1::uuid AND u.id <> $2::uuid AND ${HAS_PROJECT_SQL}`,
      params
    )
    rows = r.rows as CandidateRow[]
  } else {
    const r = await client.query(
      `SELECT u.id::text AS id, u.department_id::text AS department_id, d.name AS department_name
         FROM ai_portal.users u
         LEFT JOIN ai_portal.departments d ON d.id = u.department_id
        WHERE u.id <> $1::uuid AND u.id <> $2::uuid AND ${HAS_PROJECT_SQL}`,
      params
    )
    rows = r.rows as CandidateRow[]
  }
  return rows.map((x) => ({ id: x.id, departmentId: x.department_id, departmentName: x.department_name, importedUnit: x.imported_unit ?? null }))
}

/** Chạy một lượt kiểm tra. Trả số thông báo đã tạo (hoặc null nếu bỏ qua). */
export async function runDeadlineCalendarCheck(now: Date = new Date()): Promise<number | null> {
  if (!(await isEnabled())) return null
  const vn = vnNow(now)
  if (vn.hour < NOTIFY_FROM_HOUR_VN) return null
  await ensureDedupeIndex()
  return withTransaction(async (client) => {
    const lock: { rows: { ok: boolean }[] } = await client.query(`SELECT pg_try_advisory_xact_lock($1) AS ok`, [ADVISORY_LOCK_KEY])
    if (!lock.rows[0]?.ok) return null // bản sao backend khác đang chạy

    const dl: { rows: DeadlineRow[] } = await client.query(
      `SELECT id::text AS id, title, description, to_char(due_date, 'YYYY-MM-DD') AS due_date, scope, unit_key, project_type, link_url
         FROM ai_portal.deadline_calendar
        WHERE archived_at IS NULL
          AND due_date >= $1::date AND due_date <= ($1::date + $2::int)`,
      [vn.date, NOTIFY_WINDOW_DAYS]
    )
    if (dl.rows.length === 0) return 0

    const users = await loadCandidates(client)
    const planned = planNotices(dl.rows, users, vn.date)
    if (planned.length === 0) return 0

    // Bỏ qua cặp đã nhắc (một truy vấn thay vì một INSERT mỗi cặp mỗi giờ).
    const done: { rows: { k: string }[] } = await client.query(
      `SELECT payload->>'dedupe_key' AS k FROM ai_portal.notifications
        WHERE type = $1 AND payload->>'deadline_id' = ANY($2::text[])`,
      [NOTIFICATION_TYPE, dl.rows.map((d) => d.id)]
    )
    const already = new Set(done.rows.map((r) => r.k))

    let created = 0
    for (const n of planned) {
      if (already.has(n.dedupeKey)) continue
      const { title, body } = deadlineNoticeText(n.title, n.dueDate, n.days)
      const payload = {
        dedupe_key: n.dedupeKey,
        deadline_id: n.deadlineId,
        milestone: n.milestone,
        due_date: n.dueDate,
        days: n.days,
        link_url: n.linkUrl,
      }
      const ins: { rowCount: number | null } = await client.query(
        `INSERT INTO ai_portal.notifications (user_id, type, title, body, payload)
         VALUES ($1::uuid, $2, $3, $4, $5::jsonb)
         ON CONFLICT ((payload->>'dedupe_key')) WHERE type = 'deadline_calendar' DO NOTHING`,
        [n.userId, NOTIFICATION_TYPE, title, body, JSON.stringify(payload)]
      )
      created += ins.rowCount ?? 0
    }
    if (created > 0) console.log(`[deadline-calendar] đã tạo ${created} thông báo nhắc hạn`)
    return created
  })
}

let timer: ReturnType<typeof setInterval> | null = null

/** Khởi động tác vụ nền (gọi một lần khi server lắng nghe). */
export function startDeadlineCalendarNotifier(): void {
  if (timer) return
  const tick = () => {
    runDeadlineCalendarCheck().catch((e) => console.warn("[deadline-calendar] lỗi:", e?.message ?? e))
  }
  const first = setTimeout(tick, 120_000)
  first.unref?.()
  timer = setInterval(tick, CHECK_INTERVAL_MS)
  timer.unref?.()
}
