import { test } from "node:test"
import assert from "node:assert/strict"
import { canSkipRouter, defaultAgentAlias } from "../src/lib/agent-routing"

const mot = [{ alias: "a", routing_default: true }]
const hai = [{ alias: "b" }, { alias: "a", routing_default: true }]

test("không đặt routing_default thì giữ nguyên cách điều phối cũ", () => {
  assert.equal(defaultAgentAlias([{ alias: "a" }], {}), null)
  assert.equal(canSkipRouter([{ alias: "a" }], {}), false)
})

test("có trợ lý mặc định: nhận câu không ai nhận; chỉ bỏ bước định tuyến khi nó là trợ lý duy nhất", () => {
  assert.equal(defaultAgentAlias(hai, {}), "a")
  assert.equal(canSkipRouter(hai, {}), false)
  assert.equal(canSkipRouter(mot, undefined), true)
})

test("có tệp đính kèm thì để Trợ lý chính đọc", () => {
  const ctx = { extra_data: { document: ["https://example.com/a.pdf"] } }
  assert.equal(defaultAgentAlias(mot, ctx), null)
  assert.equal(canSkipRouter(mot, ctx), false)
  assert.equal(canSkipRouter(mot, { extra_data: { document: [] } }), true)
})
