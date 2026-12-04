import { test } from "node:test"
import assert from "node:assert/strict"
import {
  CENTRAL_CONTEXT_MAX_CHARS,
  LIMITS,
  METHOD_CATALOG,
  ResearchContextValidationError,
  formatResearchContextForCentral,
  isEmptyResearchContext,
  normalizeMethodCode,
  normalizeResearchContext,
  parseResearchContextInput,
  parseResearchContextPatch,
} from "../src/lib/project-context"

test("danh mục phương pháp: mã duy nhất, đủ nhãn Việt/Anh, gồm các mã trong brief", () => {
  const codes = METHOD_CATALOG.map((m) => m.code)
  assert.equal(new Set(codes).size, codes.length)
  for (const m of METHOD_CATALOG) {
    assert.match(m.code, /^[a-z0-9_]+$/)
    assert.ok(m.labelVi && m.labelEn)
  }
  for (const c of [
    "ols", "logit", "probit", "poisson", "fe", "re", "pooled", "gmm", "arima", "var", "vecm", "ecm", "garch", "ttest", "anova", "ancova",
    "manova", "chi2", "correlation", "efa", "cfa", "cb_sem", "pls_sem", "mediation", "moderation", "cluster", "kmeans", "ml",
    "content_analysis", "thematic_analysis", "sentiment", "did", "rdd", "iv", "psm", "bayesian",
  ]) {
    assert.ok(codes.includes(c), c)
  }
})

test("chuẩn hoá mã phương pháp: chữ hoa, gạch, bí danh; mã lạ → null", () => {
  assert.equal(normalizeMethodCode("OLS"), "ols")
  assert.equal(normalizeMethodCode(" PLS-SEM "), "pls_sem")
  assert.equal(normalizeMethodCode("Fixed effects"), "fe")
  assert.equal(normalizeMethodCode("t-test"), "ttest")
  assert.equal(normalizeMethodCode("khong-co"), null)
  assert.equal(normalizeMethodCode(""), null)
  assert.equal(normalizeMethodCode(5), null)
  assert.equal(normalizeMethodCode(null), null)
})

test("parseResearchContextInput: làm sạch, bỏ trùng, cắt độ dài, ép kiểu cỡ mẫu", () => {
  const out = parseResearchContextInput({
    researchQuestion: "  Tác động của X đến Y?  ",
    independentVars: ["Giá", " giá ", "Chất lượng", "", 5],
    dependentVars: ["Sự hài lòng"],
    dataType: "cross_section",
    dependentType: "continuous",
    methods: ["OLS", "ols", "PLS-SEM"],
    plannedData: "Khảo sát 300 khách hàng",
    keywords: ["loyalty", "Loyalty", "ngân hàng"],
    sampleSize: "300",
    rác: "bị bỏ",
  })
  assert.ok(out)
  assert.equal(out!.researchQuestion, "Tác động của X đến Y?")
  assert.deepEqual(out!.independentVars, ["Giá", "Chất lượng"])
  assert.deepEqual(out!.methods, ["ols", "pls_sem"])
  assert.deepEqual(out!.keywords, ["loyalty", "ngân hàng"])
  assert.equal(out!.sampleSize, 300)
  assert.equal("rác" in out!, false)
})

test("parseResearchContextInput: rỗng → null; null/undefined → null", () => {
  assert.equal(parseResearchContextInput(null), null)
  assert.equal(parseResearchContextInput(undefined), null)
  assert.equal(parseResearchContextInput({}), null)
  assert.equal(parseResearchContextInput({ researchQuestion: "   ", methods: [] }), null)
})

test("parseResearchContextInput: từ chối đầu vào sai", () => {
  const bad: unknown[] = [
    "chuỗi",
    [1],
    { dataType: "linh tinh" },
    { dependentType: "linh tinh" },
    { methods: ["ols", "phuong-phap-la"] },
    { methods: "ols" },
    { independentVars: "a" },
    { independentVars: Array.from({ length: 30 }, (_, i) => `v${i}`) },
    { keywords: Array.from({ length: 20 }, (_, i) => `k${i}`) },
    { researchQuestion: "x".repeat(LIMITS.researchQuestion + 1) },
    { plannedData: "x".repeat(LIMITS.plannedData + 1) },
    { sampleSize: -3 },
    { sampleSize: "abc" },
    { sampleSize: 1e12 },
    { methods: Array.from({ length: 13 }, (_, i) => METHOD_CATALOG[i].code) },
  ]
  for (const b of bad) assert.throws(() => parseResearchContextInput(b), ResearchContextValidationError, JSON.stringify(b).slice(0, 60))
})

test("normalizeResearchContext (đọc từ DB) không ném lỗi, bỏ mã/kiểu lạ", () => {
  assert.deepEqual(normalizeResearchContext(null), {})
  assert.deepEqual(normalizeResearchContext("x"), {})
  const c = normalizeResearchContext({ methods: ["ols", "lạ"], dataType: "panel", dependentType: "nope", sampleSize: 0, independentVars: ["a"] })
  assert.deepEqual(c, { methods: ["ols"], dataType: "panel", independentVars: ["a"] })
  assert.equal(isEmptyResearchContext(normalizeResearchContext({})), true)
})

