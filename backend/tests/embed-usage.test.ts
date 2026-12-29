import { test } from "node:test"
import assert from "node:assert/strict"
import vm from "node:vm"
import { injectToolUsage, isToolUsageOn, toolUsageScript } from "../src/lib/embed-usage"
import { normalizeIncomingEvent } from "../src/routes/events"

type Ev = { type: string; objectId?: string; source?: string; payload: Record<string, unknown> }

/** Chạy đoạn mã trong một trình duyệt giả, trả về các sự kiện đã gửi. */
function runInFakeBrowser(alias: string, search = "") {
  const sent: Ev[] = []
  const listeners: Record<string, ((e: any) => void)[]> = {}
  const on = (type: string, fn: (e: any) => void) => void (listeners[type] ??= []).push(fn)
  class Anchor {
    download = ""
    clicked = 0
    click() { this.clicked++ }
  }
  const intervals: (() => void)[] = []
  const clock = { now: 1_000_000 }
  const calls: string[] = []
  const win: any = {
    location: { pathname: `/embed/${alias}/`, search, href: `https://x.vn/embed/${alias}/${search}`, origin: "https://x.vn" },
    HTMLAnchorElement: Anchor,
    URL, URLSearchParams,
    navigator: { clipboard: { writeText: async (_: string) => undefined } },
    document: { visibilityState: "visible", addEventListener: on },
    addEventListener: on,
    setInterval: (fn: () => void) => { intervals.push(fn); return 1 },
    Math,
    Date: { now: () => clock.now },
    fetch: async (url: any, init?: any) => {
      const u = String(typeof url === "string" ? url : url.url)
      if (u.endsWith("/api/events")) {
        sent.push(...JSON.parse(init.body).events)
        return { ok: true, status: 200 }
      }
      calls.push(u)
      return { ok: !u.includes("loi"), status: u.includes("loi") ? 502 : 200 }
    },
  }
  win.window = win
  const js = toolUsageScript(alias, "").replace(/^<script[^>]*>/, "").replace(/<\/script>$/, "")
  vm.runInNewContext(js, win)
  return {
    win, sent, calls, clock,
    fire: (type: string, e: any = {}) => (listeners[type] ?? []).forEach((f) => f(e)),
    tick: () => intervals.forEach((f) => f()),
    hide() { win.document.visibilityState = "hidden"; this.fire("visibilitychange") },
    Anchor,
  }
}

test("mặc định tắt; chỉ bật khi cấu hình ghi on", () => {
  assert.equal(isToolUsageOn(undefined), false)
  assert.equal(isToolUsageOn("true"), false)
  assert.equal(isToolUsageOn("on"), true)
})

test("chèn một lần vào head, không chèn cho Học liệu (đã có nhật ký riêng)", () => {
  const html = "<html><head></head><body></body></html>"
  const out = injectToolUsage(html, "quantis", "")
  assert.match(out, /<head><script data-portal-usage>/)
  assert.equal(injectToolUsage(out, "quantis", ""), out)
  assert.equal(injectToolUsage(html, "hoclieu", ""), html)
})

test("ghi lượt chạy công cụ: chỉ đường dẫn đã bỏ mã, trạng thái, thời gian; không ghi nội dung", async () => {
  const b = runInFakeBrowser("quantis")
  await b.win.fetch("/api/apps/quantis/projects/3f2c0f7e-1111-4222-8333-123456789abc/analyze?q=bi-mat", { method: "POST", body: "NOIDUNG" })
  await b.win.fetch("/api/apps/quantis/loi/ai/ask", { method: "POST", body: "NOIDUNG" })
  await b.win.fetch("/api/apps/quantis/projects", { method: "GET" })
  await b.win.fetch("/api/apps/quantis/projects/12", { method: "PUT", body: "tự lưu" })
  b.hide()
  const runs = b.sent.filter((e) => e.type === "tool_result_shown")
  assert.deepEqual(runs.map((e) => [e.payload.op, e.payload.ok, e.payload.status]), [
    ["projects/:id/analyze", true, 200],
    ["loi/ai/ask", false, 502],
  ])
  assert.match(String(runs[0].payload.rid), /^[a-z0-9]{4,12}$/)
  assert.equal(runs[0].source, "embed:quantis")
  assert.equal(b.calls.length, 4, "vẫn gọi đủ bốn yêu cầu của công cụ")
  assert.doesNotMatch(JSON.stringify(b.sent), /NOIDUNG|bi-mat|3f2c0f7e/)
})

