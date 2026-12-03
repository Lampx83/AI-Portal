import { test } from "node:test"
import assert from "node:assert/strict"
import {
  StudentApiPendingError,
  getStudentSource,
  getStudentSourceConfig,
  mapStudentRecord,
  parseFieldMap,
  registerStudentSource,
  studentFieldsToImported,
} from "../src/lib/profile/students"
import { setSettingsCache } from "../src/lib/settings"

test("parseFieldMap: chỉ nhận khoá chuẩn, giá trị chuỗi hợp lệ; JSON hỏng → {}", () => {
  assert.deepEqual(parseFieldMap(""), {})
  assert.deepEqual(parseFieldMap("{hỏng"), {})
  assert.deepEqual(parseFieldMap("[1]"), {})
  assert.deepEqual(parseFieldMap(JSON.stringify({ major: "ng", faculty: "don_vi.ten", lạ: "x", cohort: 5, program: "a b" })), { major: "ng", faculty: "don_vi.ten" })
})

test("mapStudentRecord: theo bảng ánh xạ cấu hình; đường dẫn chấm; không đoán trường khi chưa cấu hình", () => {
  const raw = { ng: " Kế toán ", info: { khoa: "Khoa A", nam: 2024, list: [{ v: "x" }] }, bo: null }
  assert.deepEqual(mapStudentRecord(raw, {}), {})
  assert.deepEqual(mapStudentRecord(raw, { major: "ng", faculty: "info.khoa", cohort: "info.nam", program: "info.list[0].v", secondProgram: "bo" }), {
    major: "Kế toán",
    faculty: "Khoa A",
    cohort: "2024",
    program: "x",
  })
  assert.deepEqual(mapStudentRecord(null, { major: "ng" }), {})
})

test("mapStudentRecord: chặn đường dẫn nguy hiểm, cắt độ dài", () => {
  assert.deepEqual(mapStudentRecord({ a: 1 }, { major: "__proto__.x", program: "constructor.name" }), {})
  assert.equal(mapStudentRecord({ n: "y".repeat(500) }, { program: "n" }).program!.length, 200)
})

test("studentFieldsToImported: vai trò student, khoa → unit, phần còn lại vào student{}", () => {
  const imp = studentFieldsToImported({ faculty: "Khoa A", cohort: "K65", major: "Kinh tế" })
  assert.equal(imp.role, "student")
  assert.equal(imp.source, "student_api")
  assert.equal(imp.unit, "Khoa A")
  assert.deepEqual(imp.student, { major: "Kinh tế", cohort: "K65" })
})

test("cấu hình: thiếu → null; mặc định header apikey; header sai tên → apikey", async () => {
  setSettingsCache({ STUDENT_API_BASE_URL: "", STUDENT_API_KEY: "", STUDENT_API_AUTH_HEADER: "", STUDENT_FIELD_MAP: "" })
  assert.equal(getStudentSourceConfig(), null)
  assert.equal(getStudentSource(), null)

  setSettingsCache({ STUDENT_API_BASE_URL: "http://sv.example.test/", STUDENT_API_KEY: "k", STUDENT_FIELD_MAP: '{"major":"ng"}' })
  const cfg = getStudentSourceConfig()!
  assert.equal(cfg.baseUrl, "http://sv.example.test")
  assert.equal(cfg.authHeader, "apikey")
  assert.deepEqual(cfg.fieldMap, { major: "ng" })

  setSettingsCache({ STUDENT_API_AUTH_HEADER: "x-api-key" })
  assert.equal(getStudentSourceConfig()!.authHeader, "x-api-key")
  setSettingsCache({ STUDENT_API_AUTH_HEADER: "bad header\r\nx: y" })
  assert.equal(getStudentSourceConfig()!.authHeader, "apikey")

  // đã cấu hình nhưng chưa có triển khai → nguồn "chờ tài liệu"
  const src = getStudentSource()!
  await assert.rejects(src.fetchByEmail("a@example.test"), StudentApiPendingError)

  // cắm triển khai thật
  registerStudentSource({ name: "fake", fetchByEmail: async () => ({ major: "SV9" }) })
  assert.deepEqual(await getStudentSource()!.fetchByEmail("a@example.test"), { major: "SV9" })
  registerStudentSource(null)
  setSettingsCache({ STUDENT_API_BASE_URL: "", STUDENT_API_KEY: "", STUDENT_API_AUTH_HEADER: "", STUDENT_FIELD_MAP: "" })
})
