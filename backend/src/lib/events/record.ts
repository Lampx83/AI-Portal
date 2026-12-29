/**
 * Ghi sự kiện hành vi theo người dùng (ai_portal.user_events). Dùng chung cho mọi module cá nhân hoá.
 *
 * - KHÔNG BAO GIỜ ném lỗi: ghi sự kiện không được làm hỏng luồng chính.
 * - Tôn trọng quyền riêng tư: bỏ qua nếu người dùng đã tắt (users.settings_json.privacy.behaviorTracking = false)
 *   hoặc user_id không tồn tại (khách).
 * - Payload được làm sạch (giới hạn độ sâu, độ dài chuỗi, tổng kích thước) trước khi lưu.
 */
import { createRefreshScheduler } from "../interests/refresh-soon"
import { query } from "../db"
import { GUEST_USER_ID, SYSTEM_USER_ID } from "../chat/constants"

export const EVENT_TYPES = [
  "search", // payload: { query, stage?, filters?, resultCount?, arm? }
  "paper_view", // xem chi tiết một bài báo trong kết quả
  "paper_open", // mở liên kết gốc / tệp
  "paper_download",
  "paper_save",
  "paper_unsave",
  "paper_feedback", // payload: { value: 1 | -1, query?, rank?, reasons? }
  "read_time", // payload: { seconds }
  "tool_open",
  // Ba loại do đoạn mã chung lib/embed-usage.ts gửi, chỉ khi TOOL_USAGE_EVENTS=on
  "tool_result_shown", // payload: { op, ok, status, ms }
  "tool_result_action", // payload: { action: export | copy | print, format?, via? }
  "tool_active", // payload: { seconds }
  "suggestion_shown",
  "suggestion_feedback", // payload: { value: 1 | -1 }
  "interest_edit", // xác nhận / bỏ / thêm sở thích
  "advice_shown",
  "advice_dismiss",
  "experiment_exposure", // payload: { experiment, arm }
] as const

export type EventType = (typeof EVENT_TYPES)[number]

export function isEventType(v: unknown): v is EventType {
  return typeof v === "string" && (EVENT_TYPES as readonly string[]).includes(v)
}

export interface RecordEventInput {
  userId: string | null | undefined
  type: EventType
  objectType?: string
  objectId?: string
  payload?: Record<string, unknown>
  /** Nhánh thử nghiệm (control | personalized) tại thời điểm phát sinh. */
  arm?: string
  sessionKey?: string
  /** Nguồn phát sinh: web | embed:<alias> | server … */
  source?: string
}

const MAX_STR = 500
const MAX_DEPTH = 4
const MAX_KEYS = 40
const MAX_ARRAY = 50
const MAX_JSON_BYTES = 4096

function cleanString(v: string, max = MAX_STR): string {
  // bỏ ký tự điều khiển (trừ xuống dòng/tab) và ký tự NUL (Postgres không nhận trong jsonb)
  // eslint-disable-next-line no-control-regex
  return v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").slice(0, max)
}

function sanitizeValue(v: unknown, depth: number): unknown {
  if (v === null || typeof v === "boolean") return v
  if (typeof v === "number") return Number.isFinite(v) ? v : null
  if (typeof v === "string") return cleanString(v)
  if (depth >= MAX_DEPTH) return undefined
  if (Array.isArray(v)) {
    return v
      .slice(0, MAX_ARRAY)
      .map((x) => sanitizeValue(x, depth + 1))
      .filter((x) => x !== undefined)
  }
  if (typeof v === "object") {
    const out: Record<string, unknown> = {}
    let n = 0
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      if (n >= MAX_KEYS) break
      const sv = sanitizeValue(val, depth + 1)
      if (sv === undefined) continue
      out[cleanString(k, 80)] = sv
      n++
    }
    return out
  }
  return undefined
}

/** Làm sạch payload; nếu quá lớn thì giữ lại {_truncated: true}. */
export function sanitizePayload(p: unknown): Record<string, unknown> {
  if (!p || typeof p !== "object" || Array.isArray(p)) return {}
  const clean = sanitizeValue(p, 0) as Record<string, unknown>
  try {
    if (Buffer.byteLength(JSON.stringify(clean), "utf8") > MAX_JSON_BYTES) return { _truncated: true }
  } catch {
    return {}
  }
  return clean
}

function normText(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null
  const s = cleanString(v.trim(), max)
  return s || null
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Tài khoản dùng chung (khách, hệ thống) không phải một người: không ghi hành vi. */
export function isSharedUserId(id: string): boolean {
  const v = id.toLowerCase()
  return v === GUEST_USER_ID || v === SYSTEM_USER_ID
}

// import động: interests/store phụ thuộc ngược về phần sự kiện
const refreshInterestsSoon = createRefreshScheduler(async (userId) => (await import("../interests/store")).refreshInterests(userId), {
  minGapMs: 15 * 60_000,
})

/** Ghi một sự kiện. Trả true nếu đã ghi; false nếu bị bỏ qua (khách, đã tắt theo dõi, lỗi). */
export async function recordEvent(input: RecordEventInput): Promise<boolean> {
  try {
    if (!input.userId || !UUID_RE.test(input.userId) || isSharedUserId(input.userId) || !isEventType(input.type)) return false
    const r = await query(
      `INSERT INTO ai_portal.user_events (user_id, type, object_type, object_id, payload, arm, session_key, source)
       SELECT u.id, $2, $3, $4, $5::jsonb, $6, $7, $8
         FROM ai_portal.users u
        WHERE u.id = $1::uuid
          AND COALESCE(u.settings_json->'privacy'->>'behaviorTracking', 'true') <> 'false'`,
      [
        input.userId,
        input.type,
        normText(input.objectType, 60),
        normText(input.objectId, 300),
        JSON.stringify(sanitizePayload(input.payload)),
        normText(input.arm, 40),
        normText(input.sessionKey, 80),
        normText(input.source, 60) ?? "web",
      ]
    )
    const written = (r.rowCount ?? 0) > 0
    if (written) refreshInterestsSoon(input.userId, input.type)
    return written
  } catch (e) {
    console.warn("[events] recordEvent lỗi:", (e as Error)?.message || e)
    return false
  }
}

/** Ghi nhiều sự kiện cho cùng một người (tối đa 50). Trả số sự kiện đã ghi. */
export async function recordEvents(userId: string | null | undefined, inputs: Omit<RecordEventInput, "userId">[]): Promise<number> {
  let n = 0
  for (const e of inputs.slice(0, 50)) {
    if (await recordEvent({ ...e, userId })) n++
  }
  return n
}
