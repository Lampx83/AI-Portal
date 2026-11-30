import { test } from "node:test"
import assert from "node:assert/strict"
import {
  HrmError,
  buildHrmDirectory,
  defaultNckhPeriod,
  describeHrmError,
  fetchVienChuc,
  foldText,
  getHrmConfig,
  hrmRequest,
  isLecturerTitle,
  normEmail,
  parseHrmItems,
  userFillFromImported,
} from "../src/lib/profile/hrm"
import { setSettingsCache } from "../src/lib/settings"

// Dữ liệu mẫu GIẢ (không phải người thật), đúng tên trường theo tài liệu HRM.
const PERIOD = { from: "2024-01-01", to: "2026-11-30" }
const vienChuc = [
  { ID_NhanVien: "1", MaQuanLy: "VC001", HoTen: "Nguyễn Văn Mẫu", Email: "  Mau.NV@Example.Test ", DonViCongTac: "Khoa Công nghệ thông tin", ChucDanh: "Giảng viên chính", ChucVu: "Phó trưởng khoa", LoaiHopDong: "Biên chế", TinhTrang: "Đang làm việc", NgayVaoCoQuan: "2010-09-01" },
  { ID_NhanVien: "2", MaQuanLy: "VC002", HoTen: "Trần Thị Thử", Email: "thu.tt@example.test", DonViCongTac: "Bộ môn Hệ thống thông tin", ChucDanh: "Chuyên viên", ChucVu: "", TinhTrang: "Đang làm việc" },
  { ID_NhanVien: "3", MaQuanLy: "VC003", HoTen: "Người Trùng A", Email: "chung@example.test" },
  { ID_NhanVien: "4", MaQuanLy: "VC004", HoTen: "Người Trùng B", Email: "CHUNG@example.test" },
  { ID_NhanVien: "5", MaQuanLy: "VC005", HoTen: "Không Email", Email: "" },
  { ID_NhanVien: "6", MaQuanLy: "VC006", HoTen: "Hai Dòng", Email: "hai@example.test", ChucDanh: "Giảng viên" },
  { ID_NhanVien: "6", MaQuanLy: "VC006", HoTen: "Hai Dòng", Email: "hai@example.test", ChucDanh: "Giảng viên" },
]
const trinhDo = [
  { ID_NhanVien: "1", MaQuanLy: "VC001", HoTen: "Nguyễn Văn Mẫu", HocHam: "Phó giáo sư", HocVi: "Tiến sĩ", ChucDanhNgheNghiep: "Giảng viên chính" },
  { ID_NhanVien: "2", MaQuanLy: "VC002", HoTen: "Trần Thị Thử", HocHam: "", HocVi: "Thạc sĩ", ChucDanhNgheNghiep: "Chuyên viên" },
  { ID_NhanVien: "2", MaQuanLy: "VC002", HoTen: "Trần Thị Thử", HocHam: "", HocVi: "Cử nhân" }, // dòng thứ hai không đè giá trị đã có
]
const donVi = [
  { MaQuanLy: "K01", ID_DonVi: "10", TenDonVi: "Khoa Công nghệ thông tin", ID_DonViTrucThuoc: "1", TenDonViTrucThuoc: "Đại học Kinh tế Quốc dân" },
  { MaQuanLy: "BM02", ID_DonVi: "11", TenDonVi: "Bộ môn Hệ thống thông tin", ID_DonViTrucThuoc: "10", TenDonViTrucThuoc: "Khoa Công nghệ thông tin" },
]
const nckh = [
  { SoHieuCongChuc: "VC001", HoTen: "Nguyễn Văn Mẫu", DonVi: "Khoa CNTT", SoCongBoTrongKy: 7, SoBaiQ1Q2: 2 },
  { SoHieuCongChuc: "vc 002", HoTen: "Một Người Khác Hẳn", SoCongBoTrongKy: 3, SoBaiQ1Q2: 0 }, // trùng mã, lệch tên → không gắn
]

test("normEmail: cắt khoảng trắng, chữ thường; chuỗi không phải email → rỗng", () => {
  assert.equal(normEmail("  A.B@Example.Test "), "a.b@example.test")
  assert.equal(normEmail("khong-co-a-cong"), "")
  assert.equal(normEmail("a b@x.y"), "")
  assert.equal(normEmail(null), "")
})

test("foldText bỏ dấu tiếng Việt kể cả đ/Đ", () => {
  assert.equal(foldText("Đại học Kinh tế Quốc dân"), "dai hoc kinh te quoc dan")
  assert.equal(foldText("Giảng viên chính"), "giang vien chinh")
  assert.equal(isLecturerTitle("Giảng viên cao cấp"), true)
  assert.equal(isLecturerTitle("Chuyên viên"), false)
})

