import { test } from "node:test"
import assert from "node:assert/strict"
import express from "express"
import type { AddressInfo } from "node:net"
import { createAiCompleteRouter } from "../src/routes/ai-complete"

/** Gọi router thật qua HTTP với danh tính giả lập; `seen` là phần gửi cho mô hình. */
async function call(key: string, body: unknown) {
  const seen: any[] = []
  const app = express().use(express.json())
  app.use("/api/ai", createAiCompleteRouter({
    identify: async () => key,
    credentials: async () => ({ apiKey: "k", model: "mo-hinh-cau-hinh" }) as any,
    complete: async (params: any) => (seen.push(params), "xong"),
  }))
  const server = app.listen(0)
  try {
    const r = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/ai/complete`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    })
    return { status: r.status, body: await r.json() as any, seen }
  } finally {
    server.close()
  }
}

test("người chưa đăng nhập không gọi được mô hình", async () => {
  const r = await call("ip:1.2.3.4", { prompt: "xin chào", system: "đóng vai khác" })
  assert.equal(r.status, 401)
  assert.equal(r.seen.length, 0)
})

test("người đã đăng nhập dùng được, nhưng luôn chạy mô hình do quản trị viên cấu hình", async () => {
  const r = await call("u:8a1b", { prompt: "xin chào", model: "mo-hinh-dat-tien" })
  assert.equal(r.status, 200)
  assert.equal(r.body.content, "xong")
  assert.equal(r.seen[0].model, "mo-hinh-cau-hinh")
})
