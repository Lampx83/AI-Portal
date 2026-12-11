/**
 * Hồ sơ nghiên cứu của chính người dùng (mount: /api/research-profile).
 *   GET  /catalog   danh mục trường tự khai (để dựng form)
 *   GET  /me        { role, imported (chỉ đọc), declared, completeness, … }
 *   PUT  /me        body { declared: { <idTrường>: giá trị | null } } — gộp vào hồ sơ tự khai (null/rỗng = xoá trường)
 * Yêu cầu đăng nhập; mỗi người chỉ đọc/ghi hồ sơ của mình (userId lấy từ phiên, không nhận từ client).
 */
import { Router, Request, Response } from "express"
import { getCaller } from "../lib/chat/access"
import { isSharedUserId } from "../lib/events/record"
import { getCatalogForClient, CATALOG_VERSION } from "../lib/profile/catalog"
import { getResearchProfile, saveDeclaredPatch } from "../lib/profile/store"
import type { ResearchProfile } from "../lib/profile/types"

const router = Router()

const MAX_BODY_CHARS = 20_000
const PUT_LIMIT = { windowMs: 60_000, max: 30 }
const putHits = new Map<string, number[]>()

function rateLimited(userId: string): boolean {
  const now = Date.now()
  const arr = (putHits.get(userId) ?? []).filter((t) => now - t < PUT_LIMIT.windowMs)
  if (arr.length >= PUT_LIMIT.max) {
    putHits.set(userId, arr)
    return true
  }
  arr.push(now)
  putHits.set(userId, arr)
  if (putHits.size > 5000) {
    for (const [k, v] of putHits) if (!v.some((t) => now - t < PUT_LIMIT.windowMs)) putHits.delete(k)
  }
  return false
}

async function requireUser(req: Request, res: Response): Promise<string | null> {
  const caller = await getCaller(req)
  if (!caller.id || isSharedUserId(caller.id)) {
    res.status(401).json({ error: "Cần đăng nhập" })
    return null
  }
  return caller.id
}

function toClient(p: ResearchProfile) {
  return {
    catalogVersion: CATALOG_VERSION,
    role: p.role,
    imported: p.imported,
    importedSource: p.importedSource,
    importedAt: p.importedAt,
    declared: p.declared,
    autoFields: p.autoFields ?? [],
    autoBasis: p.autoBasis ?? {},
    declaredUpdatedAt: p.declaredUpdatedAt,
    completeness: p.completeness,
    userUnit: p.userUnit ?? null,
  }
}

router.get("/catalog", async (req: Request, res: Response) => {
  const uid = await requireUser(req, res)
  if (!uid) return
  res.json(getCatalogForClient())
})

router.get("/me", async (req: Request, res: Response) => {
  const uid = await requireUser(req, res)
  if (!uid) return
  try {
    const p = await getResearchProfile(uid)
    if (!p) return res.status(404).json({ error: "Không tìm thấy người dùng" })
    res.json(toClient(p))
  } catch (e) {
    console.error("[research-profile] GET /me lỗi:", (e as Error)?.message)
    res.status(500).json({ error: "Không đọc được hồ sơ" })
  }
})

router.put("/me", async (req: Request, res: Response) => {
  const uid = await requireUser(req, res)
  if (!uid) return
  if (rateLimited(uid)) return res.status(429).json({ error: "Thao tác quá nhanh, thử lại sau ít phút" })
  const body = req.body as { declared?: unknown } | undefined
  if (!body || typeof body !== "object" || !body.declared || typeof body.declared !== "object" || Array.isArray(body.declared)) {
    return res.status(400).json({ error: "Thiếu đối tượng declared" })
  }
  try {
    if (JSON.stringify(body.declared).length > MAX_BODY_CHARS) return res.status(413).json({ error: "Dữ liệu quá lớn" })
    const r = await saveDeclaredPatch(uid, body.declared)
    if (!r.ok) return res.status(400).json({ error: "Dữ liệu không hợp lệ", errors: r.errors, unknown: r.unknown })
    res.json({ ...toClient(r.profile), ignored: r.unknown })
  } catch (e) {
    console.error("[research-profile] PUT /me lỗi:", (e as Error)?.message)
    res.status(500).json({ error: "Không lưu được hồ sơ" })
  }
})

export default router
