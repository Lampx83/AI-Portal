/** Giới hạn tốc độ theo người (cửa sổ trượt trong bộ nhớ). Hàm thuần theo thời gian truyền vào. */
export function createLimiter(limit: number, windowMs: number) {
  const hits = new Map<string, number[]>()
  return {
    /** true nếu được phép (và ghi nhận lượt này). */
    take(id: string, now = Date.now()): boolean {
      const arr = (hits.get(id) ?? []).filter((t) => now - t < windowMs)
      if (arr.length >= limit) {
        hits.set(id, arr)
        return false
      }
      arr.push(now)
      hits.set(id, arr)
      if (hits.size > 5000) for (const [k, v] of hits) if (!v.some((t) => now - t < windowMs)) hits.delete(k)
      return true
    },
    reset(): void {
      hits.clear()
    },
  }
}
