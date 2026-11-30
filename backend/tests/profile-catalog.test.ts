import { test } from "node:test"
import assert from "node:assert/strict"
import {
  CATALOG_FIELDS,
  CATALOG_SECTIONS,
  completeness,
  fieldsForRole,
  sanitizeStoredDeclared,
  validateDeclared,
} from "../src/lib/profile/catalog"
import { declaredInterests, inferRole, profileToPersonalFields, splitTopics } from "../src/lib/profile/personal"
import { buildResearchProfile } from "../src/lib/profile/store"

test("danh mục: id duy nhất, mỗi trường thuộc một phần có thật, trường chọn có lựa chọn không trùng", () => {
  const ids = new Set<string>()
  const sections = new Set(CATALOG_SECTIONS.map((s) => s.id))
  for (const f of CATALOG_FIELDS) {
    assert.ok(/^[a-z][a-z0-9_]*$/.test(f.id), `id ${f.id}`)
    assert.ok(!ids.has(f.id), `trùng id ${f.id}`)
    ids.add(f.id)
    assert.ok(sections.has(f.section), `phần ${f.section}`)
    assert.ok(f.labelVi && f.labelEn)
    if (f.type === "single" || f.type === "multi") {
      assert.ok(f.options && f.options.length >= 2, `${f.id} thiếu lựa chọn`)
      const vals = f.options!.map((o) => o.value)
      assert.equal(new Set(vals).size, vals.length)
      for (const o of f.options!) assert.ok(o.labelVi && o.labelEn)
    }
  }
})

test("danh mục có đủ các nhóm trường theo đề xuất", () => {
  const ids = CATALOG_FIELDS.map((f) => f.id)
  for (const id of ["research_experience", "report_writing", "method_knowledge", "search_skill", "analysis_tools", "ai_skill", "published_before", "courses_taken", "interest_fields", "interest_topics", "orientation", "goals", "doc_languages"]) {
    assert.ok(ids.includes(id), id)
  }
  const tools = CATALOG_FIELDS.find((f) => f.id === "analysis_tools")!.options!.map((o) => o.value)
  for (const t of ["excel", "spss", "r", "python", "stata", "smartpls", "eviews", "amos", "jamovi", "jasp", "other"]) assert.ok(tools.includes(t), t)
})

test("validateDeclared: nhận giá trị hợp lệ, chuẩn hoá thứ tự, loại trường lạ", () => {
  const r = validateDeclared({
    research_experience: "joined_1",
    analysis_tools: ["python", "excel", "excel"],
    interest_topics: "  tài chính xanh,\n học tập thích ứng  ",
    research_years: "12",
    haiku: "x",
    __proto__x: 1,
  })
  assert.deepEqual(r.errors, [])
  assert.deepEqual(r.value, {
    research_experience: "joined_1",
    analysis_tools: ["excel", "python"],
    interest_topics: "tài chính xanh, học tập thích ứng",
    research_years: 12,
  })
  assert.deepEqual(r.unknown.sort(), ["__proto__x", "haiku"])
})

test("validateDeclared: sai lựa chọn / kiểu / độ dài / khoảng giá trị → lỗi có mã", () => {
  const r = validateDeclared({
    research_experience: "rất nhiều",
    analysis_tools: ["excel", "word"],
    ai_skill: ["advanced"],
    interest_topics: "x".repeat(501),
    research_years: 99,
    orientation: 3,
  })
  const codes = Object.fromEntries(r.errors.map((e) => [e.field, e.code]))
  assert.deepEqual(codes, {
    research_experience: "invalid_option",
    analysis_tools: "invalid_option",
    ai_skill: "invalid_type",
    interest_topics: "too_long",
    research_years: "out_of_range",
    orientation: "invalid_type",
  })
  assert.deepEqual(r.value, {})
})

