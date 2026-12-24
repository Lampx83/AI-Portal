import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import vm from "node:vm"
import { HOLIDAY_SKIP, holidayScripts } from "../lib/holiday-decor"

const pub = path.join(process.cwd(), "public")

test("chọn bộ hình theo nơi triển khai", () => {
  assert.deepEqual(holidayScripts(""), ["/le-hoi.js"])
  assert.deepEqual(holidayScripts(" Research "), ["/le-hoi-rieng/research.js", "/le-hoi.js"])
  assert.deepEqual(holidayScripts("off"), [])
  assert.deepEqual(holidayScripts("../x"), ["/le-hoi.js"])
})

test("bỏ qua trang quản trị, trang nhúng, trang cần tập trung, kể cả khi có basePath", () => {
  const skip = new RegExp(HOLIDAY_SKIP, "i")
  for (const p of ["/admin", "/tuyen-sinh/admin/x", "/embed/annota", "/library/assistant-embed/central", "/widget-embed/central", "/tools/hoclieu", "/tuyen-sinh/tools/quy-doi", "/setup"]) assert.ok(skip.test(p), p)
  for (const p of ["/welcome", "/tuyen-sinh/assistants/central", "/tools/quantis", "/tools", "/login"]) assert.ok(!skip.test(p), p)
})

test("mọi bộ hình riêng nạp được và khai đúng tên dịp lễ", () => {
  const ids = ["chung", "noel", "tet", "8-3", "2-9", "trung-thu", "20-11"]
  const draw = new Proxy({ f: (v: number) => Math.round(v * 10) / 10, rng: () => () => 0.5 } as Record<string, unknown>, { get: (t, k: string) => t[k] ?? (() => "") })
  for (const file of fs.readdirSync(path.join(pub, "le-hoi-rieng")).filter((n) => n.endsWith(".js"))) {
    const window: { LE_HOI_RIENG?: (l: unknown) => Record<string, unknown> } = {}
    vm.runInNewContext(fs.readFileSync(path.join(pub, "le-hoi-rieng", file), "utf8"), { window, Math, document: { querySelector: () => null }, innerWidth: 1440, innerHeight: 900, location: { pathname: "/welcome" } })
    const sets = window.LE_HOI_RIENG?.(draw) ?? {}
    assert.ok(Object.keys(sets).length > 0, file)
    for (const k of Object.keys(sets)) assert.ok(ids.includes(k), `${file}: ${k}`)
  }
})