test("ghi xuất, chép, in; không ghi tên tệp hay chữ đã chép", async () => {
  const b = runInFakeBrowser("writium")
  const a = new b.Anchor()
  a.download = "Luan van Nguyen Van A.docx"
  a.click()
  assert.equal(a.clicked, 1)
  await b.win.navigator.clipboard.writeText("doan van rieng")
  b.fire("beforeprint")
  b.hide()
  const acts = b.sent.filter((e) => e.type === "tool_result_action").map((e) => e.payload)
  assert.deepEqual(acts, [{ action: "export", format: "docx" }, { action: "copy", via: "button" }, { action: "print" }])
  assert.doesNotMatch(JSON.stringify(b.sent), /Nguyen|rieng/)
})

test("chép trong ô đang soạn không tính là chép kết quả", () => {
  const b = runInFakeBrowser("writium")
  b.fire("copy", { target: { tagName: "TEXTAREA" } })
  b.fire("copy", { target: { tagName: "DIV", isContentEditable: true } })
  b.fire("copy", { target: { tagName: "P" } })
  b.hide()
  assert.equal(b.sent.filter((e) => e.type === "tool_result_action").length, 1)
})

test("thời gian hoạt động: chỉ tính khi trang đang hiện và có thao tác trong 60 giây", () => {
  const b = runInFakeBrowser("quantis")
  b.fire("pointerdown")
  for (let i = 0; i < 30; i++) { b.clock.now += 5000; b.tick() } // 150 giây, thao tác ở giây 0
  b.hide()
  const total = b.sent.filter((e) => e.type === "tool_active").reduce((n, e) => n + Number(e.payload.seconds), 0)
  assert.ok(total >= 55 && total <= 65, String(total))
})

test("trang trả lời khảo sát mở từ link chia sẻ: không ghi gì", async () => {
  const b = runInFakeBrowser("surveylab", "?respond=abc")
  await b.win.fetch("/api/apps/surveylab/ai/ask", { method: "POST" })
  b.hide()
  assert.equal(b.sent.length, 0)
})

test("máy chủ chỉ giữ các khoá đã khai của ba loại mới", () => {
  const e = normalizeIncomingEvent({
    type: "tool_result_action", objectType: "tool", objectId: "quantis", source: "embed:quantis",
    payload: { action: "export", format: "docx", title: "Luận văn của A", text: "riêng" },
  })
  assert.deepEqual(e?.payload, { action: "export", format: "docx" })
  assert.equal(normalizeIncomingEvent({ type: "tool_result_action", payload: { action: "la" } }), null)
  assert.deepEqual(normalizeIncomingEvent({ type: "tool_active", payload: { seconds: 99999 } })?.payload, { seconds: 600 })
  assert.deepEqual(normalizeIncomingEvent({ type: "search", payload: { query: "x", tuỳ: 1 } })?.payload, { query: "x", tuỳ: 1 }, "loại cũ giữ nguyên")
})

test("xuất kết quả nào thì gắn mã của lượt chạy thành công gần nhất", async () => {
  const b = runInFakeBrowser("quantis")
  b.fire("beforeprint")
  await b.win.fetch("/api/apps/quantis/analyze", { method: "POST" })
  await b.win.fetch("/api/apps/quantis/loi/analyze", { method: "POST" })
  b.fire("beforeprint")
  b.hide()
  const run = b.sent.find((e) => e.type === "tool_result_shown" && e.payload.ok)
  const [before, after] = b.sent.filter((e) => e.type === "tool_result_action")
  assert.equal(before.payload.rid, undefined)
  assert.equal(after.payload.rid, run?.payload.rid)
  assert.deepEqual(normalizeIncomingEvent({ type: "tool_result_action", payload: after.payload })?.payload, after.payload)
})
