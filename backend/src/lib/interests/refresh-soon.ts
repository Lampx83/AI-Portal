/**
 * Suy lại sở thích ngay sau khi người dùng có hoạt động mới về tài liệu, thay vì đợi tác vụ hằng ngày.
 * Gộp nhiều hoạt động liền nhau thành một lượt, và không chạy lại quá dày cho cùng một người.
 */
const TOPIC_SIGNALS = new Set(["search", "paper_view", "paper_open", "paper_download", "paper_feedback", "paper_save", "read_time"])
const DELAY_MS = 60_000

export interface SchedulerOptions {
  minGapMs: number
  now?: () => number
  defer?: (fn: () => void) => void
}

export function createRefreshScheduler(run: (userId: string) => Promise<unknown>, opts: SchedulerOptions) {
  const now = opts.now ?? Date.now
  const defer = opts.defer ?? ((fn: () => void) => void setTimeout(fn, DELAY_MS).unref?.())
  const pending = new Set<string>()
  const last = new Map<string, number>()
  return (userId: string, type: string): void => {
    if (!TOPIC_SIGNALS.has(type) || pending.has(userId)) return
    const prev = last.get(userId)
    if (prev !== undefined && now() - prev < opts.minGapMs) return
    pending.add(userId)
    defer(() => {
      pending.delete(userId)
      if (last.size > 5000) last.clear()
      last.set(userId, now())
      void run(userId).catch((e) => console.warn("[interests] làm mới sau hoạt động lỗi:", (e as { code?: string })?.code || "unknown"))
    })
  }
}
