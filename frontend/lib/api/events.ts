// API ghi sự kiện hành vi (POST /api/events). Dùng qua lib/events.ts (trackEvent) hoặc component EventBridge.
import { API_CONFIG } from "@/lib/config"

const base = () => API_CONFIG.baseUrl.replace(/\/+$/, "")

/** Khớp EVENT_TYPES ở backend (lib/events/record.ts). experiment_exposure chỉ do máy chủ ghi. */
export type ClientEventType =
  | "search"
  | "paper_view"
  | "paper_open"
  | "paper_download"
  | "paper_save"
  | "paper_unsave"
  | "paper_feedback"
  | "read_time"
  | "tool_open"
  | "suggestion_shown"
  | "suggestion_feedback"
  | "interest_edit"
  | "advice_shown"
  | "advice_dismiss"

export type ClientEvent = {
  type: ClientEventType
  objectType?: string
  objectId?: string
  payload?: Record<string, unknown>
  sessionKey?: string
  /** "web" (mặc định) hoặc "embed:<alias>". */
  source?: string
}

export const MAX_EVENTS_PER_REQUEST = 50

/** Gửi một lô sự kiện. Không bao giờ ném lỗi (theo dõi không được làm hỏng giao diện). */
export async function postEvents(events: ClientEvent[], opts: { keepalive?: boolean } = {}): Promise<number> {
  if (!events.length) return 0
  const url = `${base()}/api/events`
  const body = JSON.stringify({ events: events.slice(0, MAX_EVENTS_PER_REQUEST) })
  try {
    const res = await fetch(url, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body,
      // keepalive giới hạn ~64KB; lô sự kiện nhỏ nên dùng được khi đóng tab.
      keepalive: opts.keepalive === true && body.length < 60_000,
    })
    if (!res.ok) return 0
    const data = (await res.json().catch(() => ({}))) as { recorded?: number }
    return data.recorded ?? 0
  } catch {
    return 0
  }
}
