/**
 * Quản trị tra cứu bài báo (mount /api/admin/literature, adminOnly):
 *   GET  /status        trạng thái cấu hình + mạch ngắt từng nguồn + thống kê cache (KHÔNG lộ khoá)
 *   POST /test/:source  gọi thử một nguồn bằng truy vấn chung, bỏ qua cache → { ok, status, ms, count, error? }
 */
import { Router, Request, Response } from "express"
import { adminOnly } from "./middleware"
import { cacheStats } from "../../lib/literature/cache"
import { breakerSnapshot } from "../../lib/literature/circuit"
import { disabledSourceIds } from "../../lib/literature/disabled"
import { friendlyError, SourceError } from "../../lib/literature/http"
import { ALL_SOURCES, getSource } from "../../lib/literature/sources"
import { isLitSourceId } from "../../lib/literature/types"

const router = Router()
const TEST_QUERY = "learning analytics"

router.get("/status", adminOnly, async (_req: Request, res: Response) => {
  const stats = await cacheStats()
  const turnedOff = disabledSourceIds()
  res.json({
    sources: ALL_SOURCES.map((s) => {
      const br = breakerSnapshot(s.id)
      return {
        id: s.id,
        label: s.label,
        requiresKey: s.requiresKey,
        configured: s.isConfigured(),
        settingKeys: s.settingKeys,
        turnedOff: turnedOff.has(s.id),
        paused: br.open,
        pausedReason: br.reason ?? null,
        retryInSeconds: Math.ceil(br.retryInMs / 1000),
      }
    }),
    cache: stats,
  })
})

router.post("/test/:source", adminOnly, async (req: Request, res: Response) => {
  const id = req.params.source
  if (!isLitSourceId(id)) return res.status(404).json({ error: "Nguồn không tồn tại" })
  const src = getSource(id)!
  if (!src.isConfigured()) {
    return res.json({
      ok: false,
      code: src.requiresKey ? "needs_key" : "disabled",
      error: src.requiresKey ? `Chưa có khoá API: nhập ${src.settingKeys.join(", ")} ở Admin → Settings` : "Nguồn chưa được bật",
      ms: 0,
      count: 0,
    })
  }
  const t0 = Date.now()
  try {
    const papers = await src.search(TEST_QUERY, { limit: 3 })
    res.json({ ok: true, status: 200, ms: Date.now() - t0, count: papers.length })
  } catch (e) {
    const fe = friendlyError(src.label, e, src.settingKeys[0])
    res.json({ ok: false, code: fe.code, status: e instanceof SourceError ? e.status ?? null : null, error: fe.message, ms: Date.now() - t0, count: 0 })
  }
})

export default router
