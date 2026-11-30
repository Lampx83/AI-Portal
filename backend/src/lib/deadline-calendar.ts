/**
 * Lịch hạn nghiên cứu theo trường/khoa/đơn vị (bảng ai_portal.deadline_calendar) — phần HÀM THUẦN dùng chung cho
 * routes/deadlines.ts, routes/admin/deadlines.ts và lib/deadline-calendar-notifier.ts.
 *
 * Quy ước so khớp đơn vị: unit_key (id đơn vị hoặc tên) và đơn vị của người dùng (departments.name, user_research_profiles.imported.unit)
 * đều được chuẩn hoá (bỏ dấu, chữ thường, chỉ giữ chữ-số, gộp khoảng trắng) rồi so bằng nhau — KHÔNG so khớp một phần/đoán.
 */

export type DeadlineScope = "school" | "faculty" | "department"
export const DEADLINE_SCOPES: readonly DeadlineScope[] = ["school", "faculty", "department"]

export class DeadlineValidationError extends Error {}

export interface DeadlineRow {
  id: string
  title: string
  description: string | null
  /** YYYY-MM-DD */
  due_date: string
  scope: DeadlineScope
  unit_key: string | null
  project_type: string | null
  link_url: string | null
}

/** Chuẩn hoá tên đơn vị/mã để so khớp. */
export function normalizeUnitKey(v: unknown): string {
  if (typeof v !== "string") return ""
  return v
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
}

export interface UserUnitInfo {
  departmentId?: string | null
  departmentName?: string | null
  /** user_research_profiles.imported.unit (nguồn HRM) */
  importedUnit?: string | null
}

/** Tập khoá đơn vị (đã chuẩn hoá) mà người dùng thuộc về. */
export function unitKeysOfUser(u: UserUnitInfo): Set<string> {
  const keys = new Set<string>()
  for (const v of [u.departmentId, u.departmentName, u.importedUnit]) {
    const k = normalizeUnitKey(v)
    if (k) keys.add(k)
  }
  return keys
}

/** Hạn có áp dụng cho người có các khoá đơn vị này không (toàn trường: luôn có). */
export function deadlineApplies(d: Pick<DeadlineRow, "scope" | "unit_key">, keys: ReadonlySet<string>): boolean {
  if (d.scope === "school") return true
  const k = normalizeUnitKey(d.unit_key)
  return !!k && keys.has(k)
}

/** Số ngày từ a đến b (YYYY-MM-DD). */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000)
}

export type Milestone = "d7" | "d1" | "d0"

/** Mốc nhắc theo số ngày còn lại: 0 → d0 (hôm nay), 1 → d1, 2–7 → d7; ngoài khoảng 0–7 → null. */
export function milestoneFor(daysLeft: number): Milestone | null {
  if (!Number.isInteger(daysLeft) || daysLeft < 0 || daysLeft > 7) return null
  if (daysLeft === 0) return "d0"
  if (daysLeft === 1) return "d1"
  return "d7"
}

/**
 * Khoá chống trùng thông báo: một (hạn, người, mốc) tối đa 1 thông báo. Gắn thêm ngày hạn để khi quản trị viên dời hạn,
 * người dùng nhận nhắc mới cho hạn mới.
 */
export function deadlineDedupeKey(deadlineId: string, userId: string, milestone: Milestone, dueDate: string): string {
  return `deadline_calendar:${deadlineId}:${userId}:${milestone}:${dueDate}`
}

function viDate(iso: string): string {
  const [y, m, d] = iso.split("-")
  return `${d}/${m}/${y}`
}

/** Tiêu đề + nội dung thông báo (tiếng Việt). */
export function deadlineNoticeText(title: string, dueDate: string, daysLeft: number): { title: string; body: string } {
  const t = title.length > 120 ? title.slice(0, 119) + "…" : title
  const when = daysLeft === 0 ? "hôm nay" : daysLeft === 1 ? "còn 1 ngày (ngày mai)" : `còn ${daysLeft} ngày`
  return {
    title: daysLeft === 0 ? `Hôm nay đến hạn: ${t}` : `Sắp đến hạn: ${t}`,
    body: `«${t}» đến hạn ngày ${viDate(dueDate)} (${when}). Xem lịch hạn trong mục «Hạn sắp tới».`,
  }
}

