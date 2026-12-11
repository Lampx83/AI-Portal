// Chỉ nạp những gì trợ lý thật sự dùng để cá nhân hoá; dữ liệu nhân sự/đào tạo nhạy cảm hoặc thừa không được lưu.
import { test } from "node:test"
import assert from "node:assert/strict"
import { buildHrmDirectory, userFillFromImported } from "../src/lib/profile/hrm"
import { mapStudentResponse, parseFieldMap, studentFieldsToImported } from "../src/lib/profile/students"
import { profileToPersonalFields } from "../src/lib/profile/personal"

test("hồ sơ HRM chỉ gồm đơn vị, học hàm/học vị, công bố, công trình", () => {
  const { byEmail } = buildHrmDirectory({
    vienChuc: [
      {
        ID_NhanVien: "1", MaQuanLy: "00001", HoTen: "Nguyễn Văn A", Email: "a@example.test",
        DonViCongTac: "Khoa A", ChucDanh: "Giảng viên chính (Hạng II)", ChucVu: "Trưởng khoa", TinhTrang: "Đang làm việc",
        NgaySinh: "01/01/1980", CCCD: "000000000000", DienThoai: "0000000000", DiaChi: "x", GioiTinh: "Nam",
      },
    ],
    trinhDo: [{ ID_NhanVien: "1", HocVi: "Tiến sĩ", HocHam: "Phó giáo sư" }],
    donVi: [{ TenDonVi: "Khoa A", TenDonViTrucThuoc: "Trường B" }],
    nckh: [{ SoHieuCongChuc: "00001", HoTen: "Nguyễn Văn A", SoCongBoTrongKy: 2, SoBaiQ1Q2: 1 }],
    period: { from: "2024-01-01", to: "2026-12-04" },
    works: { baiBao: [{ TenBaiBao: "Bài", NgayCongBo: "01/01/2026", ThanhVien: "Nguyễn Văn A (00001), Trần B (00002)" }] },
  })
  const imp = byEmail.get("a@example.test")!
  assert.deepEqual(Object.keys(imp).sort(), ["academicDegree", "academicRank", "publications", "record", "role", "source", "teaching", "unit", "works", "worksTotal"])
  // bằng chứng nghiên cứu chỉ là các con số đếm
  assert.ok(Object.values(imp.record!).every((v) => typeof v === "number"))
  assert.deepEqual(Object.keys(imp.works![0]).sort(), ["kind", "title", "year"])
  assert.equal(userFillFromImported(imp).position, "Giảng viên")
  assert.doesNotMatch(JSON.stringify(imp), /00001|00002|Trần B|Trưởng khoa|Hạng II|Đang làm việc|1980|000000000000/)
})

test("hồ sơ người học chỉ gồm đơn vị, ngành, chương trình, khoá", () => {
  const map = parseFieldMap(
    JSON.stringify({ studentCode: "ma", fullName: "ten", email: "mail", status: "tt", classCode: "lop", level: "he", faculty: "khoa", program: "ct" })
  )
  assert.deepEqual(map, { faculty: "khoa", program: "ct" })
  const f = mapStudentResponse([{ ct: "Kiểm toán 63", khoa: "Viện A", ma: "12345678", ten: "N", tt: "Cảnh báo học vụ" }], map)!
  const imp = studentFieldsToImported(f)
  assert.deepEqual(Object.keys(imp).sort(), ["role", "source", "student", "unit"])
  assert.deepEqual(Object.keys(imp.student!).sort(), ["cohort", "major", "program"])
  assert.doesNotMatch(JSON.stringify(imp), /12345678|Cảnh báo/)
})

test("giảng viên có dữ liệu nhân sự không bị coi là nghiên cứu sinh vì chọn học vị Tiến sĩ ở hồ sơ cơ bản", () => {
  const imported = { role: "lecturer" as const, source: "hrm", academicDegree: "Tiến sĩ" }
  assert.equal(profileToPersonalFields({ role: "lecturer", imported, declared: {}, userPosition: "Tiến sĩ" }).level, "staff")
  assert.equal(profileToPersonalFields({ role: "lecturer", imported, declared: {}, userPosition: "Thạc sĩ" }).level, "staff")
  assert.equal(profileToPersonalFields({ role: "lecturer", imported, declared: { study_level: "phd" }, userPosition: "Tiến sĩ" }).level, "phd")
  assert.equal(profileToPersonalFields({ role: "unknown", imported: null, declared: {}, userPosition: "Tiến sĩ" }).level, "phd")
})
