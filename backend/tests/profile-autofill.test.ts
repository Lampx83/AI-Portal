// Tự điền hồ sơ nghiên cứu cho giảng viên từ dữ liệu nhân sự: chỉ điền mục có bằng chứng,
// người dùng sửa hay xoá thì lời người dùng thắng.
import { test } from "node:test"
import assert from "node:assert/strict"
import { buildHrmDirectory } from "../src/lib/profile/hrm"
import { autofillFromImported, mergeAutofill, parseTopicSuggestion, suggestTopics, topicsHash } from "../src/lib/profile/autofill"
import { buildResearchProfile } from "../src/lib/profile/store"
import { applyLevelsToProfile, describeDeclared, ALL_LEVELS_ON } from "../src/lib/personalization/levels"
import { profileToPersonalFields } from "../src/lib/profile/personal"
import type { ImportedProfile } from "../src/lib/profile/types"

const NOW = new Date("2026-12-11T00:00:00Z")
const staff = [{ ID_NhanVien: "1", MaQuanLy: "00001", HoTen: "Nguyễn Văn A", Email: "a@example.test", ChucDanh: "Giảng viên" }]
const me = (role: string) => `Nguyễn Văn A (00001) - ${role}, Trần B (00002) - Chủ trì`

const works = {
  baiBao: [
    { TenBaiBao: "Bài Scopus", NgayCongBo: "01/02/2025", PhamVi: "Quốc tế", Loai: "Danh mục Scopus, ESCI (ISI) - Q1", ThanhVien: me("Tác giả chính") },
    { TenBaiBao: "Bài quốc tế thường", NgayCongBo: "01/02/2024", PhamVi: "Quốc tế", Loai: "Công bố bài báo quốc tế khác (Tạp chí quốc tế ngoài ISI hoặc Scopus)", ThanhVien: me("Đồng tác giả") },
    { TenBaiBao: "Bài cũ trong nước", NgayCongBo: "01/02/2012", PhamVi: "Trong nước", Loai: "Bài đăng trên tạp chí trong nước", ThanhVien: me("Tác giả") },
    { TenBaiBao: "Bài của người trùng mã khác tên", NgayCongBo: "01/02/2001", PhamVi: "Quốc tế", Loai: "Danh mục Scopus", ThanhVien: "Lê C (00001) - Tác giả" },
  ],
  deTai: [
    { TenDeTai: "Đề tài làm chủ trì", NgayBatDau: "01/03/2023", ThanhVien: me("Chủ trì") },
    { TenDeTai: "Đề tài tham gia", NgayBatDau: "01/03/2022", ThanhVien: me("Thành viên") },
  ],
}

