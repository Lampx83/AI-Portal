import { test } from "node:test"
import assert from "node:assert/strict"
import { agentHistoryWindow, clipHistory, shrinkText, droppedUserTurns } from "../src/lib/history-clip"

const T = (role: string, n: number, ch = "a") => ({ role, content: ch.repeat(n) })

test("câu trả lời gần nhất dài hơn ngân sách cũ (6.000) KHÔNG làm lịch sử rỗng", () => {
  const h = [T("user", 200), T("assistant", 7000), T("user", 100)]
  const out = clipHistory(h)
  assert.equal(out.length, 3)
  assert.ok(out[1].content.length <= 4500)
  assert.ok(out[1].content.includes("đã rút gọn"))
})

test("giữ thứ tự và nội dung gốc khi ngắn", () => {
  const h = [{ role: "user", content: "Xin chào" }, { role: "assistant", content: "Chào bạn" }]
  assert.deepEqual(clipHistory(h), h)
})

test("loại lượt cũ khi hết ngân sách nhưng luôn giữ 2 lượt gần nhất", () => {
  const h = [T("user", 3000), T("assistant", 4500), T("user", 3000), T("assistant", 4500), T("user", 3000), T("assistant", 4500)]
  const out = clipHistory(h, { maxChars: 9000 })
  assert.ok(out.length >= 2 && out.length < 6)
  assert.equal(out[out.length - 1].role, "assistant")
  assert.equal(out[out.length - 1].content.length, 4500)
})

test("rút gọn giữ đầu và cuối", () => {
  const s = "ĐẦU" + "x".repeat(5000) + "CUỐI"
  const r = shrinkText(s, 1000)
  assert.ok(r.length <= 1000)
  assert.ok(r.startsWith("ĐẦU") && r.endsWith("CUỐI"))
})

test("không sửa mảng gốc, lượt không đổi giữ nguyên tham chiếu", () => {
  const h = [T("user", 10), T("assistant", 10)]
  const out = clipHistory(h)
  assert.equal(out[0], h[0])
})

test("lời người dùng ở lượt bị cắt vẫn được giữ lại để trợ lý không quên dữ kiện (M06)", () => {
  const h = [{ role: "user", content: "Mã số phiếu khảo sát thử của tôi là KS-7391." }, T("assistant", 4500), T("user", 50), T("assistant", 4500), T("user", 50), T("assistant", 4500)]
  const kept = clipHistory(h, { maxChars: 9000 })
  assert.ok(!kept.some((t) => t.content.includes("KS-7391")))
  assert.ok(droppedUserTurns(h, kept)[0].includes("KS-7391"))
  assert.deepEqual(droppedUserTurns(h, h), [])
})

test("lời người dùng giữ lại có giới hạn, ưu tiên lượt mới nhưng không bỏ lượt đầu", () => {
  const h = Array.from({ length: 60 }, (_, i) => ({ role: "user", content: `lượt ${i} ` + "x".repeat(400) }))
  const out = droppedUserTurns(h, h.slice(-2), 2000)
  assert.ok(out.join("").length <= 2300)
  assert.ok(out[0].startsWith("lượt 0 ") && out[out.length - 1].startsWith("lượt 57 "))
})

test("cửa sổ gửi trợ lý: giữ nguyên 10 lượt gần nhất, lượt cũ chỉ giữ lời người dùng", () => {
  const h = Array.from({ length: 24 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: `lượt ${i}` }))
  h[0].content = "Số nội bộ của tôi là 2718. " + "x".repeat(900)
  const out = agentHistoryWindow(h)
  assert.deepEqual(out.slice(-10), h.slice(-10))
  assert.equal(out.length, 17)
  assert.ok(out.slice(0, 7).every((t) => t.role === "user" && t.content.length <= 400))
  assert.ok(out[0].content.includes("2718"))
})

test("cửa sổ gửi trợ lý: hội thoại ngắn không đổi", () => {
  const h = [{ role: "user", content: "a" }, { role: "assistant", content: "b" }]
  assert.deepEqual(agentHistoryWindow(h), h)
})