test("validateDeclared: null / rỗng = xoá trường; body không phải object → invalid_body", () => {
  const r = validateDeclared({ research_experience: null, goals: [], interest_topics: "   ", search_skill: "basic" })
  assert.deepEqual(r.cleared.sort(), ["goals", "interest_topics", "research_experience"])
  assert.deepEqual(r.value, { search_skill: "basic" })
  assert.equal(validateDeclared([1]).errors[0].code, "invalid_body")
  assert.equal(validateDeclared("x").errors[0].code, "invalid_body")
  assert.equal(validateDeclared(null).errors[0].code, "invalid_body")
})

test("validateDeclared: giới hạn số phần tử đa chọn", () => {
  const many = Array.from({ length: 40 }, (_, i) => `v${i}`)
  assert.equal(validateDeclared({ goals: many }).errors[0].code, "too_many")
})

test("sanitizeStoredDeclared: bỏ trường/lựa chọn không còn trong danh mục", () => {
  const out = sanitizeStoredDeclared({ research_experience: "led", cu: "x", analysis_tools: ["r", "cobol"], ai_skill: "huyền thoại", interest_topics: "abc" })
  assert.deepEqual(out, { research_experience: "led", analysis_tools: ["r"], interest_topics: "abc" })
  assert.deepEqual(sanitizeStoredDeclared(null), {})
  assert.deepEqual(sanitizeStoredDeclared([1]), {})
})

test("fieldsForRole: giảng viên không thấy trường dành cho sinh viên và ngược lại", () => {
  const lec = fieldsForRole("lecturer").map((f) => f.id)
  const stu = fieldsForRole("student").map((f) => f.id)
  assert.ok(lec.includes("research_years") && !lec.includes("courses_taken"))
  assert.ok(stu.includes("courses_taken") && !stu.includes("research_years"))
  assert.deepEqual(fieldsForRole("unknown").map((f) => f.id), stu)
})

test("completeness: % theo trường áp dụng, liệt kê trường thiếu và thiếu bắt buộc", () => {
  const empty = completeness({ declared: {}, role: "student" })
  assert.equal(empty.percent, 0)
  assert.equal(empty.filled, 0)
  assert.equal(empty.total, fieldsForRole("student").length)
  assert.ok(empty.missingRequired.includes("research_experience"))
  assert.ok(empty.missing.length === empty.total)

  const part = completeness({ declared: { research_experience: "none", goals: ["paper"], interest_topics: "", analysis_tools: [] }, role: "student" })
  assert.equal(part.filled, 2)
  assert.ok(!part.missing.includes("research_experience") && part.missing.includes("interest_topics") && part.missing.includes("analysis_tools"))
  assert.equal(part.percent, Math.round((2 / part.total) * 100))

  const all: Record<string, string | string[] | number> = {}
  for (const f of fieldsForRole("lecturer")) all[f.id] = f.type === "multi" ? [f.options![0].value] : f.type === "single" ? f.options![0].value : f.type === "number" ? 5 : "abc"
  const full = completeness({ declared: all, role: "lecturer" })
  assert.equal(full.percent, 100)
  assert.deepEqual(full.missing, [])
  assert.equal(completeness({ declared: null }).percent, 0)
})

test("splitTopics: tách, bỏ trùng (không phân biệt dấu/hoa), giới hạn 20 và 80 ký tự", () => {
  assert.deepEqual(splitTopics("Tài chính xanh; tai chinh xanh,\n học tập thích ứng , "), ["Tài chính xanh", "học tập thích ứng"])
  assert.equal(splitTopics(Array.from({ length: 30 }, (_, i) => `chủ đề ${i}`).join(",")).length, 20)
  assert.equal(splitTopics("a".repeat(200))[0].length, 80)
})

test("declaredInterests: chủ đề cụ thể trọng số cao hơn lĩnh vực; khoá bỏ dấu; bỏ 'lĩnh vực khác'", () => {
  const items = declaredInterests({ interest_fields: ["education", "other"], interest_topics: "Học tập thích ứng" })
  assert.deepEqual(
    items.map((i) => [i.key, i.label, i.weight, i.source]),
    [
      ["hoc tap thich ung", "Học tập thích ứng", 0.9, "declared"],
      ["giao duc", "Giáo dục", 0.7, "declared"],
    ]
  )
})

