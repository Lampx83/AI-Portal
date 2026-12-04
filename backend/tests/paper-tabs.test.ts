/** Công cụ tra cứu bài báo: một ô tìm chung mọi nguồn, màn quản lý kho, và bật/tắt nguồn (frontend/lib/paper-tabs.ts). */
import { test } from "node:test"
import assert from "node:assert/strict"
import { activeSources, literatureRedirect, paperToolHref, parsePaperView, sourceTabs, toggleSource } from "../../frontend/lib/paper-tabs"

test("mặc định là ô tìm chung; chỉ ?tab=store mới mở màn quản lý kho", () => {
  assert.equal(parsePaperView(null), "search")
  assert.equal(parsePaperView("store"), "store")
  assert.equal(parsePaperView("all"), "search", "liên kết cũ vẫn dùng được")
  assert.equal(parsePaperView("arxiv"), "search")
  assert.equal(parsePaperView("../../x"), "search")
})

test("địa chỉ giữ dự án và câu tìm; màn kho không mang tham số tìm", () => {
  assert.equal(paperToolHref("store", { projectId: "p1", q: "x" }), "/tools/paperfinder?tab=store")
  assert.equal(paperToolHref("search"), "/tools/paperfinder")
  const u = new URL(paperToolHref("search", { projectId: "p1", q: "kiểm toán & thuế" }), "http://x")
  assert.deepEqual([u.searchParams.get("tab"), u.searchParams.get("projectId"), u.searchParams.get("q")], [null, "p1", "kiểm toán & thuế"])
})

test("liên kết /literature cũ mở ô tìm chung, giữ câu tìm và dự án", () => {
  assert.equal(literatureRedirect(new URLSearchParams()), "/tools/paperfinder")
  const u = new URL(literatureRedirect(new URLSearchParams("q=audit&projectId=p2")), "http://x")
  assert.deepEqual([u.searchParams.get("q"), u.searchParams.get("projectId")], ["audit", "p2"])
})

test("trong bộ lọc, nguồn chưa có khoá hay chưa tích hợp thì không chọn được và nói lý do", () => {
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

test("hệ thống không có kho bài báo thì bộ lọc không nhắc tới kho", () => {
  assert.deepEqual(sourceTabs([{ id: "store", label: "Kho bài báo", configured: false, requiresKey: false }]), [])
  assert.deepEqual(sourceTabs([{ id: "store", label: "Kho ABC", configured: true, requiresKey: false }]), [{ id: "store", label: "Kho ABC", blocked: null }])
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
