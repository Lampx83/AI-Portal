import { test } from "node:test"
import assert from "node:assert/strict"
import { LEVEL_IDS, applyLevelsToProfile, applyLevelsToRecommendInput, levelSwitches, summarizeBehaviour, describeIdentity, describeDeclared } from "../src/lib/personalization/levels"
import { inferInterests } from "../src/lib/interests/infer"
import { CATALOG_FIELDS } from "../src/lib/profile/catalog"
import { profileToPersonalFields } from "../src/lib/profile/personal"
import { PRIORITY_WEIGHT, priorityOf } from "../src/lib/interests/priority"
import { buildSignals } from "../src/lib/literature/recommend"
import { createReadTimer } from "../../frontend/lib/read-time"
import { composeCentralLines } from "../src/lib/central-personal"

test("trợ lý Central cũng chỉ dùng mức đang bật", () => {
  const interests = [
    { key: "a", label: "chủ đề tự khai", weight: 0.9, source: "declared" as const },
    { key: "b", label: "chủ đề suy luận", weight: 0.4, source: "inferred" as const },
  ]
  const on = { identity: true, profile: true, behaviour: true, project: true }
  const all = composeCentralLines(profile, interests, on).join("\n")
  assert.ok(all.includes("Khoa B") && all.includes("Kỹ năng tìm tài liệu") && all.includes("chủ đề tự khai"))
  const noIdentity = composeCentralLines(profile, interests, { ...on, identity: false }).join("\n")
  assert.ok(!noIdentity.includes("Khoa B") && !noIdentity.includes("sinh viên") && !noIdentity.includes("Bài X"))
  const noProfile = composeCentralLines(profile, interests, { ...on, profile: false }).join("\n")
  assert.ok(!noProfile.includes("Kỹ năng tìm tài liệu") && !noProfile.includes("chủ đề tự khai"))
  assert.ok(noProfile.includes("chủ đề suy luận"))
})

const profile = {
  role: "student" as const,
  userUnit: "Viện A",
  userPosition: "Sinh viên",
  imported: { role: "student" as const, source: "student_api", unit: "Khoa B", student: { major: "Khoa học dữ liệu", cohort: "K66" }, works: [{ kind: "article" as const, title: "Bài X", year: 2025 }] },
  declared: { research_experience: "none", interest_topics: "tài chính xanh", search_skill: "basic" },
}

test("bốn mức, mặc định đều bật; mức hành vi dùng chung công tắc theo dõi", () => {
  assert.deepEqual([...LEVEL_IDS], ["identity", "profile", "behaviour", "project"])
  assert.deepEqual(levelSwitches(null), { identity: true, profile: true, behaviour: true, project: true })
  assert.deepEqual(levelSwitches({ personalization: { levels: { identity: false, behaviour: false } }, privacy: {} }), { identity: false, profile: true, behaviour: true, project: true })
  assert.equal(levelSwitches({ privacy: { behaviorTracking: false } }).behaviour, false)
  assert.equal(levelSwitches({ personalization: { levels: { project: "no" } } }).project, true)
})

test("tắt mức 1 thì không dùng đơn vị, ngành, vai trò, công trình nhập từ nguồn ngoài", () => {
  const f = profileToPersonalFields(applyLevelsToProfile(profile, { identity: false, profile: true, behaviour: true, project: true }))
  assert.equal(f.unit, undefined)
  assert.equal(f.role, "unknown")
  assert.ok(!f.interests.some((i) => i.label.includes("Khoa học dữ liệu")))
  assert.ok(f.interests.some((i) => i.label === "tài chính xanh"))
})

test("tắt mức 2 thì không dùng điều tự khai", () => {
  const f = profileToPersonalFields(applyLevelsToProfile(profile, { identity: true, profile: false, behaviour: true, project: true }))
  assert.equal(f.unit, "Khoa B")
  assert.deepEqual(f.experience, {})
  assert.ok(!f.interests.some((i) => i.label === "tài chính xanh"))
})

test("mức 1 chỉ liệt kê trường học vấn dùng cho cá nhân hoá, không có định danh", () => {
  const items = describeIdentity(profile)
  assert.deepEqual(items.map((i) => i.key), ["role", "unit", "major", "cohort", "works"])
  assert.equal(items.find((i) => i.key === "major")!.value, "Khoa học dữ liệu")
  assert.deepEqual(describeIdentity({ role: "unknown", imported: null, declared: {} }), [])
})

test("mức 2 hiện câu đã trả lời bằng nhãn lựa chọn; danh mục có đối tượng nghiên cứu", () => {
  const items = describeDeclared({ research_experience: "none", interest_topics: "tài chính xanh", bogus: "x" })
  assert.deepEqual(items.map((i) => i.key), ["research_experience", "interest_topics"])
  assert.notEqual(items[0].value, "none")
  assert.equal(items[1].value, "tài chính xanh")
  assert.ok(CATALOG_FIELDS.some((f) => f.id === "study_objects" && f.section === "interests" && !f.required))
})

