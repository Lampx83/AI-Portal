import { test } from "node:test"
import assert from "node:assert/strict"
import {
  DeadlineValidationError,
  cleanLinkUrl,
  daysBetween,
  deadlineApplies,
  deadlineDedupeKey,
  deadlineNoticeText,
  isValidIsoDate,
  milestoneFor,
  normalizeUnitKey,
  parseDeadlineInput,
  unitKeysOfUser,
  type DeadlineRow,
} from "../src/lib/deadline-calendar"
import { planNotices, type CandidateUser } from "../src/lib/deadline-calendar-notifier"

const TODAY = "2026-11-30"

function dl(id: string, due: string, scope: DeadlineRow["scope"] = "school", unit: string | null = null): DeadlineRow {
  return { id, title: `Hạn ${id}`, description: null, due_date: due, scope, unit_key: unit, project_type: null, link_url: null }
}

test("chuẩn hoá tên đơn vị: bỏ dấu, đ→d, chữ thường, gộp khoảng trắng", () => {
  assert.equal(normalizeUnitKey("Khoa Công nghệ thông tin"), "khoa cong nghe thong tin")
  assert.equal(normalizeUnitKey("  Viện   Đào tạo - Quốc tế "), "vien dao tao quoc te")
  assert.equal(normalizeUnitKey("Khoa  CÔNG NGHỆ THÔNG TIN"), normalizeUnitKey("khoa công nghệ thông tin"))
  assert.equal(normalizeUnitKey(null), "")
  assert.equal(normalizeUnitKey(5), "")
})

test("áp dụng hạn: toàn trường luôn có; theo đơn vị chỉ khi khớp CHÍNH XÁC (sau chuẩn hoá), không khớp một phần", () => {
  const keys = unitKeysOfUser({ departmentId: "AAAA-1111", departmentName: "Khoa Công nghệ thông tin", importedUnit: "Khoa Toán kinh tế" })
  assert.equal(deadlineApplies({ scope: "school", unit_key: null }, new Set()), true)
  assert.equal(deadlineApplies({ scope: "faculty", unit_key: "khoa cong nghe thong tin" }, keys), true)
  assert.equal(deadlineApplies({ scope: "faculty", unit_key: "Khoa Toán Kinh tế" }, keys), true)
  assert.equal(deadlineApplies({ scope: "department", unit_key: "aaaa-1111" }, keys), true) // id đơn vị
  assert.equal(deadlineApplies({ scope: "faculty", unit_key: "Khoa Công nghệ" }, keys), false) // một phần → không
  assert.equal(deadlineApplies({ scope: "faculty", unit_key: "Khoa Marketing" }, keys), false)
  assert.equal(deadlineApplies({ scope: "faculty", unit_key: null }, keys), false)
  assert.equal(deadlineApplies({ scope: "faculty", unit_key: "khoa cong nghe thong tin" }, new Set()), false) // người không có đơn vị
})

test("số ngày và mốc nhắc: 0 → d0, 1 → d1, 2–7 → d7, ngoài khoảng → null", () => {
  assert.equal(daysBetween("2026-11-30", "2026-12-07"), 7)
  assert.equal(daysBetween("2026-12-31", "2027-01-01"), 1)
  assert.equal(daysBetween("2026-11-30", "2026-11-29"), -1)
  assert.equal(milestoneFor(0), "d0")
  assert.equal(milestoneFor(1), "d1")
  for (const d of [2, 3, 7]) assert.equal(milestoneFor(d), "d7")
  assert.equal(milestoneFor(8), null)
  assert.equal(milestoneFor(-1), null)
  assert.equal(milestoneFor(1.5), null)
})

test("kế hoạch nhắc: đúng người, đúng mốc, bỏ hạn ngoài khoảng 0–7 ngày và hạn đã qua", () => {
  const users: CandidateUser[] = [
    { id: "u-cntt", departmentId: "d1", departmentName: "Khoa Công nghệ thông tin", importedUnit: null },
    { id: "u-ktt", departmentId: null, departmentName: null, importedUnit: "Khoa Kinh tế" },
    { id: "u-none", departmentId: null, departmentName: null, importedUnit: null },
  ]
  const deadlines = [
    dl("school7", "2026-12-07"),
    dl("cntt1", "2026-12-01", "faculty", "Khoa Công nghệ thông tin"),
    dl("kt0", "2026-11-30", "faculty", "khoa kinh te"),
    dl("far", "2026-12-08"),
    dl("past", "2026-11-29"),
  ]
  const plan = planNotices(deadlines, users, TODAY)
  const brief = plan.map((n) => `${n.userId}:${n.deadlineId}:${n.milestone}`).sort()
  assert.deepEqual(brief, [
    "u-cntt:cntt1:d1",
    "u-cntt:school7:d7",
    "u-ktt:kt0:d0",
    "u-ktt:school7:d7",
    "u-none:school7:d7",
  ])
})