test("HRM: bằng chứng nghiên cứu là các con số đếm; «ngoài ISI» không tính là Scopus/WoS", () => {
  const imp = buildHrmDirectory({ vienChuc: staff, works, worksSince: 2021 }).byEmail.get("a@example.test")!
  assert.deepEqual(imp.record, { projects: 2, projectsLed: 1, indexed: 1, international: 2, domestic: 1, firstYear: 2012 })
  // danh sách tên công trình vẫn chỉ gồm phần gần đây
  assert.ok(!imp.works!.some((w) => w.title === "Bài cũ trong nước"))
  assert.equal(imp.worksTotal, 4)
  // không lưu mã số, tên người khác, vai trò dạng chữ
  assert.doesNotMatch(JSON.stringify(imp), /00001|00002|Trần B|Chủ trì"|Thành viên/)
})

const lecturer = (over: Partial<ImportedProfile> = {}): ImportedProfile => ({ role: "lecturer", source: "hrm", ...over })

test("điền các mục có bằng chứng, kèm lý do đọc được", () => {
  const a = autofillFromImported(lecturer({ record: { projects: 2, projectsLed: 1, indexed: 3, international: 4, domestic: 5, firstYear: 2012 } }), NOW)
  assert.deepEqual(a.values, {
    research_experience: "led",
    research_years: 15,
    report_writing: "paper",
    published_before: "ranked",
    doc_languages: ["vi", "en"],
  })
  assert.match(a.basis.research_experience.vi, /chủ trì 1 đề tài/i)
  assert.match(a.basis.published_before.vi, /3 bài.*Scopus\/WoS/)
  assert.match(a.basis.research_years.vi, /2012/)
})

test("mức bằng chứng thấp hơn thì điền mức thấp hơn", () => {
  const of = (r: Partial<NonNullable<ImportedProfile["record"]>>) =>
    autofillFromImported(lecturer({ record: { projects: 0, projectsLed: 0, indexed: 0, international: 0, domestic: 0, ...r } }), NOW).values
  assert.equal(of({ projects: 1 }).research_experience, "joined_1")
  assert.equal(of({ projects: 3 }).research_experience, "joined_2plus")
  assert.equal(of({ international: 1 }).published_before, "international")
  assert.equal(of({ domestic: 2 }).published_before, "domestic")
  assert.equal(of({ domestic: 2 }).doc_languages, undefined)
})

test("không có bằng chứng thì để trống, không đoán «chưa từng»; không bao giờ tự đánh giá kỹ năng thay người dùng", () => {
  assert.deepEqual(autofillFromImported(lecturer(), NOW).values, {})
  assert.deepEqual(autofillFromImported(lecturer({ academicDegree: "Tiến sĩ" }), NOW).values, { report_writing: "thesis" })
  assert.deepEqual(autofillFromImported({ role: "student", source: "student_api", student: { major: "Kiểm toán" } }, NOW).values, {})
  const all = autofillFromImported(lecturer({ academicDegree: "Tiến sĩ", record: { projects: 5, projectsLed: 2, indexed: 9, international: 9, domestic: 9, firstYear: 2000 } }), NOW).values
  for (const k of ["search_skill", "analysis_skill", "ai_skill", "analysis_tools", "method_knowledge", "orientation", "goals"]) assert.equal(all[k], undefined, k)
})

test("hồ sơ đồng bộ trước đây (chỉ có số công bố của kỳ báo cáo) vẫn điền được mục đã công bố", () => {
  const v = autofillFromImported(lecturer({ publications: { periodFrom: "2024-01-01", periodTo: "2026-12-01", count: 3, q1q2: 1 } }), NOW).values
  assert.equal(v.published_before, "ranked")
})

test("người dùng sửa thì giá trị của họ thắng; xoá thì không điền lại", () => {
  const m = mergeAutofill({ published_before: "domestic" }, { published_before: "ranked", research_experience: "led", doc_languages: ["vi", "en"] }, ["doc_languages"])
  assert.deepEqual(m.declared, { published_before: "domestic", research_experience: "led" })
  assert.deepEqual(m.autoFields, ["research_experience"])
})

test("gợi ý của AI chỉ nhận mã lĩnh vực có trong danh mục, bỏ phần thừa và chữ Hán", () => {
  const raw = '<think>x</think>```json\n{"fields":["it_ai","khong_co","other","education"],"topics":["học máy"," phân tích học tập ","học máy","研究","' + "a".repeat(200) + '"],"objects":["sinh viên"]}\n```'
  assert.deepEqual(parseTopicSuggestion(raw), {
    interest_fields: ["it_ai", "education"],
    interest_topics: "học máy, phân tích học tập",
    study_objects: "sinh viên",
  })
  assert.equal(parseTopicSuggestion("không phải JSON"), null)
  assert.equal(parseTopicSuggestion('{"fields":[],"topics":[],"objects":[]}'), null)
})

test("gọi AI chỉ gửi đơn vị và tên công trình, không gửi gì về người", async () => {
  let sent = ""
  const out = await suggestTopics(lecturer({ unit: "Khoa A", works: [{ kind: "article", title: "Học máy trong giáo dục", year: 2025 }] }), async (_s, user) => {
    sent = user
    return '{"fields":["education"],"topics":["học máy"],"objects":[]}'
  })
  assert.deepEqual(out, { interest_fields: ["education"], interest_topics: "học máy" })
  assert.ok(sent.includes("Khoa A") && sent.includes("Học máy trong giáo dục"))
  assert.equal(await suggestTopics(lecturer({ unit: "Khoa A" }), async () => assert.fail("không có công trình thì không gọi")), null)
})

test("mã băm đổi khi danh sách công trình đổi", () => {
  const w = (t: string) => lecturer({ works: [{ kind: "article", title: t }] })
  assert.equal(topicsHash(w("A")), topicsHash(w("A")))
  assert.notEqual(topicsHash(w("A")), topicsHash(w("B")))
  assert.equal(topicsHash(lecturer()), "")
})

const row = {
  imported: lecturer({ record: { projects: 2, projectsLed: 1, indexed: 3, international: 4, domestic: 0, firstYear: 2012 }, works: [{ kind: "article", title: "X" }] }),
  imported_source: "hrm",
  imported_at: NOW,
  declared: { search_skill: "advanced" },
  declared_updated_at: null,
  autofill: { values: { interest_fields: ["it_ai"], interest_topics: "học máy" } },
  dismissed: ["research_years"],
  position: null,
  dept_name: null,
}

test("hồ sơ hợp nhất gồm cả mục tự điền, đánh dấu rõ mục nào, và tính vào mức hoàn thiện", () => {
  const p = buildResearchProfile("u", row)
  assert.equal(p.declared.search_skill, "advanced")
  assert.equal(p.declared.research_experience, "led")
  assert.equal(p.declared.interest_topics, "học máy")
  assert.equal(p.declared.research_years, undefined)
  assert.ok(p.autoFields!.includes("interest_topics") && !p.autoFields!.includes("search_skill"))
  assert.match(p.autoBasis!.interest_topics.vi, /AI/)
  assert.ok(p.completeness.percent >= 40)
})

test("tắt mức 1 thì bỏ luôn mục suy ra từ dữ liệu của Trường", () => {
  const off = applyLevelsToProfile(buildResearchProfile("u", row), { ...ALL_LEVELS_ON, identity: false })
  assert.deepEqual(off.declared, { search_skill: "advanced" })
})

test("chủ đề do hệ thống gợi ý có trọng số thấp hơn chủ đề người dùng tự khai", () => {
  const auto = profileToPersonalFields(buildResearchProfile("u", row)).interests.find((i) => i.label === "học máy")!
  const own = profileToPersonalFields(buildResearchProfile("u", { ...row, declared: { interest_topics: "học máy" } })).interests.find((i) => i.label === "học máy")!
  assert.equal(auto.source, "inferred")
  assert.equal(own.source, "declared")
  assert.ok(auto.weight < own.weight)
})

test("trang quyền riêng tư nói rõ mục nào do hệ thống điền", () => {
  const items = describeDeclared({ search_skill: "advanced", published_before: "ranked" }, ["published_before"])
  assert.match(items.find((i) => i.key === "published_before")!.value, /\(hệ thống điền\)$/)
  assert.match(items.find((i) => i.key === "published_before")!.valueEn!, /\(filled by the system\)$/)
  assert.ok(!items.find((i) => i.key === "search_skill")!.value.includes("hệ thống"))
})
