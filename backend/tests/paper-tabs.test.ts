/** Tab trong công cụ tra cứu bài báo: kho bài báo, tất cả nguồn ngoài, và mỗi nguồn một tab (frontend/lib/paper-tabs.ts). */
import { test } from "node:test"
import assert from "node:assert/strict"
import { activeSources, literatureRedirect, paperToolHref, parsePaperTab, showSourceControls, sourceTabs, toggleSource } from "../../frontend/lib/paper-tabs"

test("đọc tab từ địa chỉ; giá trị lạ hay trống thì về kho bài báo", () => {
  assert.equal(parsePaperTab("all"), "all")
  assert.equal(parsePaperTab("arxiv"), "arxiv")
  assert.equal(parsePaperTab(null), "store")
  assert.equal(parsePaperTab("../../x"), "store")
  assert.equal(parsePaperTab("library"), "library", "nguồn «thư viện» có tab riêng, khác kho bài báo")
})

test("địa chỉ của tab giữ dự án và câu tìm; kho bài báo không mang tham số", () => {
  assert.equal(paperToolHref("store", { projectId: "p1", q: "x" }), "/tools/paperfinder")
  assert.equal(paperToolHref("all"), "/tools/paperfinder?tab=all")
  const u = new URL(paperToolHref("crossref", { projectId: "p1", q: "kiểm toán & thuế" }), "http://x")
  assert.deepEqual([u.searchParams.get("tab"), u.searchParams.get("projectId"), u.searchParams.get("q")], ["crossref", "p1", "kiểm toán & thuế"])
})

test("liên kết /literature cũ chuyển sang tab «tất cả nguồn», giữ câu tìm và dự án", () => {
  assert.equal(literatureRedirect(new URLSearchParams()), "/tools/paperfinder?tab=all")
  const u = new URL(literatureRedirect(new URLSearchParams("q=audit&projectId=p2")), "http://x")
  assert.deepEqual([u.searchParams.get("tab"), u.searchParams.get("q"), u.searchParams.get("projectId")], ["all", "audit", "p2"])
})

test("mỗi nguồn một tab; nguồn chưa có khoá hay chưa tích hợp thì khoá tab và nói lý do", () => {
  const tabs = sourceTabs([
    { id: "openalex", label: "OpenAlex", configured: true, requiresKey: false },
    { id: "core", label: "CORE", configured: false, requiresKey: true },
    { id: "library", label: "Thư viện (chờ tích hợp)", configured: false, requiresKey: false },
    { id: "la-lung", label: "?", configured: true, requiresKey: false },
  ])
  assert.deepEqual(tabs, [
    { id: "openalex", label: "OpenAlex", blocked: null },
    { id: "core", label: "CORE", blocked: "needs_key" },
    { id: "library", label: "Thư viện (chờ tích hợp)", blocked: "off" },
  ])
})

test("dấu ✓: mặc định bật mọi nguồn dùng được; tắt/bật được, không tắt được nguồn cuối cùng", () => {
  const tabs = sourceTabs([
    { id: "openalex", label: "OpenAlex", configured: true, requiresKey: false },
    { id: "crossref", label: "Crossref", configured: true, requiresKey: false },
    { id: "core", label: "CORE", configured: false, requiresKey: true },
  ])
  assert.deepEqual(activeSources(tabs, []), ["openalex", "crossref"])
  const off = toggleSource(tabs, [], "openalex")
  assert.deepEqual(activeSources(tabs, off), ["crossref"])
  assert.deepEqual(toggleSource(tabs, off, "crossref"), off, "phải còn ít nhất một nguồn")
  assert.deepEqual(toggleSource(tabs, off, "openalex"), [])
  assert.deepEqual(toggleSource(tabs, [], "core"), [], "nguồn chưa có khoá không bật/tắt được")
  assert.deepEqual(activeSources(tabs, ["openalex", "crossref"]), ["openalex", "crossref"], "danh sách tắt cũ làm trống hết thì bỏ qua")
})

test("hàng nguồn ngoài (dấu ✓, khoá API) chỉ hiện khi đang ở phần nguồn ngoài, không hiện ở kho bài báo", () => {
  assert.equal(showSourceControls("store"), false)
  assert.equal(showSourceControls("all"), true)
  assert.equal(showSourceControls("crossref"), true, "đang ở tab một nguồn thì vẫn chuyển và bật/tắt được các nguồn")
})
