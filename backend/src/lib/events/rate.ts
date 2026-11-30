/**
 * Giới hạn tốc độ nhẹ theo khoá (thường là user_id), trong bộ nhớ, cửa sổ trượt cố định.
 * Mục đích: chặn lạm dụng, không phải bảo mật cứng (mỗi bản sao backend có bộ đếm riêng).
 */
const buckets = new Map<string, { count: number; resetAt: number }>()
let lastSweep = 0

/** Trả true nếu còn trong hạn mức (và tính thêm `cost`), false nếu vượt. */
export function allowRate(key: string, max: number, windowMs: number, cost = 1, now: number = Date.now()): boolean {
  if (now - lastSweep > 60_000) {
    lastSweep = now
    for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k)
  }
  const b = buckets.get(key)
  if (!b || b.resetAt <= now) {
    if (cost > max) return false
    buckets.set(key, { count: cost, resetAt: now + windowMs })
    return true
  }
  if (b.count + cost > max) return false
  b.count += cost
  return true
}

/** Dùng cho kiểm thử. */
export function resetRateLimits(): void {
  buckets.clear()
  lastSweep = 0
}
