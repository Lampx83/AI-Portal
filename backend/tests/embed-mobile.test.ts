import { test } from "node:test"
import assert from "node:assert/strict"
import { injectMobileFieldStyle } from "../src/lib/embed-mobile"

test("chèn kiểu ô nhập cho điện thoại vào cuối head, một lần", () => {
  const html = "<html><head><link rel=\"stylesheet\" href=\"a.css\"></head><body></body></html>"
  const out = injectMobileFieldStyle(html)
  assert.match(out, /a\.css"><style data-portal-mobile>[\s\S]*font-size:16px!important[\s\S]*<\/style><\/head>/)
  assert.equal(injectMobileFieldStyle(out), out)
})

test("chỉ áp cho màn cảm ứng hẹp, không đụng ô chọn và thanh trượt", () => {
  const out = injectMobileFieldStyle("<head></head>")
  assert.match(out, /@media \(max-width:767px\) and \(pointer:coarse\)/)
  for (const type of ["checkbox", "radio", "range", "color"]) assert.ok(out.includes(`:not([type=${type}])`), type)
})

test("trang không có head thì giữ nguyên", () => {
  assert.equal(injectMobileFieldStyle("<p>x</p>"), "<p>x</p>")
})