test("inferRole: ưu tiên dữ liệu nhập; dự phòng theo trình độ người dùng chọn", () => {
  assert.equal(inferRole("lecturer", "Sinh viên"), "lecturer")
  assert.equal(inferRole(undefined, "Giảng viên"), "lecturer")
  assert.equal(inferRole(undefined, "Sinh viên"), "student")
  assert.equal(inferRole(undefined, "Tiến sĩ"), "unknown")
  assert.equal(inferRole("unknown", undefined), "unknown")
})

test("profileToPersonalFields: sinh viên — vai trò, đơn vị, bậc học, ngôn ngữ, kinh nghiệm, sở thích", () => {
  const f = profileToPersonalFields({
    role: "student",
    imported: null,
    declared: {
      research_experience: "joined_1",
      search_skill: "basic",
      ai_skill: "intermediate",
      method_knowledge: ["qualitative", "quantitative"],
      published_before: "none",
      doc_languages: ["vi", "en"],
      study_level: "master",
      interest_topics: "học máy",
    },
    userUnit: "Khoa A",
  })
  assert.equal(f.role, "student")
  assert.equal(f.unit, "Khoa A")
  assert.equal(f.level, "master")
  assert.deepEqual(f.languages, ["vi", "en"])
  assert.equal(f.experience.researchExperience, "joined_1")
  assert.equal(f.experience.searchSkill, "basic")
  assert.equal(f.experience.methodKnowledge, "qualitative,quantitative")
  assert.equal(f.experience.publishedBefore, "none")
  assert.deepEqual(f.interests.map((i) => i.key), ["hoc may"])
})

test("profileToPersonalFields: giảng viên — đơn vị từ HRM, level staff, đã công bố suy từ HRM khi chưa tự khai", () => {
  const f = profileToPersonalFields({
    role: "lecturer",
    imported: { role: "lecturer", source: "hrm", unit: "Khoa CNTT", publications: { periodFrom: "2024-01-01", periodTo: "2026-11-30", count: 4, q1q2: 1 } },
    declared: { research_years: 8 },
    userUnit: "Khoa khác",
  })
  assert.equal(f.unit, "Khoa CNTT")
  assert.equal(f.level, "staff")
  assert.equal(f.experience.publishedBefore, "ranked")
  assert.equal(f.experience.researchYears, "8")
  assert.deepEqual(f.languages, [])
  const g = profileToPersonalFields({ role: "lecturer", imported: { role: "lecturer", source: "hrm", publications: { periodFrom: "a", periodTo: "b", count: 2, q1q2: 0 } }, declared: { published_before: "none" } })
  assert.equal(g.experience.publishedBefore, "none", "tự khai thắng số liệu HRM")
})

test("buildResearchProfile: dựng từ dòng truy vấn; dữ liệu rỗng/hỏng không gây lỗi", () => {
  const p = buildResearchProfile("u1", {
    imported: { role: "lecturer", source: "hrm", unit: "Khoa A" },
    imported_source: "hrm",
    imported_at: "2026-11-30T01:00:00Z",
    declared: { research_experience: "led", rac: 1 },
    declared_updated_at: null,
    position: "Giảng viên",
    dept_name: " Khoa B ",
  })
  assert.equal(p.role, "lecturer")
  assert.deepEqual(p.declared, { research_experience: "led" })
  assert.equal(p.importedAt, "2026-11-30T01:00:00.000Z")
  assert.equal(p.userUnit, "Khoa B")
  assert.equal(p.completeness.filled, 1)

  const empty = buildResearchProfile("u2", undefined)
  assert.equal(empty.imported, null)
  assert.equal(empty.role, "unknown")
  assert.deepEqual(empty.declared, {})
  assert.equal(empty.completeness.percent, 0)
  assert.equal(buildResearchProfile("u3", { imported: {}, imported_source: null, imported_at: null, declared: "hỏng", declared_updated_at: null, position: null, dept_name: null }).imported, null)
})