test("ký tự điều khiển và NUL bị loại khỏi chuỗi", () => {
  const out = parseResearchContextInput({ researchQuestion: "Câu\u0000 hỏi\u0007?" })
  assert.equal(out!.researchQuestion, "Câu hỏi?")
})

test("formatResearchContextForCentral: tiếng Việt gọn, có giới hạn độ dài, rỗng khi chưa có gì", () => {
  assert.equal(formatResearchContextForCentral(null), "")
  assert.equal(formatResearchContextForCentral({ name: "A", research_context: null }), "")
  const s = formatResearchContextForCentral({
    name: "Lòng trung thành",
    research_context: {
      researchQuestion: "Chất lượng dịch vụ ảnh hưởng thế nào đến lòng trung thành?",
      independentVars: ["Chất lượng dịch vụ"],
      dependentVars: ["Lòng trung thành"],
      dependentType: "continuous",
      dataType: "cross_section",
      sampleSize: 300,
      methods: ["ols", "mediation"],
      keywords: ["loyalty"],
    },
  })
  assert.match(s, /Lòng trung thành/)
  assert.match(s, /Câu hỏi:/)
  assert.match(s, /cỡ mẫu dự kiến 300/)
  assert.match(s, /OLS/)
  assert.ok(s.length <= CENTRAL_CONTEXT_MAX_CHARS)
  const long = formatResearchContextForCentral({
    research_context: { researchQuestion: "q".repeat(LIMITS.researchQuestion), plannedData: "d".repeat(LIMITS.plannedData), independentVars: Array.from({ length: 20 }, (_, i) => `biến độc lập số ${i}`) },
  })
  assert.ok(long.length <= CENTRAL_CONTEXT_MAX_CHARS)
  assert.ok(long.endsWith("…"))
})

test("câu hỏi nghiên cứu dài, nhiều dòng tiếng Việt được nhận và giữ nguyên xuống dòng", () => {
  const rq = Array.from({ length: 12 }, (_, i) => `${i + 1}. Sinh viên sử dụng công cụ phân tích định lượng như thế nào và đánh giá ra sao về tính hữu ích, tính dễ dùng, độ tin cậy của phần diễn giải?`).join("\r\n")
  assert.ok(rq.length > 1500)
  const out = parseResearchContextInput({ researchQuestion: rq })
  assert.equal(out!.researchQuestion, rq.replace(/\r\n/g, "\n"))
  const max = "ữ".repeat(LIMITS.researchQuestion)
  const full = parseResearchContextInput({
    researchQuestion: max,
    plannedData: "ữ".repeat(LIMITS.plannedData),
    independentVars: Array.from({ length: LIMITS.maxIndependentVars }, (_, i) => `${i} ` + "ữ".repeat(LIMITS.varName - 4)),
    keywords: Array.from({ length: LIMITS.maxKeywords }, (_, i) => `${i} ` + "ữ".repeat(LIMITS.keyword - 4)),
  })
  assert.equal(full!.researchQuestion!.length, LIMITS.researchQuestion, "mọi trường đầy tối đa vẫn lưu được")
  assert.ok(LIMITS.researchQuestion >= 5000)
})

test("parseResearchContextPatch: chỉ đổi trường được gửi; rỗng/null = xoá trường", () => {
  assert.deepEqual(parseResearchContextPatch({ researchQuestion: " a\r\nb ", sampleSize: null, keywords: [], methods: ["pls"] }), {
    set: { researchQuestion: "a\nb", methods: ["pls_sem"] },
    unset: ["keywords", "sampleSize"],
  })
  assert.deepEqual(parseResearchContextPatch({}), { set: {}, unset: [] })
  assert.deepEqual(parseResearchContextPatch({ la: 1, dataType: "" }), { set: {}, unset: ["dataType"] })
  for (const bad of ["x", [1], null, { researchQuestion: "x".repeat(LIMITS.researchQuestion + 1) }, { dataType: "sai" }, { sampleSize: -1 }, { independentVars: "a" }]) {
    assert.throws(() => parseResearchContextPatch(bad), ResearchContextValidationError, JSON.stringify(bad)?.slice(0, 40))
  }
})

test("trợ lý chính: câu hỏi rất dài không đẩy mất biến và phương pháp", () => {
  const s = formatResearchContextForCentral({
    research_context: { researchQuestion: "q".repeat(LIMITS.researchQuestion), independentVars: ["Biến X"], methods: ["ols"], keywords: ["từ khoá Z"] },
  })
  assert.match(s, /Biến X/)
  assert.match(s, /OLS/)
  assert.match(s, /từ khoá Z/)
  assert.ok(s.length <= CENTRAL_CONTEXT_MAX_CHARS)
})
