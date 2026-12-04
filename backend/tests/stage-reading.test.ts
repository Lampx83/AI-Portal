import { test } from "node:test"
import assert from "node:assert/strict"
import { mergeGroups, parseInstanceResources, projectTopic, readingPlan, type ReadingGroup } from "../src/lib/literature/stage-reading"
import { explainMatch, mergeRecommendations } from "../src/lib/literature/recommend"
import { STAGE_IDS } from "../src/lib/personalization/types"
import { LIFECYCLE_STAGES } from "../src/lib/project-lifecycle"
import type { RankedPaper } from "../src/lib/literature/types"

const methods = [{ code: "pls_sem", labelVi: "PLS-SEM", labelEn: "PLS-SEM" }]
const ids = (g: ReadingGroup[]) => g.map((x) => x.id)

test("chủ đề dự án: từ khoá trước, rồi câu hỏi, rồi tên; chữ gõ bừa thì bỏ", () => {
  assert.equal(projectTopic({ name: "Tên", keywords: ["green finance", "bank performance", "fdsfsdf"], question: "q" }), "green finance bank performance")
  assert.equal(projectTopic({ name: "Tên", keywords: [], question: "Tác động của tín dụng xanh đến lợi nhuận ngân hàng?" }), "tín dụng xanh đến lợi nhuận ngân hàng")
  assert.equal(projectTopic({ name: "Giữ chân khách hàng", keywords: [] }), "Giữ chân khách hàng")
  assert.equal(projectTopic({ name: "fdsfsdf", keywords: [] }), null)
})

test("giai đoạn nào cũng có câu hỏi khi đọc, tài liệu hướng dẫn https và đúng công cụ của giai đoạn", () => {
  for (const [i, stage] of STAGE_IDS.entries()) {
    const plan = readingPlan(stage, { topic: "green finance", methods })
    assert.ok(plan.questions.length >= 2, stage)
    assert.ok(plan.guides.length >= 1 && plan.guides.every((g) => g.url.startsWith("https://")), stage)
    assert.ok(plan.groups.length >= 1 && plan.groups.length <= 3, stage)
    assert.equal(new Set(ids(plan.groups)).size, plan.groups.length)
    assert.deepEqual(plan.tools.map((x) => x.alias), LIFECYCLE_STAGES[i].tools.map((x) => x.alias))
  }
})

test("tổng quan tìm bài tổng quan hệ thống; thiết kế tìm thang đo và nghiên cứu cùng phương pháp", () => {
  const review = readingPlan("review", { topic: "green finance", methods: [] })
  const sys = review.groups.find((g) => g.id === "systematic")!
  assert.ok(sys.text.includes("green finance") && sys.text.includes("systematic review") && sys.types?.includes("review"))
  const design = readingPlan("design", { topic: "green finance", methods })
  assert.ok(design.groups.find((g) => g.id === "samemethod")!.text.includes("PLS-SEM"))
  assert.ok(ids(design.groups).includes("measures"))
  assert.ok(!ids(readingPlan("design", { topic: "green finance", methods: [] }).groups).includes("samemethod"))
})

test("thiếu chủ đề: tìm hiểu không đoán bừa; phân tích vẫn có hướng dẫn phương pháp", () => {
  assert.deepEqual(readingPlan("explore", { topic: null, methods: [] }).groups, [])
  const withMethod = readingPlan("analyze", { topic: null, methods })
  assert.ok(withMethod.groups[0].core.includes("PLS-SEM"))
  const none = readingPlan("analyze", { topic: null, methods: [] })
  assert.ok(none.groups[0].core.includes("statistical method"))
})

test("phân tích thêm bài về cảnh báo thiết kế; công bố chỉ có nhóm tạp chí đích khi dự án đã khai", () => {
  const a = readingPlan("analyze", { topic: "green finance", methods, adviceQueries: ["minimum sample size PLS-SEM power analysis"] })
  assert.ok(a.groups.some((g) => g.id === "advice" && g.core.includes("sample size")))
  assert.ok(ids(readingPlan("publish", { topic: "green finance", methods: [], targetVenue: "Journal of Banking" }).groups).includes("venue"))
  assert.ok(!ids(readingPlan("publish", { topic: "green finance", methods: [] }).groups).includes("venue"))
})

const paper = (key: string, title: string, extra: Partial<RankedPaper> = {}) =>
  ({ key, title, authors: [], isOpenAccess: false, type: "review", sources: ["openalex"], score: 1, reasons: [], ...extra }) as RankedPaper

