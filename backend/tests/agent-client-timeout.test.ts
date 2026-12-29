import { test } from "node:test"
import assert from "node:assert/strict"
import http from "node:http"
import type { AddressInfo } from "node:net"
import { AGENT_ASK_TIMEOUT_MS, callAgentAsk } from "../src/lib/orchestrator/agent-client"

async function voiMay(xuLy: http.RequestListener, chay: (base: string) => Promise<void>) {
  const srv = http.createServer(xuLy)
  await new Promise<void>((ok) => srv.listen(0, "127.0.0.1", ok))
  try {
    await chay(`http://127.0.0.1:${(srv.address() as AddressInfo).port}`)
  } finally {
    srv.closeAllConnections()
    await new Promise((ok) => srv.close(ok))
  }
}

test("trợ lý con chậm: hết giờ thì dừng, không gọi lại lần hai", async () => {
  let lan = 0
  await voiMay(() => { lan++ }, async (base) => {
    const r = await callAgentAsk("a", base, { prompt: "x" }, 1, 2000)
    assert.equal(r.ok, false)
    assert.equal(r.error, "timeout")
    assert.equal(lan, 1)
  })
})

test("trợ lý con lỗi 500: vẫn thử lại một lần", async () => {
  let lan = 0
  await voiMay((_req, res) => {
    lan++
    res.writeHead(lan === 1 ? 500 : 200, { "Content-Type": "application/json" })
    res.end(JSON.stringify({ content_markdown: "xong" }))
  }, async (base) => {
    const r = await callAgentAsk("a", base, { prompt: "x" })
    assert.equal(r.ok, true)
    assert.equal(lan, 2)
  })
})

test("thời gian chờ đủ cho trợ lý gọi mô hình vài lần, vẫn dưới hạn của giao diện", () => {
  assert.ok(AGENT_ASK_TIMEOUT_MS >= 60_000 && AGENT_ASK_TIMEOUT_MS < 110_000)
})
