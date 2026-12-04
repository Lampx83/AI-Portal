/**
 * Đo thời gian đọc tóm tắt đang mở. Chỉ tính lúc thẻ trình duyệt đang hiện; lướt dưới 5 giây thì bỏ,
 * để mở quá lâu chỉ tính tối đa 10 phút.
 */
export const MIN_READ_SECONDS = 5
export const MAX_READ_SECONDS = 600

export type ReadItem = { key: string; title: string }

export function createReadTimer(emit: (key: string, seconds: number, title: string) => void, now: () => number = () => Date.now()) {
  const running = new Map<string, { title: string; since: number }>()
  let paused: ReadItem[] = []

  const end = (key: string) => {
    const r = running.get(key)
    if (!r) return
    running.delete(key)
    const seconds = Math.min(MAX_READ_SECONDS, Math.round((now() - r.since) / 1000))
    if (seconds >= MIN_READ_SECONDS) emit(key, seconds, r.title)
  }
  const start = (it: ReadItem) => {
    if (!running.has(it.key)) running.set(it.key, { title: it.title, since: now() })
  }
  const endAll = () => Array.from(running.keys()).forEach(end)

  return {
    /** Danh sách tóm tắt đang mở trên màn hình lúc này. */
    sync(open: ReadItem[]) {
      const keys = new Set(open.map((o) => o.key))
      Array.from(running.keys()).forEach((key) => {
        if (!keys.has(key)) end(key)
      })
      open.forEach(start)
    },
    pause() {
      paused = Array.from(running.entries()).map(([key, r]) => ({ key, title: r.title }))
      endAll()
    },
    resume() {
      paused.forEach(start)
      paused = []
    },
    stop() {
      paused = []
      endAll()
    },
  }
}