test("bài phải khớp chủ đề chứ không chỉ khớp chữ «systematic review»; không lặp giữa các nhóm", () => {
  const groups = readingPlan("review", { topic: "green finance", methods: [] }).groups
  const out = mergeGroups(
    groups.map((group) => ({
      group,
      items: [
        paper("a", "Green finance: a systematic review", { citationCount: 5, score: 3 }),
        paper("x", "Nursing burnout: a systematic review and meta-analysis", { score: 9 }),
        paper("b", "Green finance and banks", { citationCount: 900, score: 2 }),
        paper("c", "Green finance in Asia", { citationCount: 50, score: 1 }),
        paper("saved", "Green finance saved before", { score: 8 }),
      ],
    })),
    ["saved"],
    1
  )
  const keys = out.flatMap((g) => g.papers.map((p) => p.key))
  assert.ok(!keys.includes("x") && !keys.includes("saved"))
  assert.equal(new Set(keys).size, keys.length)
  assert.equal(out[0].papers[0].key, "a")
  assert.equal(out.find((g) => g.id === "foundational")!.papers[0].key, "b")
})

test("bản dịch dùng để so khớp; nhóm tạp chí đích chỉ giữ bài của tạp chí đó; nhóm rỗng thì bỏ", () => {
  const groups = readingPlan("publish", { topic: "tín dụng xanh", methods: [], targetVenue: "Journal of Banking" }).groups
  const out = mergeGroups(
    groups.map((group) => ({
      group,
      translated: "green credit",
      items: [paper("a", "Green credit and risk", { venue: "Energy Policy", score: 5 }), paper("b", "Green credit supply", { venue: "Journal of Banking & Finance" })],
    })),
    []
  )
  assert.deepEqual(out.find((g) => g.id === "venue")!.papers.map((p) => p.key), ["b"])
  assert.deepEqual(mergeGroups([{ group: groups[0], items: [] }], []), [])
})

test("giải thích: bài khớp cụm từ nào và khớp ở tiêu đề hay tóm tắt", () => {
  assert.deepEqual(explainMatch(paper("a", "Green credit and bank risk", { abstract: "Profitability of lenders" }), "green credit profitability"), { terms: ["green credit", "profitability"], inTitle: true })
  assert.deepEqual(explainMatch(paper("b", "A study", { abstract: "Supply of green credit" }), "green credit"), { terms: ["green credit"], inTitle: false })
  assert.deepEqual(explainMatch(paper("c", "Tín dụng xanh ở Việt Nam"), "tín dụng xanh đến lợi nhuận"), { terms: ["tín dụng xanh"], inTitle: true })
  assert.equal(explainMatch(paper("d", "Nursing burnout"), "green credit"), undefined)
})

test("mỗi bài gợi ý mang theo lý do khớp; mỗi nhóm cho biết đã tìm bằng câu nào", () => {
  const groups = readingPlan("review", { topic: "green finance", methods: [] }).groups
  const out = mergeGroups([{ group: groups[0], items: [paper("a", "Green finance: a systematic review")] }], [])
  assert.equal(out[0].query, "green finance systematic review meta-analysis")
  assert.deepEqual(out[0].papers[0].match, { terms: ["green finance"], inTitle: true })
  const translated = mergeGroups([{ group: readingPlan("explore", { topic: "tín dụng xanh", methods: [] }).groups[0], translated: "green credit review", items: [paper("b", "Green credit supply")] }], [])
  assert.deepEqual(translated[0].papers[0].match, { terms: ["green credit"], inTitle: true })
  const rec = mergeRecommendations([{ signal: { kind: "search", text: "green finance", label: "green finance", weight: 1 }, items: [paper("r", "Green finance in Asia")] }], {})
  assert.deepEqual(rec[0].match, { terms: ["green finance"], inTitle: true })
})

test("tài liệu riêng của đơn vị đọc từ cấu hình: chỉ nhận giai đoạn đúng và địa chỉ http(s)", () => {
  const raw = JSON.stringify([
    { stage: "review", title: "Hướng dẫn tổng quan của đơn vị", url: "https://example.org/a", note: "đọc trước" },
    { stage: "review", title: "Độc", url: "javascript:alert(1)" },
    { stage: "nope", title: "Sai", url: "https://example.org/b" },
    { stage: "write", title: "", url: "https://example.org/c" },
  ])
  assert.deepEqual(parseInstanceResources(raw), [{ stage: "review", title: "Hướng dẫn tổng quan của đơn vị", url: "https://example.org/a", note: "đọc trước" }])
  assert.deepEqual(parseInstanceResources("không phải json"), [])
  assert.deepEqual(parseInstanceResources(""), [])
})
