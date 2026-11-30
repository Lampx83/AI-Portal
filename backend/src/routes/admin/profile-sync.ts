/**
 * Quản trị đồng bộ hồ sơ từ HRM (mount: /api/admin/profile-sync, adminOnly).
 *   POST /run     đồng bộ tất cả; trả thống kê (không trả danh sách người). Quá 50 giây → 202 { running:true }, theo dõi bằng GET /status
 *   GET  /status  trạng thái cấu hình, lần chạy gần nhất, số hồ sơ đã nhập
 *   POST /test    thử kết nối HRM: { endpoint?: "donvi"|"vienchuc"|"trinhdo"|"nckh" } → { ok, status, latencyMs, count } — không lộ khoá/địa chỉ
 */
import { Router, Request, Response } from "express"
import { adminOnly } from "./middleware"
import { describeHrmError, defaultNckhPeriod, getHrmConfig, hrmRequest, HRM_PATHS } from "../../lib/profile/hrm"
import { getSyncStatus, syncAllProfiles } from "../../lib/profile/sync"

const router = Router()

const RUN_WAIT_MS = 50_000

const TEST_ENDPOINTS = {
  donvi: { path: HRM_PATHS.donVi, method: "GET" as const },
  vienchuc: { path: HRM_PATHS.vienChuc, method: "POST" as const, body: () => ({ email: "" }) },
  trinhdo: { path: HRM_PATHS.trinhDo, method: "GET" as const },
  nckh: {
    path: HRM_PATHS.nckh,
    method: "POST" as const,
    body: () => {
      const p = defaultNckhPeriod()
      return { ngayBatDau: `${p.from}T00:00:00`, ngayKetThuc: `${p.to}T23:59:59` }
    },
  },
}

router.get("/status", adminOnly, async (_req: Request, res: Response) => {
  try {
    res.json(await getSyncStatus())
  } catch (e) {
    console.error("[admin/profile-sync] status lỗi:", (e as Error)?.message)
    res.status(500).json({ error: "Không đọc được trạng thái" })
  }
})

router.post("/run", adminOnly, async (_req: Request, res: Response) => {
  try {
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), RUN_WAIT_MS)
    })
    const r = await Promise.race([syncAllProfiles("manual"), timeout])
    if (timer) clearTimeout(timer)
    if (!r) return res.status(202).json({ running: true, message: "Đang đồng bộ, xem kết quả ở trạng thái" })
    res.json(r)
  } catch (e) {
    console.error("[admin/profile-sync] run lỗi:", (e as Error)?.message)
    res.status(500).json({ error: "Không chạy được đồng bộ" })
  }
})

router.post("/test", adminOnly, async (req: Request, res: Response) => {
  const cfg = getHrmConfig()
  if (!cfg) {
    return res.json({ configured: false, ok: false, message: "Chưa cấu hình HRM_API_BASE_URL và HRM_API_KEY (Admin → Settings)" })
  }
  const key = String((req.body as { endpoint?: unknown } | undefined)?.endpoint ?? "donvi").toLowerCase()
  const ep = (TEST_ENDPOINTS as Record<string, (typeof TEST_ENDPOINTS)[keyof typeof TEST_ENDPOINTS]>)[key]
  if (!ep) return res.status(400).json({ error: "endpoint không hợp lệ", allowed: Object.keys(TEST_ENDPOINTS) })
  const t0 = Date.now()
  try {
    const items = await hrmRequest(cfg, ep.path, { method: ep.method, body: "body" in ep ? ep.body() : undefined, retries: 0, timeoutMs: 15_000 })
    res.json({ configured: true, ok: true, endpoint: key, status: 200, latencyMs: Date.now() - t0, count: items.length })
  } catch (e) {
    const d = describeHrmError(e)
    res.json({ configured: true, ok: false, endpoint: key, status: d.status ?? null, latencyMs: Date.now() - t0, code: d.code, message: d.message })
  }
})

export default router