// ---------------------------------------------------------------------------
// Kiểm tra đầu vào (quản trị viên)
// ---------------------------------------------------------------------------

export interface DeadlineInput {
  title?: string
  description?: string | null
  due_date?: string
  scope?: DeadlineScope
  unit_key?: string | null
  project_type?: string | null
  link_url?: string | null
}

export const DEADLINE_LIMITS = { title: 200, description: 2000, unitKey: 200, projectType: 60, linkUrl: 500 } as const

function cleanText(v: unknown, max: number): string {
  if (typeof v !== "string") return ""
  // eslint-disable-next-line no-control-regex
  return v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim().slice(0, max)
}

export function isValidIsoDate(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false
  const d = new Date(`${v}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v
}

/** Chỉ nhận http/https. */
export function cleanLinkUrl(v: unknown): string | null {
  if (typeof v !== "string" || !v.trim()) return null
  const s = v.trim()
  if (s.length > DEADLINE_LIMITS.linkUrl) throw new DeadlineValidationError(`Đường dẫn tối đa ${DEADLINE_LIMITS.linkUrl} ký tự.`)
  let u: URL
  try {
    u = new URL(s)
  } catch {
    throw new DeadlineValidationError("Đường dẫn không hợp lệ.")
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new DeadlineValidationError("Đường dẫn phải bắt đầu bằng http:// hoặc https://.")
  return u.toString()
}

/**
 * Kiểm tra dữ liệu tạo/sửa. `partial = true` (sửa): chỉ kiểm tra các trường có mặt; trả về chỉ các trường đó.
 * Với scope faculty/department bắt buộc có unit_key; scope school thì unit_key bị bỏ (null).
 */
export function parseDeadlineInput(body: unknown, partial: boolean, current?: { scope: DeadlineScope; unit_key: string | null }): DeadlineInput {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new DeadlineValidationError("Dữ liệu không hợp lệ.")
  const b = body as Record<string, unknown>
  const out: DeadlineInput = {}

  if (!partial || b.title !== undefined) {
    const t = cleanText(b.title, DEADLINE_LIMITS.title)
    if (!t) throw new DeadlineValidationError("Tiêu đề là bắt buộc.")
    out.title = t
  }
  if (b.description !== undefined) out.description = cleanText(b.description, DEADLINE_LIMITS.description) || null
  if (!partial || b.due_date !== undefined) {
    if (!isValidIsoDate(b.due_date)) throw new DeadlineValidationError("Ngày hạn phải có dạng YYYY-MM-DD hợp lệ.")
    out.due_date = b.due_date
  }
  if (!partial || b.scope !== undefined) {
    if (!(DEADLINE_SCOPES as readonly unknown[]).includes(b.scope)) throw new DeadlineValidationError("Phạm vi phải là school, faculty hoặc department.")
    out.scope = b.scope as DeadlineScope
  }
  if (b.project_type !== undefined) out.project_type = cleanText(b.project_type, DEADLINE_LIMITS.projectType) || null
  if (b.link_url !== undefined) out.link_url = cleanLinkUrl(b.link_url)

  const scope = out.scope ?? current?.scope
  if (b.unit_key !== undefined || out.scope !== undefined) {
    if (scope === "school") out.unit_key = null
    else {
      const raw = b.unit_key !== undefined ? b.unit_key : current?.unit_key
      const k = cleanText(raw, DEADLINE_LIMITS.unitKey)
      if (!k || !normalizeUnitKey(k)) throw new DeadlineValidationError("Cần chọn hoặc nhập đơn vị khi phạm vi là khoa/đơn vị.")
      out.unit_key = k
    }
  }
  return out
}
