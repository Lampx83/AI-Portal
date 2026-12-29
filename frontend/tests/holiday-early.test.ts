import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import vm from "node:vm"
import { HOLIDAY_SKIP, holidayEarlyScript, holidayScripts } from "../lib/holiday-decor"

const pub = path.join(process.cwd(), "public")
const read = (p: string) => fs.readFileSync(path.join(pub, p), "utf8")
const sets = fs.readdirSync(path.join(pub, "le-hoi-rieng")).filter((n) => n.endsWith(".js")).map((n) => n.slice(0, -3))
const MAIN = read("le-hoi.js")

type Opt = { day: string; path?: string; search?: string; off?: string; base?: string; framed?: boolean; main?: boolean }

/** Trình duyệt tối giản: chạy đoạn mã sớm rồi le-hoi.js thật theo đúng thứ tự tải trang, ghi lại bảng màu ở từng lúc. */
function load(set: string, o: Opt) {
  const at = Date.parse(o.day.length > 10 ? o.day : `${o.day}T05:00:00Z`)
  class FakeDate extends Date {
    constructor(...a: unknown[]) { super(...((a.length ? a : [at]) as [number])) }
    static now() { return at }
  }
  class Sheet { css = ""; replaceSync(c: string) { this.css = c } }
  const ready: (() => void)[] = [], timers: (() => void)[] = [], errors: unknown[] = []
  const kho: Record<string, string> = o.off ? { [`le-hoi-off:${o.base || ""}/`]: o.off } : {}
  const store = { getItem: (k: string) => kho[k] ?? null, setItem: (k: string, v: string) => { kho[k] = v }, removeItem: (k: string) => { delete kho[k] } }
  const document: Record<string, unknown> = { adoptedStyleSheets: [] as Sheet[], readyState: "loading", querySelector: () => null, documentElement: { lang: "vi" }, addEventListener() {} }
  const g: Record<string, unknown> = {
    document, navigator: {}, localStorage: store, sessionStorage: { getItem: () => null, setItem() {} }, CSSStyleSheet: Sheet, Date: FakeDate, URL, innerWidth: 1440, innerHeight: 900,
    location: { pathname: o.path || "/welcome", search: o.search || "" }, matchMedia: () => ({ matches: false }), console: { warn: (...a: unknown[]) => errors.push(a) },
    addEventListener: (k: string, f: () => void) => { if (k === "DOMContentLoaded") ready.push(f) }, setTimeout: (f: () => void) => { timers.push(f); return 1 },
  }
  document.addEventListener = g.addEventListener
  g.window = g; g.self = g; g.top = o.framed ? {} : g
  vm.createContext(g)
  const css = () => Array.from(document.adoptedStyleSheets as Sheet[], (s) => s.css)
  const early = holidayEarlyScript(set, o.base || "")
  if (early) vm.runInContext(early, g)
  const first = css()
  if (o.main !== false) for (const src of holidayScripts(set)) {
    document.currentScript = { src: `https://x.vn${o.base || ""}${src}`, dataset: { skip: HOLIDAY_SKIP } }
    vm.runInContext(read(src.slice(1)), g)
  }
  ready.forEach((f) => f())
  const taken = css()
  timers.splice(0).forEach((f) => f())
  assert.deepEqual(errors, [])
  return { first, taken, last: css() }
}

test("lần vẽ đầu đã đúng màu mà le-hoi.js sẽ dùng, mọi ngày trong 5 năm, mọi bộ hình", () => {
  let painted = 0
  for (const set of sets) for (let t = Date.UTC(2026, 11, 1); t < Date.UTC(2032, 0, 10); t += 864e5) {
    const day = new Date(t).toISOString().slice(0, 10), r = load(set, { day })
    assert.deepEqual(r.first, r.last, `${set} ${day}`)
    painted += r.first.length
  }
  assert.ok(painted > 0)
})

test("đổi dịp đúng nửa đêm theo giờ Việt Nam", () => {
  for (const [day, n] of [["2026-12-14T16:59:00Z", 0], ["2026-12-14T17:01:00Z", 1], ["2027-01-01T16:59:00Z", 1], ["2027-01-01T17:01:00Z", 0]] as const) {
    const r = load("research", { day })
    assert.equal(r.first.length, n, day)
    assert.deepEqual(r.first, r.last, day)
  }
})

test("le-hoi.js nhận màu xong thì bảng màu sớm tự gỡ, không lúc nào trống", () => {
  const r = load("research", { day: "2026-12-29" })
  assert.equal(r.first.length, 1)
  assert.deepEqual(r.taken, [r.first[0], r.first[0]])
  assert.equal(r.last.length, 1)
})

test("đã tắt, trang không trang trí, khung nhúng, ?le=0: giữ màu gốc ngay từ đầu", () => {
  const day = "2026-12-29"
  for (const base of ["", "/library"]) for (const o of [
    { off: "noel-2026" }, { path: `${base}/admin` }, { path: `${base}/tools/hoclieu/x` }, { path: `${base}/embed/annota` }, { path: `${base}/thi/1` }, { path: `${base}/quiz` }, { framed: true }, { search: "?le=0" },
  ]) {
    const r = load("research", { day, base, ...o })
    assert.deepEqual(r.first, [], JSON.stringify(o))
    assert.deepEqual(r.last, [], JSON.stringify(o))
  }
  assert.equal(load("research", { day: "2027-01-01", off: "noel-2026" }).first.length, 0)
  assert.equal(load("research", { day, off: "noel-2025" }).first.length, 1)
})

test("xem thử bằng ?le= bật được ngoài dịp và khi đã tắt", () => {
  for (const o of [{ day: "2027-06-01", search: "?le=noel" }, { day: "2026-12-29", search: "?a=1&le=noel", off: "noel-2026" }]) {
    const r = load("library", o)
    assert.equal(r.first.length, 1)
    assert.deepEqual(r.first, r.last)
  }
  assert.deepEqual(load("library", { day: "2026-12-29", search: "?le=khong-co" }).first, [])
})

test("mọi bộ hình có đổi màu đều khai màu sớm; không có màu thì không chèn gì", () => {
  for (const set of sets) for (const id of ["noel", "tet", "8-3", "2-9", "trung-thu", "20-11"]) {
    const r = load(set, { day: "2027-06-15", search: `?le=${id}` })
    assert.deepEqual(r.first, r.last, `${set} ${id}`)
  }
  for (const s of ["", "off", "khong-co", "../x"]) assert.equal(holidayEarlyScript(s, ""), "")
})

test("đoạn mã sớm ngắn, không phá thẻ script", () => {
  for (const set of sets) {
    const s = holidayEarlyScript(set, "/library")
    assert.ok(s.length < 3000, `${set} ${s.length}`)
    assert.ok(!/<\/|<!--/.test(s))
  }
  assert.ok(MAIN.length > 0)
})
