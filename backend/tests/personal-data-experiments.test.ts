import { test } from "node:test"
import assert from "node:assert/strict"
import { assignArm, parseBool, parseRatio, stableUnit, DEFAULT_CONTROL_RATIO } from "../src/lib/experiments"
import { allowRate, resetRateLimits } from "../src/lib/events/rate"

const U = (n: number) => `a1b2c3d4-0000-4000-8000-${String(n).padStart(12, "0")}`

test("stableUnit ổn định, trong [0,1), không phân biệt hoa/thường của UUID", () => {
  const a = stableUnit(U(1), "personalized_search")
  assert.equal(a, stableUnit(U(1), "personalized_search"))
  assert.equal(a, stableUnit(U(1).toUpperCase(), "personalized_search"))
  assert.ok(a >= 0 && a < 1)
  assert.notEqual(a, stableUnit(U(1), "khac"))
})

test("assignArm: ratio 0 → tất cả personalized; ratio 1 → tất cả control", () => {
  for (let i = 0; i < 200; i++) {
    assert.equal(assignArm(U(i), "e", 0), "personalized")
    assert.equal(assignArm(U(i), "e", 1), "control")
  }
})

test("assignArm: tỷ lệ gần đúng với ratio (n=4000, dung sai 4%)", () => {
  for (const ratio of [0.5, 0.2]) {
    let control = 0
    const n = 4000
    for (let i = 0; i < n; i++) if (assignArm(U(i), "personalized_search", ratio) === "control") control++
    assert.ok(Math.abs(control / n - ratio) < 0.04, `ratio ${ratio}: thực tế ${control / n}`)
  }
})

test("parseRatio / parseBool", () => {
  assert.equal(parseRatio(""), DEFAULT_CONTROL_RATIO)
  assert.equal(parseRatio("abc"), DEFAULT_CONTROL_RATIO)
  assert.equal(parseRatio("0.3"), 0.3)
  assert.equal(parseRatio(5), 1)
  assert.equal(parseRatio(-1), 0)
  assert.equal(parseBool("true"), true)
  assert.equal(parseBool("TRUE"), true)
  assert.equal(parseBool("false"), false)
  assert.equal(parseBool(undefined), false)
})

test("allowRate: cửa sổ cố định, tính theo chi phí", () => {
  resetRateLimits()
  const t0 = 1_000_000
  assert.equal(allowRate("k", 5, 1000, 3, t0), true)
  assert.equal(allowRate("k", 5, 1000, 3, t0 + 10), false)
  assert.equal(allowRate("k", 5, 1000, 2, t0 + 20), true)
  assert.equal(allowRate("k", 5, 1000, 1, t0 + 30), false)
  assert.equal(allowRate("k", 5, 1000, 1, t0 + 1500), true) // sang cửa sổ mới
  assert.equal(allowRate("x", 5, 1000, 6, t0), false) // chi phí vượt trần
})