test("buildHrmDirectory: ghép theo email chính xác, gộp trình độ/đơn vị/công bố", () => {
  const dir = buildHrmDirectory({ vienChuc, trinhDo, donVi, nckh, period: PERIOD })
  const a = dir.byEmail.get("mau.nv@example.test")
  assert.ok(a, "email có khoảng trắng + chữ hoa vẫn ghép được")
  assert.equal(a.role, "lecturer")
  assert.equal(a.source, "hrm")
  assert.equal(a.unit, "Khoa Công nghệ thông tin")
  assert.equal(a.parentUnit, "Đại học Kinh tế Quốc dân")
  assert.equal(a.title, "Giảng viên chính")
  assert.equal(a.position, "Phó trưởng khoa")
  assert.equal(a.academicRank, "Phó giáo sư")
  assert.equal(a.academicDegree, "Tiến sĩ")
  assert.equal(a.employeeCode, "VC001")
  assert.deepEqual(a.publications, { periodFrom: "2024-01-01", periodTo: "2026-11-30", count: 7, q1q2: 2 })

  const b = dir.byEmail.get("thu.tt@example.test")
  assert.ok(b)
  assert.equal(b.academicDegree, "Thạc sĩ", "giá trị không rỗng đầu tiên được giữ")
  assert.equal(b.academicRank, undefined)
  assert.equal(b.position, undefined, "ChucVu rỗng → bỏ")
  assert.equal(b.publications, undefined, "trùng mã nhưng lệch họ tên → KHÔNG gắn số liệu công bố")
  assert.equal(b.parentUnit, "Khoa Công nghệ thông tin")
})

test("buildHrmDirectory: email dùng chung giữa hai người → bỏ qua; cùng một người hai dòng → giữ", () => {
  const dir = buildHrmDirectory({ vienChuc, trinhDo, donVi, nckh, period: PERIOD })
  assert.equal(dir.byEmail.has("chung@example.test"), false)
  assert.equal(dir.byEmail.has("hai@example.test"), true)
  assert.equal(dir.stats.ambiguousEmails, 1)
  assert.equal(dir.stats.staff, 7)
  assert.equal(dir.stats.withEmail, 6)
  assert.equal(dir.stats.trinhDoMatched, 2)
  assert.equal(dir.stats.nckhMatched, 1)
  assert.equal(dir.stats.nckhNameMismatch, 1)
})

test("buildHrmDirectory: không ghép theo tên; thiếu danh sách phụ vẫn chạy", () => {
  const dir = buildHrmDirectory({ vienChuc: [{ ID_NhanVien: "9", MaQuanLy: "X9", HoTen: "Nguyễn Văn Mẫu", Email: "khac@example.test" }] })
  assert.equal(dir.byEmail.size, 1)
  assert.equal(dir.byEmail.get("nguyen.van.mau@example.test"), undefined)
  const p = dir.byEmail.get("khac@example.test")!
  assert.equal(p.academicRank, undefined)
  assert.equal(p.publications, undefined)
  assert.deepEqual(buildHrmDirectory({ vienChuc: [] }).stats.staff, 0)
})

test("NCKH: mã trùng nhiều dòng → mơ hồ, không gắn", () => {
  const dir = buildHrmDirectory({
    vienChuc: [vienChuc[0]],
    nckh: [
      { SoHieuCongChuc: "VC001", HoTen: "Nguyễn Văn Mẫu", SoCongBoTrongKy: 1, SoBaiQ1Q2: 0 },
      { SoHieuCongChuc: "VC001", HoTen: "Nguyễn Văn Mẫu", SoCongBoTrongKy: 2, SoBaiQ1Q2: 1 },
    ],
    period: PERIOD,
  })
  assert.equal(dir.byEmail.get("mau.nv@example.test")!.publications, undefined)
})

test("userFillFromImported: chỉ 'giảng viên' mới thành position; học hàm/học vị giữ nguyên văn", () => {
  const dir = buildHrmDirectory({ vienChuc, trinhDo, donVi })
  assert.deepEqual(userFillFromImported(dir.byEmail.get("mau.nv@example.test")!), { position: "Giảng viên", academicTitle: "Phó giáo sư", academicDegree: "Tiến sĩ" })
  assert.deepEqual(userFillFromImported(dir.byEmail.get("thu.tt@example.test")!), { academicDegree: "Thạc sĩ" })
})

test("defaultNckhPeriod: từ 1/1 của 2 năm trước đến hôm nay", () => {
  assert.deepEqual(defaultNckhPeriod(new Date("2026-11-30T05:00:00Z")), { from: "2024-01-01", to: "2026-11-30" })
})

test("parseHrmItems: nhận {success, items[]}; sai dạng → HrmError bad_response", () => {
  assert.deepEqual(parseHrmItems({ success: true, message: "OK", items: [{ a: 1 }, 5, null, [1]] }), [{ a: 1 }])
  assert.throws(() => parseHrmItems({ success: false, items: [] }), (e: unknown) => e instanceof HrmError && e.code === "bad_response")
  assert.throws(() => parseHrmItems({ success: true }), (e: unknown) => e instanceof HrmError && e.code === "bad_response")
  assert.throws(() => parseHrmItems("x"), (e: unknown) => e instanceof HrmError && e.code === "bad_response")
})

