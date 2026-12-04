/** Trình bày kết quả tra cứu nguồn ngoài giống kho bài báo: bảng / lưới và nút lọc (frontend/lib/literature-view.ts). */
import { test } from "node:test"
import assert from "node:assert/strict"
import { activeFilterCount, onlySource, parseResultView } from "../../frontend/lib/literature-view"

const none = { hasProject: false, hasStage: false, oaOnly: false, yearFrom: "", yearTo: "", types: [], sources: null }

test("nút lọc cho biết đang bật mấy bộ lọc để không tìm nhầm khi hộp lọc đã gập", () => {
  assert.equal(activeFilterCount(none), 0)
  assert.equal(activeFilterCount({ ...none, hasProject: true, oaOnly: true }), 2)
  assert.equal(activeFilterCount({ ...none, yearFrom: "2020", yearTo: "2024" }), 1, "khoảng năm tính là một bộ lọc")
  assert.equal(activeFilterCount({ ...none, hasStage: true, types: ["review", "book"] }), 2)
  assert.equal(activeFilterCount({ ...none, sources: { chosen: 7, total: 7 } }), 0)
  assert.equal(activeFilterCount({ ...none, sources: { chosen: 3, total: 7 } }), 1)
})

test("kiểu xem mặc định là bảng như kho bài báo; giá trị lạ trong trình duyệt thì bỏ", () => {
  assert.equal(parseResultView(null), "table")
  assert.equal(parseResultView("grid"), "grid")
  assert.equal(parseResultView("x"), "table")
})

test("bấm vào một nguồn trong thanh kết quả thì chỉ xem nguồn đó, bấm lại thì về mọi nguồn", () => {
  const all = ["store", "openalex", "crossref"]
  assert.deepEqual(onlySource(all, null, "store"), "store")
  assert.deepEqual(onlySource(all, "store", "store"), null)
  assert.deepEqual(onlySource(all, "store", "crossref"), "crossref")
  assert.deepEqual(onlySource(all, null, "la"), null, "nguồn đang tắt thì không chọn được")
})
