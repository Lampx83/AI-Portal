/**
 * Gọi HTTP tới các nguồn: timeout, mạch ngắt, giới hạn kích thước, giãn cách giữa các lần gọi (arXiv).
 * Không bao giờ log URL đầy đủ (có thể chứa khoá API) — chỉ log tên nguồn + mã trạng thái.
 */
import { openRemainingMs, parseRetryAfter, recordFailure, recordRateLimited, recordSuccess } from "./circuit"
import type { LitSourceId, SourceErrorCode } from "./types"

export const DEFAULT_TIMEOUT_MS = 8_000
export const MAX_BODY_BYTES = 6 * 1024 * 1024

export class SourceError extends Error {
  code: SourceErrorCode
  status?: number
  constructor(code: SourceErrorCode, message: string, status?: number) {
    super(message)
    this.name = "SourceError"
    this.code = code
    this.status = status
  }
}

export interface HttpDeps {
  fetchFn?: typeof fetch
  now?: () => number
  sleep?: (ms: number) => Promise<void>
}

export interface HttpGetOptions {
  headers?: Record<string, string>
  timeoutMs?: number
  /** Giãn cách tối thiểu giữa hai lần gọi cùng nguồn (ms). */
  minIntervalMs?: number
}

const lastCall = new Map<LitSourceId, number>()

/** Làm sạch URL trước khi đưa vào thông báo lỗi: bỏ toàn bộ query (có thể chứa api_key). */
export function redactUrl(u: string): string {
  try {
    const x = new URL(u)
    return `${x.origin}${x.pathname}`
  } catch {
    return "(url)"
  }
}

/** GET trả về văn bản; ném SourceError có mã rõ ràng. */
export async function httpGetText(source: LitSourceId, url: string, opts: HttpGetOptions = {}, deps: HttpDeps = {}): Promise<{ status: number; text: string }> {
  const fetchFn = deps.fetchFn ?? fetch
  const now = deps.now ?? Date.now
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))

  const remaining = openRemainingMs(source, now())
  if (remaining > 0) {
    throw new SourceError("circuit_open", `Tạm nghỉ ${Math.ceil(remaining / 1000)} giây do nguồn đang giới hạn tần suất/lỗi`)
  }

  if (opts.minIntervalMs) {
    const wait = (lastCall.get(source) ?? 0) + opts.minIntervalMs - now()
    if (wait > 0) await sleep(Math.min(wait, opts.minIntervalMs))
    lastCall.set(source, now())
  }

  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), opts.timeoutMs ?? DEFAULT_TIMEOUT_MS)
  try {
    const res = await fetchFn(url, {
      method: "GET",
      headers: { Accept: "application/json, application/atom+xml;q=0.9, */*;q=0.5", "User-Agent": "AI-Portal-Literature/1.0", ...(opts.headers ?? {}) },
      signal: ctl.signal,
      redirect: "follow",
    })
    if (res.status === 429 || res.status === 402) {
      recordRateLimited(source, parseRetryAfter(res.headers.get("retry-after"), now()), now())
      throw new SourceError("rate_limited", "Nguồn từ chối vì vượt giới hạn tần suất (HTTP " + res.status + ")", res.status)
    }
    if (res.status === 401 || res.status === 403) {
      recordFailure(source, now())
      throw new SourceError("needs_key", "Nguồn từ chối truy cập (HTTP " + res.status + "): kiểm tra khoá API", res.status)
    }
    if (!res.ok) {
      if (res.status >= 500) recordFailure(source, now()) // 4xx do truy vấn sai, không phải nguồn hỏng
      throw new SourceError("http", `Nguồn trả lỗi HTTP ${res.status}`, res.status)
    }
    const text = await res.text()
    if (text.length > MAX_BODY_BYTES) throw new SourceError("parse", "Phản hồi quá lớn")
    recordSuccess(source)
    return { status: res.status, text }
  } catch (e) {
    if (e instanceof SourceError) throw e
    recordFailure(source, now())
    if ((e as Error)?.name === "AbortError") throw new SourceError("timeout", "Hết thời gian chờ nguồn")
    throw new SourceError("network", "Không kết nối được tới nguồn")
  } finally {
    clearTimeout(timer)
  }
}

export async function httpGetJson<T = unknown>(source: LitSourceId, url: string, opts: HttpGetOptions = {}, deps: HttpDeps = {}): Promise<T> {
  const { text } = await httpGetText(source, url, opts, deps)
  try {
    return JSON.parse(text) as T
  } catch {
    throw new SourceError("parse", "Phản hồi không phải JSON hợp lệ")
  }
}

/** Thông báo lỗi thân thiện (tiếng Việt) cho giao diện. */
export function friendlyError(label: string, e: unknown, settingHint?: string): { message: string; code: SourceErrorCode } {
  const err = e instanceof SourceError ? e : undefined
  const code: SourceErrorCode = err?.code ?? "network"
  switch (code) {
    case "needs_key":
      return { code, message: `${label}: cần khoá API${settingHint ? ` (${settingHint})` : ""}` }
    case "rate_limited":
      return { code, message: `${label}: đang bị giới hạn tần suất${settingHint ? `, nhập khoá API để tăng hạn mức (${settingHint})` : ""}` }
    case "circuit_open":
      return { code, message: `${label}: tạm nghỉ để tránh vượt giới hạn, thử lại sau ít phút` }
    case "timeout":
      return { code, message: `${label}: phản hồi quá chậm` }
    case "parse":
      return { code, message: `${label}: phản hồi không đọc được` }
    case "http":
      return { code, message: `${label}: nguồn báo lỗi${err?.status ? ` (HTTP ${err.status})` : ""}` }
    default:
      return { code, message: `${label}: không kết nối được` }
  }
}

export function resetHttpState(): void {
  lastCall.clear()
}
