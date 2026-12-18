import { test } from "node:test"
import assert from "node:assert/strict"
import { createRateLimitKeyGenerator } from "../src/lib/rate-limit-key"

const U1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
const U2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
const GUEST = "11111111-1111-1111-1111-111111111111"
const req = (ip: string, cookie?: string) => ({ ip, headers: cookie ? { cookie } : {} }) as any

test("không có cookie phiên → khoá theo IP", async () => {
  const k = createRateLimitKeyGenerator(async () => U1)
  assert.equal(await k(req("1.2.3.4")), "ip:1.2.3.4")
  assert.equal(await k(req("1.2.3.4", "theme=dark")), "ip:1.2.3.4")
})

test("hai người đăng nhập cùng IP có khoá khác nhau", async () => {
  const k = createRateLimitKeyGenerator(async (c) => (c.includes("tokA") ? U1 : U2))
  const a = await k(req("9.9.9.9", "next-auth.session-token=tokA"))
  const b = await k(req("9.9.9.9", "__Secure-next-auth.session-token=tokB"))
  assert.equal(a, `u:${U1}`)
  assert.equal(b, `u:${U2}`)
})

test("khách dùng chung, cookie giả, lỗi kiểm tra → quay về IP", async () => {
  assert.equal(await createRateLimitKeyGenerator(async () => GUEST)(req("5.5.5.5", "next-auth.session-token=x")), "ip:5.5.5.5")
  assert.equal(await createRateLimitKeyGenerator(async () => null)(req("5.5.5.5", "next-auth.session-token=fake")), "ip:5.5.5.5")
  assert.equal(await createRateLimitKeyGenerator(async () => { throw new Error("bad") })(req("5.5.5.5", "next-auth.session-token=x")), "ip:5.5.5.5")
  assert.equal(await createRateLimitKeyGenerator(async () => "khong-phai-uuid")(req("5.5.5.5", "next-auth.session-token=x")), "ip:5.5.5.5")
})

test("kết quả kiểm tra được nhớ 60 giây rồi kiểm tra lại", async () => {
  let calls = 0, t = 1000
  const k = createRateLimitKeyGenerator(async () => { calls++; return U1 }, () => t)
  const r = req("7.7.7.7", "next-auth.session-token=tok")
  await k(r); await k(r)
  assert.equal(calls, 1)
  t += 61_000
  await k(r)
  assert.equal(calls, 2)
})