test("getHrmConfig: thiếu khoá/địa chỉ hoặc không phải http(s) → null", () => {
  setSettingsCache({ HRM_API_BASE_URL: "", HRM_API_KEY: "" })
  assert.equal(getHrmConfig(), null)
  setSettingsCache({ HRM_API_BASE_URL: "ftp://hrm.example.test", HRM_API_KEY: "k" })
  assert.equal(getHrmConfig(), null)
  setSettingsCache({ HRM_API_BASE_URL: "http://hrm.example.test:1617/", HRM_API_KEY: "khoa-thu" })
  assert.deepEqual(getHrmConfig(), { baseUrl: "http://hrm.example.test:1617", apiKey: "khoa-thu" })
  setSettingsCache({ HRM_API_BASE_URL: "", HRM_API_KEY: "" })
})

const CFG = { baseUrl: "http://hrm.example.test", apiKey: "khoa-bi-mat-thu" }
const noSleep = async () => {}
const okBody = (items: unknown[]) => new Response(JSON.stringify({ success: true, message: "OK", items }), { status: 200, headers: { "content-type": "application/json" } })

test("hrmRequest: gửi header apikey (không Bearer), POST kèm body, trả items", async () => {
  let seen: { url: string; init: RequestInit } | null = null
  const fetchImpl = (async (url: string, init: RequestInit) => {
    seen = { url, init }
    return okBody([{ x: 1 }])
  }) as unknown as typeof fetch
  const items = await fetchVienChuc(CFG, { fetchImpl, sleep: noSleep })
  assert.deepEqual(items, [{ x: 1 }])
  assert.equal(seen!.url, "http://hrm.example.test/api/HRMApi/Get_DanhSachVienChuc")
  const h = seen!.init.headers as Record<string, string>
  assert.equal(h.apikey, CFG.apiKey)
  assert.equal(h.Authorization, undefined)
  assert.equal(seen!.init.method, "POST")
  assert.equal(seen!.init.body, JSON.stringify({ email: "" }))
})

test("hrmRequest: thử lại khi 500 rồi thành công; tối đa 2 lần thử lại", async () => {
  let calls = 0
  const flaky = (async () => (++calls < 3 ? new Response("lỗi", { status: 500 }) : okBody([{ ok: true }]))) as unknown as typeof fetch
  assert.deepEqual(await hrmRequest(CFG, "/x", {}, { fetchImpl: flaky, sleep: noSleep }), [{ ok: true }])
  assert.equal(calls, 3)

  calls = 0
  const down = (async () => {
    calls++
    return new Response("lỗi", { status: 503 })
  }) as unknown as typeof fetch
  await assert.rejects(hrmRequest(CFG, "/x", {}, { fetchImpl: down, sleep: noSleep }), (e: unknown) => e instanceof HrmError && e.code === "http" && e.status === 503)
  assert.equal(calls, 3, "1 lần gọi + 2 lần thử lại")
})

test("hrmRequest: 401 không thử lại; thông báo lỗi không chứa khoá hay địa chỉ", async () => {
  let calls = 0
  const f = (async () => {
    calls++
    return new Response("no", { status: 401 })
  }) as unknown as typeof fetch
  let err: unknown
  try {
    await hrmRequest(CFG, "/x", {}, { fetchImpl: f, sleep: noSleep })
  } catch (e) {
    err = e
  }
  assert.equal(calls, 1)
  assert.ok(err instanceof HrmError)
  const d = describeHrmError(err)
  assert.equal(d.status, 401)
  const all = JSON.stringify(d) + (err as Error).message
  assert.ok(!all.includes(CFG.apiKey) && !all.includes("hrm.example.test"))
})

test("hrmRequest: lỗi mạng → thử lại rồi báo network; hết thời gian → timeout", async () => {
  let calls = 0
  const boom = (async () => {
    calls++
    throw new TypeError("fetch failed")
  }) as unknown as typeof fetch
  await assert.rejects(hrmRequest(CFG, "/x", {}, { fetchImpl: boom, sleep: noSleep }), (e: unknown) => e instanceof HrmError && e.code === "network")
  assert.equal(calls, 3)

  const hang = ((_u: string, init: RequestInit) =>
    new Promise((_r, rej) => {
      init.signal?.addEventListener("abort", () => rej(Object.assign(new Error("aborted"), { name: "AbortError" })))
    })) as unknown as typeof fetch
  await assert.rejects(hrmRequest(CFG, "/x", { timeoutMs: 20, retries: 0 }, { fetchImpl: hang, sleep: noSleep }), (e: unknown) => e instanceof HrmError && e.code === "timeout")
})

test("hrmRequest: phản hồi vượt giới hạn kích thước → too_large; không phải JSON → bad_response", async () => {
  const big = (async () => new Response("x".repeat(5000), { status: 200 })) as unknown as typeof fetch
  await assert.rejects(hrmRequest(CFG, "/x", { maxBytes: 1000 }, { fetchImpl: big, sleep: noSleep }), (e: unknown) => e instanceof HrmError && e.code === "too_large")
  const html = (async () => new Response("<html>", { status: 200 })) as unknown as typeof fetch
  await assert.rejects(hrmRequest(CFG, "/x", {}, { fetchImpl: html, sleep: noSleep }), (e: unknown) => e instanceof HrmError && e.code === "bad_response")
})
