/**
 * Mạch ngắt theo nguồn (trong bộ nhớ). Gặp 429 (hoặc lỗi liên tiếp) thì "mở" mạch một lúc, các lần gọi sau
 * trong khoảng đó bỏ qua nguồn ngay (không gọi mạng) để không làm nặng thêm giới hạn tần suất của nguồn.
 * Hàm thuần theo thời gian truyền vào → dễ kiểm thử.
 */
import type { LitSourceId } from "./types"

export interface BreakerState {
  /** Số lỗi liên tiếp (không tính 429). */
  failures: number
  /** Mạch mở đến thời điểm này (ms epoch); 0 = đóng. */
  openUntil: number
  /** Lý do mở gần nhất. */
  reason?: "rate_limited" | "failures"
}

export const MAX_FAILURES = 3
export const FAILURE_COOLDOWN_MS = 30_000
export const DEFAULT_429_COOLDOWN_MS = 60_000
export const MAX_COOLDOWN_MS = 10 * 60_000

const states = new Map<LitSourceId, BreakerState>()

function get(id: LitSourceId): BreakerState {
  let s = states.get(id)
  if (!s) {
    s = { failures: 0, openUntil: 0 }
    states.set(id, s)
  }
  return s
}

/** Mạch đang mở? Trả số ms còn lại (0 = đóng). */
export function openRemainingMs(id: LitSourceId, now = Date.now()): number {
  const s = states.get(id)
  if (!s || s.openUntil <= now) return 0
  return s.openUntil - now
}

export function breakerSnapshot(id: LitSourceId, now = Date.now()): { open: boolean; reason?: string; retryInMs: number } {
  const s = states.get(id)
  const rem = openRemainingMs(id, now)
  return { open: rem > 0, reason: rem > 0 ? s?.reason : undefined, retryInMs: rem }
}

/** Phân tích header Retry-After (giây hoặc ngày HTTP) → ms; undefined nếu không hợp lệ. */
export function parseRetryAfter(v: string | null | undefined, now = Date.now()): number | undefined {
  if (!v) return undefined
  const t = v.trim()
  if (/^\d+(\.\d+)?$/.test(t)) return Math.round(Number(t) * 1000)
  const d = Date.parse(t)
  return Number.isFinite(d) ? Math.max(0, d - now) : undefined
}

export function recordRateLimited(id: LitSourceId, retryAfterMs?: number, now = Date.now()): void {
  const s = get(id)
  const wait = Math.min(MAX_COOLDOWN_MS, Math.max(5_000, retryAfterMs ?? DEFAULT_429_COOLDOWN_MS))
  s.openUntil = now + wait
  s.reason = "rate_limited"
}

export function recordFailure(id: LitSourceId, now = Date.now()): void {
  const s = get(id)
  s.failures += 1
  if (s.failures >= MAX_FAILURES) {
    s.openUntil = now + FAILURE_COOLDOWN_MS
    s.reason = "failures"
    s.failures = 0
  }
}

export function recordSuccess(id: LitSourceId): void {
  const s = get(id)
  s.failures = 0
  s.openUntil = 0
  s.reason = undefined
}

export function resetBreakers(): void {
  states.clear()
}
