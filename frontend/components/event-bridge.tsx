"use client"

/**
 * Cầu nối sự kiện từ ứng dụng nhúng (iframe) → /api/events.
 *
 * Ứng dụng nhúng gửi:  window.parent.postMessage({ source: "aiportal-event", events: [{ type, objectType?, objectId?, payload? }] }, "*")
 * (giao thức đầy đủ: docs/EVENTS.md). Portal chỉ nhận khi:
 *   - origin của tin nhắn cùng gốc với Portal, hoặc là gốc của một ứng dụng đã đăng ký (danh sách công cụ), và
 *   - tin nhắn đến từ chính một <iframe> trong trang (không nhận từ cửa sổ lạ).
 * Nguồn (source) do Portal gán theo iframe (`embed:<alias>`), ứng dụng không tự khai được. Máy chủ lại lọc loại sự kiện,
 * bỏ qua khách và người đã tắt theo dõi.
 *
 * Gắn một lần trong layout dashboard: <EventBridge />. Không hiển thị gì.
 */
import { useEffect } from "react"
import { API_CONFIG } from "@/lib/config"
import { fetchToolConfigs } from "@/lib/api/tools-api"
import { trackEvent } from "@/lib/events"
import type { ClientEvent, ClientEventType } from "@/lib/api/events"

const MAX_PER_MESSAGE = 20
const MAX_PER_MINUTE = 120

const ALLOWED_TYPES = new Set<string>([
  "search", "paper_view", "paper_open", "paper_download", "paper_save", "paper_unsave", "paper_feedback", "read_time",
  "tool_open", "suggestion_shown", "suggestion_feedback", "interest_edit", "advice_shown", "advice_dismiss",
])

function originOf(url: string): string | null {
  try {
    return new URL(url, window.location.href).origin
  } catch {
    return null
  }
}

/** Alias ứng dụng từ iframe đã gửi tin: data-alias, hoặc đường dẫn /embed/<alias>. */
export function aliasFromFrame(frame: HTMLIFrameElement | null): string | null {
  if (!frame) return null
  const fromAttr = frame.getAttribute("data-alias") || frame.getAttribute("data-app-alias")
  const raw = fromAttr || (() => {
    const m = /\/embed\/([a-z0-9][a-z0-9_.-]{0,39})(?:[/?#]|$)/i.exec(frame.getAttribute("src") || "")
    return m ? m[1] : ""
  })()
  return /^[a-z0-9][a-z0-9_.-]{0,39}$/i.test(raw) ? raw.toLowerCase() : null
}

/** Kiểm tra và lọc một tin nhắn thô → danh sách sự kiện sạch (hàm thuần, dùng được trong kiểm thử). */
export function parseBridgeMessage(data: unknown, source: string): ClientEvent[] {
  if (!data || typeof data !== "object") return []
  const d = data as { source?: unknown; events?: unknown }
  if (d.source !== "aiportal-event" || !Array.isArray(d.events)) return []
  const out: ClientEvent[] = []
  for (const raw of d.events.slice(0, MAX_PER_MESSAGE)) {
    if (!raw || typeof raw !== "object") continue
    const e = raw as Record<string, unknown>
    if (typeof e.type !== "string" || !ALLOWED_TYPES.has(e.type)) continue
    out.push({
      type: e.type as ClientEventType,
      objectType: typeof e.objectType === "string" ? e.objectType.slice(0, 60) : undefined,
      objectId: typeof e.objectId === "string" ? e.objectId.slice(0, 300) : undefined,
      payload: e.payload && typeof e.payload === "object" && !Array.isArray(e.payload) ? (e.payload as Record<string, unknown>) : undefined,
      sessionKey: typeof e.sessionKey === "string" ? e.sessionKey.slice(0, 80) : undefined,
      source,
    })
  }
  return out
}

export function EventBridge() {
  useEffect(() => {
    const own = new Set<string>([window.location.origin])
    const apiOrigin = originOf(API_CONFIG.baseUrl)
    if (apiOrigin) own.add(apiOrigin)
    let toolOrigins: Set<string> | null = null
    let toolOriginsLoading: Promise<Set<string>> | null = null
    const loadToolOrigins = (): Promise<Set<string>> => {
      if (toolOrigins) return Promise.resolve(toolOrigins)
      if (!toolOriginsLoading) {
        toolOriginsLoading = fetchToolConfigs()
          .then((list) => {
            const s = new Set<string>()
            for (const t of list) {
              const o = t.baseUrl ? originOf(t.baseUrl) : null
              if (o) s.add(o)
            }
            toolOrigins = s
            return s
          })
          .catch(() => {
            toolOriginsLoading = null
            return new Set<string>()
          })
      }
      return toolOriginsLoading
    }

    let windowStart = Date.now()
    let count = 0

    const onMessage = async (ev: MessageEvent) => {
      const d = ev.data as { source?: unknown } | null
      if (!d || typeof d !== "object" || d.source !== "aiportal-event") return
      // Chỉ nhận từ một iframe nằm trong trang này.
      const frame = Array.from(document.querySelectorAll("iframe")).find((f) => f.contentWindow === ev.source) ?? null
      if (!frame) return
      if (!own.has(ev.origin)) {
        const known = await loadToolOrigins()
        if (!known.has(ev.origin)) return
      }
      const now = Date.now()
      if (now - windowStart > 60_000) {
        windowStart = now
        count = 0
      }
      const alias = aliasFromFrame(frame)
      const events = parseBridgeMessage(ev.data, `embed:${alias ?? "ext"}`)
      for (const e of events) {
        if (count >= MAX_PER_MINUTE) return
        count++
        trackEvent(e)
      }
    }
    window.addEventListener("message", onMessage)
    return () => window.removeEventListener("message", onMessage)
  }, [])
  return null
}
