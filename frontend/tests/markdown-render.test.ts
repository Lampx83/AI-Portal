import test from "node:test"
import assert from "node:assert/strict"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import ReactMarkdown from "react-markdown"
import * as plugins from "../lib/markdown-plugins"

const p = plugins as Record<string, any>
const remark = Object.entries(p).find(([k, v]) => /remark/i.test(k) && Array.isArray(v))![1]
const rehype = Object.entries(p).find(([k, v]) => /rehype/i.test(k) && Array.isArray(v))![1]
const html = (md: string) => renderToStaticMarkup(createElement(ReactMarkdown, { remarkPlugins: remark, rehypePlugins: rehype } as any, md))

test("công thức trong dòng và công thức đứng riêng hiện bằng KaTeX, không báo lỗi", () => {
  const out = html("Hệ số $\\alpha = \\frac{k}{k-1}$ và\n\n$$\n\\bar{x} = \\frac{1}{n}\\sum_{i=1}^{n} x_i\n$$\n")
  assert.equal((out.match(/class="katex"/g) ?? []).length, 2)
  assert.match(out, /katex-display/)
  assert.doesNotMatch(out, /katex-error/)
})

test("công thức sai cú pháp không làm hỏng cả câu trả lời", () => {
  const out = html("Trước $\\frac{1$ sau")
  assert.match(out, /Trước/)
  assert.match(out, /sau/)
})

test("mã độc trong nội dung vẫn bị loại, bảng và chữ đậm vẫn hiện", () => {
  const out = html("**đậm** <script>alert(1)</script> [x](javascript:alert(1))\n\n| a | b |\n|---|---|\n| 1 | 2 |\n")
  assert.doesNotMatch(out, /<script|javascript:/)
  assert.match(out, /<strong>đậm<\/strong>/)
  assert.match(out, /<table>/)
})