test("không có hạn trong khoảng → kế hoạch rỗng; khoá chống trùng ổn định, đổi hạn → khoá mới", () => {
  assert.deepEqual(planNotices([dl("x", "2026-12-20")], [{ id: "u", departmentId: null, departmentName: null, importedUnit: null }], TODAY), [])
  const a = planNotices([dl("x", "2026-12-05")], [{ id: "u", departmentId: null, departmentName: null, importedUnit: null }], "2026-11-30")
  const b = planNotices([dl("x", "2026-12-05")], [{ id: "u", departmentId: null, departmentName: null, importedUnit: null }], "2026-12-01")
  assert.equal(a[0].dedupeKey, b[0].dedupeKey) // cùng mốc d7 ở hai ngày khác nhau → một thông báo
  assert.equal(a[0].dedupeKey, deadlineDedupeKey("x", "u", "d7", "2026-12-05"))
  const moved = planNotices([dl("x", "2026-12-06")], [{ id: "u", departmentId: null, departmentName: null, importedUnit: null }], "2026-12-01")
  assert.notEqual(moved[0].dedupeKey, a[0].dedupeKey)
  const nearer = planNotices([dl("x", "2026-12-05")], [{ id: "u", departmentId: null, departmentName: null, importedUnit: null }], "2026-12-04")
  assert.notEqual(nearer[0].dedupeKey, a[0].dedupeKey) // mốc d1 khác d7
})

test("nội dung thông báo tiếng Việt: hôm nay / ngày mai / còn N ngày; rút gọn tiêu đề dài", () => {
  assert.match(deadlineNoticeText("Nộp đề cương", "2026-12-05", 0).title, /Hôm nay đến hạn/)
  assert.match(deadlineNoticeText("Nộp đề cương", "2026-12-05", 1).body, /ngày mai/)
  const n = deadlineNoticeText("Nộp đề cương", "2026-12-05", 5)
  assert.match(n.body, /05\/12\/2026/)
  assert.match(n.body, /còn 5 ngày/)
  assert.ok(deadlineNoticeText("x".repeat(500), "2026-12-05", 3).title.length < 150)
})

test("kiểm tra đầu vào hạn: tạo mới", () => {
  const ok = parseDeadlineInput({ title: "  Nộp đề cương  ", due_date: "2026-12-15", scope: "faculty", unit_key: "Khoa CNTT", link_url: "https://example.test/x", description: "mô tả" }, false)
  assert.equal(ok.title, "Nộp đề cương")
  assert.equal(ok.unit_key, "Khoa CNTT")
  assert.equal(ok.link_url, "https://example.test/x")
  // toàn trường: bỏ unit_key
  assert.equal(parseDeadlineInput({ title: "A", due_date: "2026-12-15", scope: "school", unit_key: "Khoa X" }, false).unit_key, null)
  const bad: unknown[] = [
    null,
    [],
    { due_date: "2026-12-15", scope: "school" }, // thiếu tiêu đề
    { title: "A", due_date: "2026-02-30", scope: "school" }, // ngày không tồn tại
    { title: "A", due_date: "15/12/2026", scope: "school" },
    { title: "A", due_date: "2026-12-15", scope: "global" },
    { title: "A", due_date: "2026-12-15", scope: "faculty" }, // thiếu đơn vị
    { title: "A", due_date: "2026-12-15", scope: "faculty", unit_key: "   " },
    { title: "A", due_date: "2026-12-15", scope: "school", link_url: "javascript:alert(1)" },
    { title: "A", due_date: "2026-12-15", scope: "school", link_url: "ftp://x.test/a" },
    { title: "A", due_date: "2026-12-15", scope: "school", link_url: "không phải url" },
  ]
  for (const b of bad) assert.throws(() => parseDeadlineInput(b, false), DeadlineValidationError, JSON.stringify(b))
})

test("kiểm tra đầu vào hạn: sửa từng phần dùng giá trị hiện tại", () => {
  const cur = { scope: "faculty" as const, unit_key: "Khoa A" }
  assert.deepEqual(parseDeadlineInput({ title: "Mới" }, true, cur), { title: "Mới" })
  assert.deepEqual(parseDeadlineInput({ due_date: "2027-01-02" }, true, cur), { due_date: "2027-01-02" })
  assert.equal(parseDeadlineInput({ scope: "school" }, true, cur).unit_key, null) // chuyển toàn trường → bỏ đơn vị
  assert.throws(() => parseDeadlineInput({ scope: "department" }, true, { scope: "school", unit_key: null }), DeadlineValidationError)
  assert.equal(parseDeadlineInput({ unit_key: "Khoa B" }, true, cur).unit_key, "Khoa B")
  assert.throws(() => parseDeadlineInput({ title: "   " }, true, cur), DeadlineValidationError)
  assert.equal(parseDeadlineInput({ link_url: "" }, true, cur).link_url, null)
})

test("ngày ISO và liên kết", () => {
  assert.equal(isValidIsoDate("2028-02-29"), true)
  assert.equal(isValidIsoDate("2027-02-29"), false)
  assert.equal(isValidIsoDate("2026-13-01"), false)
  assert.equal(isValidIsoDate(20261201), false)
  assert.equal(cleanLinkUrl(""), null)
  assert.equal(cleanLinkUrl(undefined), null)
  assert.throws(() => cleanLinkUrl("https://x.test/" + "a".repeat(600)), DeadlineValidationError)
})
