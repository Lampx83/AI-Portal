/**
 * Nhận sự kiện hành vi từ giao diện web và ứng dụng nhúng.
 * Mount: /api/events
 *
 *   POST /   { events: [{ type, objectType?, objectId?, payload?, sessionKey?, source? }] }  (tối đa 50/lô)
 *            → { recorded: n }
 *
 * Không có đường ĐỌC sự kiện qua đây: người dùng xem/xuất dữ liệu của mình ở /api/privacy; admin xem tổng hợp ẩn danh ở
 * /api/admin/research-data. Khách/chưa đăng nhập: trả { recorded: 0 } (không ghi, không lỗi) để client không phải phân nhánh.
 */
import { Router, Request, Response } from "express"
import { getCaller } from "../lib/chat/access"
import { isEventType, recordEvents, type EventType, type RecordEventInput } from "../lib/events/record"
import { allowRate } from "../lib/events/rate"
import { getFrozenArm } from "../lib/experiments"
import { cleanToolUsagePayload, TOOL_USAGE_TYPES } from "../lib/embed-usage"

const router = Router()

export const MAX_BATCH = 50
/** Tối đa số sự kiện mỗi người mỗi phút. */
export const MAX_EVENTS_PER_MIN = 300
/** Loại chỉ do máy chủ ghi, client không được gửi (tránh làm sai dữ liệu thử nghiệm). */
const SERVER_ONLY = new Set<string>(["experiment_exposure"])
const SOURCE_RE = /^(web|embed:[a-z0-9][a-z0-9_.-]{0,39})$/i

function str(v: unknown, max: number): string | undefined {
  return typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined
}

/** Chuẩn hoá một sự kiện từ client; null nếu loại không hợp lệ (hàm thuần, có test). */
export function normalizeIncomingEvent(raw: unknown): Omit<RecordEventInput, "userId" | "arm"> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const e = raw as Record<string, unknown>
  if (!isEventType(e.type) || SERVER_ONLY.has(e.type)) return null
  const source = typeof e.source === "string" && SOURCE_RE.test(e.source.trim()) ? e.source.trim().toLowerCase() : "web"
  let payload = e.payload && typeof e.payload === "object" && !Array.isArray(e.payload) ? (e.payload as Record<string, unknown>) : undefined
  if (TOOL_USAGE_TYPES.has(e.type)) {
    const clean = cleanToolUsagePayload(e.type, payload)
    if (!clean) return null
    payload = clean
  }
  return {
    type: e.type as EventType,
    objectType: str(e.objectType, 60),
    objectId: str(e.objectId, 300),
    payload,
    sessionKey: str(e.sessionKey, 80),
    source,
  }
}

router.post("/", async (req: Request, res: Response) => {
  try {
    const caller = await getCaller(req)
    if (!caller.id) return res.json({ recorded: 0 })
    const list = Array.isArray(req.body?.events) ? (req.body.events as unknown[]) : null
    if (!list) return res.status(400).json({ error: "Thiếu mảng events" })
    const items = list.slice(0, MAX_BATCH).map(normalizeIncomingEvent).filter((x): x is NonNullable<typeof x> => !!x)
    if (!items.length) return res.json({ recorded: 0 })
    if (!allowRate(`events:${caller.id}`, MAX_EVENTS_PER_MIN, 60_000, items.length)) {
      return res.status(429).json({ error: "Quá nhiều sự kiện, thử lại sau ít phút", recorded: 0 })
    }
    // Nhánh thử nghiệm do máy chủ xác định (client không tự khai được).
    const arm = (await getFrozenArm(caller.id)) ?? undefined
    const recorded = await recordEvents(
      caller.id,
      items.map((i) => ({ ...i, arm }))
    )
    return res.json({ recorded })
  } catch (e) {
    console.error("[events] POST lỗi:", (e as Error)?.message || e)
    return res.status(500).json({ error: "Internal Server Error" })
  }
})

export default router
