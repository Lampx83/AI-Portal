/**
 * Sở thích nghiên cứu của chính người dùng (xem/sửa/xác nhận/bỏ). Mount: /api/interests
 *
 *   GET    /          danh sách + bằng chứng («vì sao»)
 *   POST   /          { label } thêm sở thích tự khai
 *   PATCH  /:id       { label? , status?: confirmed|rejected|active }
 *   DELETE /:id       xoá mềm
 *   POST   /refresh   suy luận lại ngay từ hành vi (tối đa 1 lần/15 giây)
 *
 * Mỗi lần sửa ghi sự kiện interest_edit. Chủ đề suy luận chỉ là SUY ĐOÁN; người dùng có toàn quyền.
 */
import { Router, Request, Response } from "express"
import { getCaller } from "../lib/chat/access"
import { recordEvent, isSharedUserId } from "../lib/events/record"
import { allowRate } from "../lib/events/rate"
import { addDeclaredInterest, deleteInterest, listInterests, patchInterest, refreshInterests } from "../lib/interests/store"

const router = Router()
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function requireUser(req: Request, res: Response): Promise<string | null> {
  const caller = await getCaller(req)
  if (!caller.id || isSharedUserId(caller.id)) {
    res.status(401).json({ error: "Cần đăng nhập" })
    return null
  }
  return caller.id
}

function fail(res: Response, where: string, e: unknown) {
  console.error(`[interests] ${where}:`, (e as Error)?.message || e)
  res.status(500).json({ error: "Internal Server Error" })
}

router.get("/", async (req, res) => {
  try {
    const uid = await requireUser(req, res)
    if (!uid) return
    res.json({ items: await listInterests(uid) })
  } catch (e) {
    fail(res, "GET /", e)
  }
})

router.post("/", async (req, res) => {
  try {
    const uid = await requireUser(req, res)
    if (!uid) return
    const out = await addDeclaredInterest(uid, req.body?.label)
    if ("error" in out) return res.status(400).json(out)
    void recordEvent({ userId: uid, type: "interest_edit", objectType: "interest", objectId: out.topicKey, payload: { action: "add" } })
    res.status(201).json({ item: out })
  } catch (e) {
    fail(res, "POST /", e)
  }
})

router.post("/refresh", async (req, res) => {
  try {
    const uid = await requireUser(req, res)
    if (!uid) return
    if (!allowRate(`interests-refresh:${uid}`, 1, 15_000)) return res.status(429).json({ error: "Vừa làm mới, thử lại sau ít giây" })
    const r = await refreshInterests(uid)
    res.json({ ...r, items: await listInterests(uid) })
  } catch (e) {
    fail(res, "POST /refresh", e)
  }
})

router.patch("/:id", async (req, res) => {
  try {
    const uid = await requireUser(req, res)
    if (!uid) return
    if (!UUID_RE.test(req.params.id)) return res.status(400).json({ error: "id không hợp lệ" })
    const out = await patchInterest(uid, req.params.id, { label: req.body?.label, status: req.body?.status, priority: req.body?.priority })
    if (!out) return res.status(404).json({ error: "Không tìm thấy" })
    if ("error" in out) return res.status(out.code).json({ error: out.error })
    if (out.action !== "noop") {
      void recordEvent({ userId: uid, type: "interest_edit", objectType: "interest", objectId: out.row.topicKey, payload: { action: out.action } })
    }
    res.json({ item: out.row })
  } catch (e) {
    fail(res, "PATCH /:id", e)
  }
})

router.delete("/:id", async (req, res) => {
  try {
    const uid = await requireUser(req, res)
    if (!uid) return
    if (!UUID_RE.test(req.params.id)) return res.status(400).json({ error: "id không hợp lệ" })
    const out = await deleteInterest(uid, req.params.id)
    if (!out) return res.status(404).json({ error: "Không tìm thấy" })
    void recordEvent({ userId: uid, type: "interest_edit", objectType: "interest", objectId: out.topicKey, payload: { action: "delete" } })
    res.json({ ok: true })
  } catch (e) {
    fail(res, "DELETE /:id", e)
  }
})

export default router
