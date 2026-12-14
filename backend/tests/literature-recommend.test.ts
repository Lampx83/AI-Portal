import { test } from "node:test"
import assert from "node:assert/strict"
import { buildSignals, isMeaningfulTopic, mergeRecommendations, pickQueries, type RecommendInput } from "../src/lib/literature/recommend"
import type { RankedPaper } from "../src/lib/literature/types"

const now = new Date("2026-12-04T00:00:00Z")
const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000).toISOString()
const empty: RecommendInput = { now, projects: [], writings: [], searches: [], saved: [], interests: [], maps: [], works: [] }

test("bỏ chủ đề gõ bừa và tên giữ chỗ", () => {
  for (const bad of ["fdsfsdf", "  ", "x", "test", "Dự án mới", "123456", "Bài chưa đặt tên", "Untitled document", "Bài mẫu — Khóa luận tốt nghiệp (ĐHCQ)", "Thuyết minh đề tài nghiên cứu khoa học sinh viên (khung)"]) assert.equal(isMeaningfulTopic(bad), false, bad)
  for (const ok of ["AI", "PLS-SEM", "chuyển đổi số", "tourism", "Cá nhân hóa"]) assert.equal(isMeaningfulTopic(ok), true, ok)
})

test("gom tín hiệu từ tìm kiếm, dự án, bài đang viết, bài lưu, sở thích, bản đồ và công trình", () => {
  const s = buildSignals({
    ...empty,
    searches: [{ query: "green finance bank performance", createdAt: daysAgo(1) }],
    projects: [{ id: "p1", name: "Du lịch", keywords: ["destination loyalty", "tourism image"], stage: "write", updatedAt: daysAgo(3) }],
    writings: [{ title: "Teacher burnout in higher education", updatedAt: daysAgo(2) }],
    saved: [{ title: "Supply chain resilience under disruption", createdAt: daysAgo(10) }],
    interests: [{ key: "fdsfsdf", label: "fdsfsdf", weight: 0.9, source: "declared" }, { key: "learning analytics", label: "learning analytics", weight: 0.9, source: "declared" }],
    maps: [{ topic: "auditor independence", updatedAt: daysAgo(20) }],
    works: [{ title: "Inflation targeting in emerging economies", year: 2025 }],
  })
  assert.deepEqual([...new Set(s.map((x) => x.kind))].sort(), ["interest", "map", "project", "saved", "search", "work", "writing"])
  assert.ok(!s.some((x) => x.text.includes("fdsfsdf")))
  assert.ok(s.every((x, i) => i === 0 || s[i - 1].weight >= x.weight))
  assert.equal(s.find((x) => x.kind === "project")!.text, "destination loyalty tourism image")
})

test("tìm kiếm mới nặng hơn tìm kiếm cũ; quá 60 ngày thì bỏ; lặp lại thì tăng", () => {
  const s = buildSignals({ ...empty, searches: [{ query: "old topic alpha", createdAt: daysAgo(40) }, { query: "fresh topic beta", createdAt: daysAgo(1) }, { query: "ancient topic", createdAt: daysAgo(90) }] })
  assert.deepEqual(s.map((x) => x.text), ["fresh topic beta", "old topic alpha"])
  const once = buildSignals({ ...empty, searches: [{ query: "mobile learning", createdAt: daysAgo(5) }] })[0].weight
  const thrice = buildSignals({ ...empty, searches: [5, 6, 7].map((d) => ({ query: "Mobile learning", createdAt: daysAgo(d) })) })
  assert.equal(thrice.length, 1)
  assert.ok(thrice[0].weight > once)
})

test("dự án đang chọn đứng đầu; dự án đang viết/công bố nặng hơn dự án thường; dự án bỏ lâu thì không tính", () => {
  const p = (id: string, kw: string, stage: "review" | "publish", updated: number) => ({ id, name: kw, keywords: [kw], stage, updatedAt: daysAgo(updated) })
  const s = buildSignals({ ...empty, currentProjectId: "cur", projects: [p("a", "topic review", "review", 1), p("b", "topic publish", "publish", 1), p("cur", "topic current", "review", 400), p("old", "topic stale", "publish", 400)] })
  assert.deepEqual(s.map((x) => x.text), ["topic current", "topic publish", "topic review"])
})

