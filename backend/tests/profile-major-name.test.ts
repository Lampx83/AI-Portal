import { test } from "node:test"
import assert from "node:assert/strict"
import { cleanMajorName } from "../src/lib/profile/text"
import { importedPromptLines, profileToPersonalFields } from "../src/lib/profile/personal"
import type { ImportedProfile, ResearchProfile } from "../src/lib/profile/types"

test("tên ngành bỏ ký hiệu loại chương trình, mã chương trình và viết đủ chữ tắt", () => {
  const cases: [string, string][] = [
    ["Logistics và Quản lý chuỗi cung ứng CLC", "Logistics và Quản lý chuỗi cung ứng"],
    ["QT Kinh doanh quốc tế TT", "Quản trị Kinh doanh quốc tế"],
    ["Tài chính DN CLC", "Tài chính doanh nghiệp"],
    ["POHE Truyền thông Marketing", "Truyền thông Marketing"],
    ["POHE Luật KD", "Luật kinh doanh"],
    ["QTKD thương mại - Khóa", "Quản trị kinh doanh thương mại"],
    ["Công nghệ Marketing - EP19", "Công nghệ Marketing"],
    ["EP14-1-Logistics và Quản lý chuỗi cung ứng", "Logistics và Quản lý chuỗi cung ứng"],
    ["Phát triển quốc tế (EP25)", "Phát triển quốc tế"],
    ["Khoa học dữ liệu trong Tài chính và thương mại điện tử EP15", "Khoa học dữ liệu trong Tài chính và thương mại điện tử"],
    ["Công nghệ tài chính (BFT)", "Công nghệ tài chính"],
    ["Khởi nghiệp và phát triển kinh doanh(BBAE)", "Khởi nghiệp và phát triển kinh doanh"],
    ["Quản trị kinh doanh (E-BBA)", "Quản trị kinh doanh"],
    ["Định phí bảo hiểm & Quản trị rủi ro (Actuary)", "Định phí bảo hiểm & Quản trị rủi ro"],
    ["Quản lý công và chính sách EPMP", "Quản lý công và chính sách"],
    ["Kiểm toán CLC tích hợp ACCA", "Kiểm toán"],
    ["Kế toán đào tạo bằng tiếng Anh tích hợp chứng chỉ quốc tế ICAEW CFAB", "Kế toán"],
    ["Logistics và quản lý chuỗi cung ứng tích hợp chứng chỉ quốc tế (LSIC)", "Logistics và quản lý chuỗi cung ứng"],
  ]
  for (const [raw, want] of cases) assert.equal(cleanMajorName(raw), want, raw)
})

test("tên ngành bình thường giữ nguyên; làm sạch mà không còn gì thì giữ tên gốc", () => {
  for (const s of ["Công nghệ thông tin", "Tài chính - Ngân hàng", "Digital Marketing", "Trí tuệ nhân tạo"]) assert.equal(cleanMajorName(s), s)
  assert.equal(cleanMajorName("CLC"), "CLC")
})

test("trợ lý và tra cứu bài báo đều dùng tên ngành đã làm sạch", () => {
  const imported = { role: "student", source: "student", student: { major: "QT Kinh doanh quốc tế TT", cohort: "K66" } } as unknown as ImportedProfile
  assert.match(importedPromptLines(imported).join("\n"), /Ngành đang học: Quản trị Kinh doanh quốc tế \(K66\)/)
  const fields = profileToPersonalFields({ imported, declared: {} } as unknown as ResearchProfile)
  assert.deepEqual(fields.interests.map((i) => i.label), ["Quản trị Kinh doanh quốc tế"])
})
