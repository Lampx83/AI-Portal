import { test } from "node:test"
import assert from "node:assert/strict"
import { EVENT_TYPES, isEventType, isSharedUserId, sanitizePayload } from "../src/lib/events/record"

test("tài khoản khách và hệ thống dùng chung không được ghi hành vi", () => {
  assert.equal(isSharedUserId("11111111-1111-1111-1111-111111111111"), true)
  assert.equal(isSharedUserId("00000000-0000-0000-0000-000000000000"), true)
  assert.equal(isSharedUserId("a1b2c3d4-0000-4000-8000-000000000001"), false)
})
import { isStageId, STAGE_IDS } from "../src/lib/personalization/types"

test("isEventType chỉ nhận loại sự kiện đã khai báo", () => {
  for (const t of EVENT_TYPES) assert.equal(isEventType(t), true)
  assert.equal(isEventType("hack"), false)
  assert.equal(isEventType(42), false)
})

test("sanitizePayload cắt chuỗi dài, bỏ ký tự điều khiển, giới hạn độ sâu", () => {
  const p = sanitizePayload({ query: "a\u0000b" + "x".repeat(900), deep: { a: { b: { c: { d: 1 } } } }, n: NaN })
  assert.equal(typeof p.query, "string")
  assert.ok((p.query as string).length <= 500)
  assert.ok(!(p.query as string).includes("\u0000"))
  assert.equal(p.n, null)
  assert.ok(!JSON.stringify(p).includes('"d":1'), "độ sâu > 4 phải bị bỏ")
})

test("sanitizePayload: payload quá lớn → {_truncated:true}; không phải object → {}", () => {
  const big: Record<string, unknown> = {}
  for (let i = 0; i < 40; i++) big[`k${i}`] = "y".repeat(400)
  assert.deepEqual(sanitizePayload(big), { _truncated: true })
  assert.deepEqual(sanitizePayload("x"), {})
  assert.deepEqual(sanitizePayload([1, 2]), {})
  assert.deepEqual(sanitizePayload(null), {})
})

test("isStageId khớp 6 giai đoạn vòng đời", () => {
  assert.equal(STAGE_IDS.length, 6)
  assert.equal(isStageId("review"), true)
  assert.equal(isStageId("review2"), false)
})