test("không có từ khoá thì lấy câu hỏi nghiên cứu (bỏ cụm mở đầu chung chung), rồi tới tên dự án", () => {
  const s = buildSignals({ ...empty, projects: [
    { id: "q", name: "Nhóm 2", keywords: [], question: "Nghiên cứu ảnh hưởng của mạng xã hội đến ý định mua của sinh viên", updatedAt: daysAgo(1) },
    { id: "n", name: "Quản trị chuỗi cung ứng", keywords: [], updatedAt: daysAgo(2) },
  ] })
  assert.deepEqual(s.map((x) => x.text), ["mạng xã hội đến ý định mua của sinh viên", "Quản trị chuỗi cung ứng"])
})

test("chọn truy vấn đa dạng: tối đa 4, mỗi loại tối đa 2, bỏ truy vấn gần trùng", () => {
  const q = pickQueries(buildSignals({
    ...empty,
    searches: ["alpha beta gamma", "delta epsilon zeta", "theta iota kappa", "alpha beta gamma delta"].map((query, i) => ({ query, createdAt: daysAgo(i) })),
    interests: [{ key: "a", label: "omega sigma", weight: 0.9, source: "declared" }],
    maps: [{ topic: "lambda omicron", updatedAt: daysAgo(1) }],
    works: [{ title: "upsilon omega phi", year: 2025 }],
  }))
  assert.equal(q.length, 4)
  assert.equal(q.filter((x) => x.kind === "search").length, 2)
  assert.ok(!q.some((x) => x.text === "alpha beta gamma delta"))
})

const paper = (key: string, title: string, score = 1, abstract = ""): RankedPaper => ({ key, title, abstract, authors: [], sources: [], score, reasons: [], type: "other" }) as unknown as RankedPaper

test("chỉ giữ bài thật sự khớp chủ đề, luân phiên giữa các tín hiệu, ghi rõ lý do", () => {
  const [a, b] = buildSignals({ ...empty, searches: [{ query: "tourism destination loyalty", createdAt: daysAgo(1) }], maps: [{ topic: "auditor independence", updatedAt: daysAgo(1) }] })
  const out = mergeRecommendations(
    [
      { signal: a, items: [paper("1", "Destination loyalty in tourism", 2), paper("x", "Arabidopsis root development", 9), paper("2", "Tourism loyalty drivers", 1)] },
      { signal: b, items: [paper("3", "Auditor independence and audit quality", 0.5), paper("1", "Destination loyalty in tourism", 2)] },
    ],
    {}
  )
  assert.deepEqual(out.map((p) => p.key), ["1", "3", "2"])
  assert.deepEqual([out[1].because.kind, out[1].because.label], ["map", "auditor independence"])
})

test("bài đã lưu, đã chê hay là công trình của chính mình thì không gợi ý lại", () => {
  const [s] = buildSignals({ ...empty, searches: [{ query: "mobile learning", createdAt: daysAgo(1) }] })
  const items = [paper("saved", "Mobile learning one"), paper("2", "My Own Mobile Learning Paper"), paper("3", "Mobile learning three")]
  const out = mergeRecommendations([{ signal: s, items }], { keys: ["saved"], titles: ["my own mobile learning paper"] })
  assert.deepEqual(out.map((p) => p.key), ["3"])
})

test("truy vấn tiếng Việt được so với bản dịch tiếng Anh", () => {
  const [s] = buildSignals({ ...empty, searches: [{ query: "chuyển đổi số giáo dục đại học", createdAt: daysAgo(1) }] })
  const out = mergeRecommendations([{ signal: s, translated: "digital transformation higher education", items: [paper("1", "Digital transformation in higher education"), paper("2", "Soil chemistry")] }], {})
  assert.deepEqual(out.map((p) => p.key), ["1"])
})

test("chủ đề tiếng Việt từ ba âm tiết: trùng một từ ghép lẻ («công nghệ») chưa phải đúng chủ đề", () => {
  const signal = { kind: "interest" as const, ref: "cong nghe thong tin", text: "Công nghệ thông tin", label: "Công nghệ thông tin", weight: 0.35 }
  const p = (key: string, title: string) => ({ key, title, authors: [], score: 1, reasons: [] }) as unknown as RankedPaper
  const out = mergeRecommendations(
    [
      {
        signal,
        items: [
          p("a", "Kế toán doanh thu, chi phí tại Công ty Cổ phần Đầu tư Công nghệ ANCOM"),
          p("b", "Công tác truyền thông nội bộ và thông tin về công nghệ tại doanh nghiệp"),
          p("c", "Ứng dụng công nghệ thông tin trong quản lý đào tạo đại học"),
        ],
      },
    ],
    {}
  )
  assert.deepEqual(out.map((x) => x.key), ["c"])
})

