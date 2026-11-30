/**
 * trackEvent: gom sự kiện hành vi thành lô rồi gửi /api/events.
 *  - Gom tối đa 20 sự kiện hoặc 5 giây, tuỳ cái nào đến trước.
 *  - Khi ẩn tab / đóng trang: đẩy phần còn lại bằng fetch keepalive (hoặc sendBeacon nếu fetch không dùng được).
 *  - Không bao giờ ném lỗi, không chặn giao diện. Server bỏ qua khách và người đã tắt theo dõi.
 *
 * Dùng: trackEvent({ type: "paper_open", objectType: "paper", objectId: key, payload: { title } })
 */
import { API_CONFIG } from "@/lib/config"
import { postEvents, type ClientEvent } from "@/lib/api/events"

const FLUSH_SIZE = 20
const FLUSH_MS = 5000
const MAX_QUEUE = 200

let queue: ClientEvent[] = []
let timer: ReturnType<typeof setTimeout> | null = null
let listening = false

function sendBeaconFallback(batch: ClientEvent[]): boolean {
  try {
    if (typeof navigator === "undefined" || typeof navigator.sendBeacon !== "function") return false
    const url = `${API_CONFIG.baseUrl.replace(/\/+$/, "")}/api/events`
    const blob = new Blob([JSON.stringify({ events: batch })], { type: "application/json" })
    return navigator.sendBeacon(url, blob)
  } catch {
    return false
  }
}

/** Đẩy ngay toàn bộ hàng đợi. `unloading` = đang đóng/ẩn trang. */
export function flushEvents(unloading = false): void {
  if (timer) {
    clearTimeout(timer)
    timer = null
  }
  while (queue.length) {
    const batch = queue.splice(0, 50)
    if (unloading) {
      // fetch keepalive trước; thất bại thì sendBeacon (không đợi kết quả khi trang đang đóng).
      void postEvents(batch, { keepalive: true }).then((n) => {
        if (n === 0) sendBeaconFallback(batch)
      })
    } else {
      void postEvents(batch)
    }
  }
}

function ensureListeners(): void {
  if (listening || typeof window === "undefined") return
  listening = true
  window.addEventListener("pagehide", () => flushEvents(true))
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushEvents(true)
  })
}

export function trackEvent(e: ClientEvent): void {
  if (typeof window === "undefined" || !e || typeof e.type !== "string") return
  ensureListeners()
  if (queue.length >= MAX_QUEUE) queue.shift()
  queue.push({ ...e, source: e.source ?? "web" })
  if (queue.length >= FLUSH_SIZE) return flushEvents()
  if (!timer) timer = setTimeout(() => flushEvents(), FLUSH_MS)
}
