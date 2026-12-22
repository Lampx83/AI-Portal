import test from "node:test"
import assert from "node:assert/strict"
import { buildHomeMetadata, resolveDocumentTitle } from "../lib/page-metadata"
import { fetchForRender, prerenderRevalidate } from "../lib/prerender-revalidate"

const org = "Đại học Kinh tế Quốc dân"

test("trang chủ: ghép tên hệ thống với câu mô tả khi còn trong độ dài Google hiển thị", () => {
  const m = buildHomeMetadata({ systemName: "Library", systemSubtitle: "Hệ thống AI hỗ trợ thư viện", orgName: org })
  assert.equal(m.title, "Library - Hệ thống AI hỗ trợ thư viện")
})

test("trang chủ: ghép quá dài thì chỉ giữ tên hệ thống", () => {
  const m = buildHomeMetadata({
    systemName: "Hệ thống AI hỗ trợ tuyển sinh",
    systemSubtitle: "Nền tảng trí tuệ nhân tạo phục vụ tuyển sinh tại ĐH KTQD (NEU)",
    orgName: org,
  })
  assert.equal(m.title, "Hệ thống AI hỗ trợ tuyển sinh")
})

test("trang chủ: biến môi trường của từng nơi triển khai thắng mọi giá trị khác", () => {
  const m = buildHomeMetadata({
    systemName: "Research", systemSubtitle: "x", orgName: org, envTitle: " Tiêu đề riêng ", envDescription: "Mô tả riêng.",
  })
  assert.equal(m.title, "Tiêu đề riêng")
  assert.equal(m.description, "Mô tả riêng.")
})

test("mô tả trang chủ nối câu giới thiệu với tên đơn vị, không lặp khi đã có", () => {
  const a = buildHomeMetadata({ systemName: "Library", systemSubtitle: "Hệ thống AI hỗ trợ thư viện", orgName: org })
  assert.equal(a.description, "Hệ thống AI hỗ trợ thư viện. Đại học Kinh tế Quốc dân.")
  const b = buildHomeMetadata({
    systemName: "Research", systemSubtitle: "Hệ thống nghiên cứu (AI)", pageSubtitle: "Nền tảng phục vụ nghiên cứu tại Đại học Kinh tế Quốc dân", orgName: org,
  })
  assert.equal(b.description, "Hệ thống nghiên cứu (AI). Nền tảng phục vụ nghiên cứu tại Đại học Kinh tế Quốc dân.")
})

test("không có cấu hình gì vẫn ra tiêu đề dùng được", () => {
  const m = buildHomeMetadata({ systemName: "AI Portal", orgName: "" })
  assert.equal(m.title, "AI Portal")
  assert.equal(m.description, "AI Portal.")
})

test("giữ nguyên tiêu đề riêng của trang do máy chủ dựng", () => {
  assert.equal(resolveDocumentTitle("Tra cứu bài báo - Research", "Research", "AI Portal"), null)
  assert.equal(resolveDocumentTitle("Research", "Research", "AI Portal"), null)
})

test("máy chủ chưa lấy được tên hệ thống thì chỉ thay phần tên mặc định", () => {
  assert.equal(resolveDocumentTitle("AI Portal", "Research", "AI Portal"), "Research")
  assert.equal(resolveDocumentTitle("Đăng nhập - AI Portal", "Research", "AI Portal"), "Đăng nhập - Research")
  assert.equal(resolveDocumentTitle("", "Research", "AI Portal"), "Research")
})

test("chưa có tên hệ thống thì không đụng tới tiêu đề", () => {
  assert.equal(resolveDocumentTitle("AI Portal", "", "AI Portal"), null)
})

test("câu mô tả đã mở đầu bằng tên hệ thống thì không ghép lặp tên", () => {
  const m = buildHomeMetadata({ systemName: "AI Portal", systemSubtitle: "AI Portal: nền tảng vận hành AI", orgName: "" })
  assert.equal(m.title, "AI Portal: nền tảng vận hành AI")
})

test("trang dựng lúc build hết hạn ngay, trang dựng khi đang chạy giữ đúng thời gian đã đặt", () => {
  assert.equal(prerenderRevalidate(300, "phase-production-build"), 1)
  assert.equal(prerenderRevalidate(300, "phase-production-server"), 300)
  assert.equal(prerenderRevalidate(300, undefined), 300)
})

/** Ghi lại các lần gọi; mỗi lần trả kết quả kế tiếp trong danh sách ("lỗi" = không kết nối được). */
function fakeFetch(results: (number | "lỗi")[]) {
  const revalidates: unknown[] = []
  const doFetch = async (_url: string, init: { next: { revalidate: number } }) => {
    revalidates.push(init.next.revalidate)
    const r = results[revalidates.length - 1]
    if (r === "lỗi") throw new Error("ECONNREFUSED")
    return new Response("{}", { status: r })
  }
  return { doFetch, revalidates }
}

test("backend trả lời thì chỉ gọi một lần, trang giữ đủ thời gian", async () => {
  const f = fakeFetch([200])
  assert.equal((await fetchForRender("http://b/x", 300, 3000, f.doFetch))?.status, 200)
  assert.deepEqual(f.revalidates, [300])
})

test("backend đang khởi động: gọi lại với thời gian giữ ngắn để trang sớm được dựng lại", async () => {
  const f = fakeFetch(["lỗi", "lỗi"])
  assert.equal(await fetchForRender("http://b/x", 300, 3000, f.doFetch), null)
  assert.deepEqual(f.revalidates, [300, 5])
  const g = fakeFetch([503, 200])
  assert.equal((await fetchForRender("http://b/x", 300, 3000, g.doFetch))?.status, 200)
})

test("backend trả 4xx là câu trả lời thật, không gọi lại", async () => {
  const f = fakeFetch([404])
  assert.equal(await fetchForRender("http://b/x", 300, 3000, f.doFetch), null)
  assert.deepEqual(f.revalidates, [300])
})