test("mức 3 tóm tắt theo loại hành vi và phút đọc", () => {
  const items = summarizeBehaviour([
    { type: "search", n: 4, seconds: 0 },
    { type: "paper_view", n: 2, seconds: 0 },
    { type: "paper_open", n: 1, seconds: 0 },
    { type: "paper_download", n: 2, seconds: 0 },
    { type: "read_time", n: 3, seconds: 150 },
    { type: "tool_open", n: 5, seconds: 0 },
    { type: "paper_feedback", n: 1, seconds: 0 },
    { type: "suggestion_feedback", n: 1, seconds: 0 },
    { type: "interest_edit", n: 1, seconds: 0 },
  ], 2)
  assert.deepEqual(Object.fromEntries(items.map((i) => [i.key, i.value])), { searches: "4", views: "2", opens: "3", readMinutes: "3", saved: "2", tools: "5", feedback: "2", interestEdits: "1" })
})

test("gợi ý chỉ lấy tín hiệu của mức đang bật; bài đã lưu vẫn không gợi ý lại", () => {
  const input = {
    projects: [{ id: "p", name: "P", keywords: ["k"], updatedAt: new Date() }],
    writings: [{ title: "W", updatedAt: new Date() }],
    maps: [{ topic: "M", updatedAt: new Date() }],
    searches: [{ query: "S", createdAt: new Date() }],
    saved: [{ title: "V", createdAt: new Date() }],
    interests: [],
    works: [{ title: "C" }],
  }
  const on = { identity: true, profile: true, behaviour: true, project: true }
  assert.deepEqual(applyLevelsToRecommendInput(input, on), input)
  const noProject = applyLevelsToRecommendInput(input, { ...on, project: false })
  assert.deepEqual([noProject.projects, noProject.writings, noProject.maps.length], [[], [], 1])
  const noBehaviour = applyLevelsToRecommendInput(input, { ...on, behaviour: false })
  // Chủ đề bản đồ trắc lượng do chính câu tìm sinh ra nên thuộc mức hành vi.
  assert.deepEqual([noBehaviour.searches, noBehaviour.saved, noBehaviour.maps, noBehaviour.works.length], [[], [], [], 1])
  assert.deepEqual(applyLevelsToRecommendInput(input, { ...on, identity: false }).works, [])
})

test("đọc tóm tắt đủ lâu là tín hiệu sở thích, lướt qua thì không", () => {
  const read = (seconds: number) => [1, 2, 3].map((n) => ({ type: "read_time", payload: { seconds, title: `microfinance outreach villages ${n}` }, createdAt: new Date() }))
  assert.ok(inferInterests({ events: read(60) }).some((i) => i.label.includes("microfinance")))
  assert.equal(inferInterests({ events: read(5) }).length, 0)
})

test("mức độ quan tâm quy ra trọng số và ngược lại; chủ đề tự thêm mặc định là «quan tâm»", () => {
  assert.deepEqual([PRIORITY_WEIGHT.high, PRIORITY_WEIGHT.medium, PRIORITY_WEIGHT.low], [1, 0.8, 0.3])
  assert.deepEqual([1, 0.9, 0.8, 0.3].map(priorityOf), ["high", "medium", "medium", "low"])
})

test("gợi ý xếp chủ đề rất quan tâm trên chủ đề ít quan tâm", () => {
  const signals = buildSignals({
    projects: [], writings: [], searches: [], saved: [], maps: [], works: [],
    interests: [
      { key: "a", label: "green finance", weight: PRIORITY_WEIGHT.low, source: "declared" },
      { key: "b", label: "teacher burnout", weight: PRIORITY_WEIGHT.high, source: "declared" },
    ],
  })
  assert.deepEqual(signals.map((s) => s.text), ["teacher burnout", "green finance"])
  assert.ok(signals[0].weight > 0.8 && signals[1].weight < 0.45)
})

function timer() {
  const sent: [string, number, string][] = []
  let t = 0
  const r = createReadTimer((key, seconds, title) => sent.push([key, seconds, title]), () => t)
  return { r, sent, at: (sec: number) => void (t = sec * 1000) }
}

test("thời gian đọc: ghi khi đóng tóm tắt, bỏ lượt lướt dưới 5 giây, chặn trên 10 phút", () => {
  const { r, sent, at } = timer()
  r.sync([{ key: "a", title: "A" }, { key: "b", title: "B" }])
  at(3)
  r.sync([{ key: "a", title: "A" }])
  at(42)
  r.sync([{ key: "c", title: "C" }])
  at(2000)
  r.sync([])
  assert.deepEqual(sent, [["a", 42, "A"], ["c", 600, "C"]])
})

test("thời gian đọc: thẻ trình duyệt bị ẩn thì không tính", () => {
  const { r, sent, at } = timer()
  r.sync([{ key: "a", title: "A" }])
  at(10)
  r.pause()
  at(500)
  r.resume()
  at(520)
  r.sync([])
  assert.deepEqual(sent, [["a", 10, "A"], ["a", 20, "A"]])
})