// Phản hồi người dùng thử 14/12: dự án (mức 4) không bao giờ tới được 4 câu truy vấn.
test("luôn dành một chỗ cho dự án đang làm dù nó nhẹ hơn tìm kiếm và sở thích", () => {
  const q = pickQueries(buildSignals({
    ...empty,
    searches: ["alpha beta", "gamma delta"].map((query) => ({ query, createdAt: daysAgo(1) })),
    interests: ["omega sigma", "kappa theta"].map((label) => ({ key: label, label, weight: 1, source: "declared" as const })),
    projects: [{ id: "p1", name: "Dự án của tôi", keywords: ["adaptive tutoring"], stage: "review", updatedAt: daysAgo(1) }],
  }))
  assert.equal(q.length, 4)
  assert.deepEqual(q.filter((x) => x.kind === "project").map((x) => x.text), ["adaptive tutoring"])
  assert.deepEqual(q.map((x) => x.kind), ["search", "search", "interest", "project"])
})

test("không có dự án thì vẫn chọn theo trọng số như cũ", () => {
  const q = pickQueries(buildSignals({
    ...empty,
    searches: ["alpha beta", "gamma delta"].map((query) => ({ query, createdAt: daysAgo(1) })),
    interests: ["omega sigma", "kappa theta"].map((label) => ({ key: label, label, weight: 1, source: "declared" as const })),
  }))
  assert.deepEqual(q.map((x) => x.kind), ["search", "search", "interest", "interest"])
})

// «data-driven» kéo về bài dự báo thời tiết.
const generic = { kind: "search" as const, ref: "data driven", text: "data driven", label: "data driven", weight: 1.1 }
const weather = () => paper("w", "End-to-end data-driven weather prediction", 9)
const tutoring = () => paper("t", "Data-driven adaptive tutoring in personalized learning", 1)

test("câu chỉ gồm từ phương pháp chung chung: bài phải dính thêm một chủ đề cụ thể của người dùng", () => {
  const out = mergeRecommendations([{ signal: generic, items: [weather(), tutoring()] }], {}, 10, ["data driven", "AI", "personalized learning"])
  assert.deepEqual(out.map((p) => p.key), ["t"])
})

test("chủ đề neo có thể là bản dịch của câu tiếng Việt", () => {
  const vi = { kind: "search" as const, ref: "ca nhan hoa hoc tap", text: "cá nhân hóa học tập", label: "cá nhân hóa học tập", weight: 1 }
  const out = mergeRecommendations(
    [{ signal: generic, items: [weather(), tutoring()] }, { signal: vi, translated: "personalized learning", items: [] }],
    {}, 10, ["data driven", "cá nhân hóa học tập"]
  )
  assert.deepEqual(out.map((p) => p.key), ["t"])
})

test("người chỉ có chủ đề chung chung, và câu cụ thể, thì không lọc thêm", () => {
  assert.deepEqual(mergeRecommendations([{ signal: generic, items: [weather()] }], {}, 10, ["data driven", "AI"]).map((p) => p.key), ["w"])
  const specific = { kind: "search" as const, ref: "weather prediction", text: "weather prediction", label: "weather prediction", weight: 1 }
  assert.deepEqual(mergeRecommendations([{ signal: specific, items: [weather()] }], {}, 10, ["weather prediction", "personalized learning"]).map((p) => p.key), ["w"])
})

test("giữ chỗ cho dự án bằng cách thay câu nhẹ nhất, không đẩy mất câu nặng hơn chỉ vì trùng từ với dự án", () => {
  const signals = buildSignals({
    ...empty,
    searches: [{ query: "data driven", createdAt: daysAgo(1) }, { query: "cá nhân hóa", createdAt: daysAgo(1) }],
    interests: ["personalized learning", "AI"].map((label, i) => ({ key: label, label, weight: 1 - i / 10, source: "declared" as const })),
    projects: [{ id: "p1", name: "Cá nhân hóa", keywords: ["AI RESEARCH", "Cá nhân hóa"], stage: "review", updatedAt: daysAgo(1) }],
  })
  assert.deepEqual(pickQueries(signals).map((x) => x.text), ["data driven", "cá nhân hóa", "personalized learning", "AI RESEARCH Cá nhân hóa"])
})
