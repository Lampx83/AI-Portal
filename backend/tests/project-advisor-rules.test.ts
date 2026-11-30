import { test } from "node:test"
import assert from "node:assert/strict"
import { ALL_RULE_IDS, RULES, activeStageOf, evaluateAdvice, getAdviceForProject } from "../src/lib/project-advisor/rules"

const ids = (ctx: Record<string, unknown>, lifecycle?: unknown) => evaluateAdvice({ researchContext: ctx, lifecycle }).map((a) => a.id)
const find = (ctx: Record<string, unknown>, id: string, lifecycle?: unknown) => evaluateAdvice({ researchContext: ctx, lifecycle }).find((a) => a.id === id)

function lifecycleWith(doing: string) {
  return {
    version: 1,
    stages: ["explore", "review", "design", "analyze", "write", "publish"].map((id) => ({ id, status: id === doing ? "doing" : "todo" })),
  }
}

// ---------- im lặng khi thiếu dữ liệu ----------

test("bối cảnh rỗng / không hợp lệ → không có gợi ý", () => {
  assert.deepEqual(evaluateAdvice({ researchContext: null }), [])
  assert.deepEqual(evaluateAdvice({ researchContext: {} }), [])
  assert.deepEqual(evaluateAdvice({ researchContext: "rác" }), [])
  assert.deepEqual(evaluateAdvice({ researchContext: [1, 2] }), [])
  assert.deepEqual(getAdviceForProject(null), [])
})

test("chỉ khai phương pháp, thiếu loại dữ liệu → không báo sai loại dữ liệu", () => {
  assert.deepEqual(ids({ methods: ["ols"] }), [])
  assert.deepEqual(ids({ methods: ["arima"] }), [])
  assert.deepEqual(ids({ dataType: "time_series" }), [])
})

test("không khai dạng biến phụ thuộc → không báo OLS với biến nhị phân/đếm", () => {
  assert.deepEqual(ids({ methods: ["ols"], dependentVars: ["Quyết định mua"] }), [])
})

// ---------- chuỗi thời gian ----------

test("chuỗi thời gian + OLS → cảnh báo ADF/KPSS; có ARIMA/ECM thì im lặng", () => {
  const a = find({ dataType: "time_series", methods: ["ols"] }, "ts_ols_nonstationary")
  assert.ok(a)
  assert.equal(a!.severity, "warn")
  assert.match(a!.detailVi, /ADF/)
  assert.match(a!.detailVi, /KPSS/)
  assert.ok(a!.literatureQuery && /unit root/.test(a!.literatureQuery))
  assert.ok(find({ dataType: "time_series", methods: ["ttest"] }, "ts_ols_nonstationary"))
  assert.equal(find({ dataType: "time_series", methods: ["ols", "ecm"] }, "ts_ols_nonstationary"), undefined)
  assert.equal(find({ dataType: "time_series", methods: ["ols", "var"] }, "ts_ols_nonstationary"), undefined)
  assert.equal(find({ dataType: "panel", methods: ["ols"] }, "ts_ols_nonstationary"), undefined)
})

test("quá ít quan sát cho mô hình chuỗi thời gian; ARIMA dưới 50 chỉ là gợi ý", () => {
  assert.equal(find({ dataType: "time_series", methods: ["var"], sampleSize: 20 }, "ts_few_observations")!.severity, "warn")
  assert.equal(find({ dataType: "time_series", methods: ["arima"], sampleSize: 40 }, "ts_few_observations")!.severity, "info")
  assert.equal(find({ dataType: "time_series", methods: ["var"], sampleSize: 40 }, "ts_few_observations"), undefined)
  assert.equal(find({ dataType: "time_series", methods: ["arima"], sampleSize: 120 }, "ts_few_observations"), undefined)
  // không khai cỡ mẫu → im lặng
  assert.equal(find({ dataType: "time_series", methods: ["arima"] }, "ts_few_observations"), undefined)
})

// ---------- dữ liệu bảng ----------

test("dữ liệu bảng + OLS gộp → gợi ý FE/RE + Hausman; đã chọn FE/RE/GMM/DiD thì im lặng", () => {
  const a = find({ dataType: "panel", methods: ["ols"] }, "panel_pooled_ols")
  assert.ok(a)
  assert.equal(a!.severity, "warn")
  assert.match(a!.detailVi, /Hausman/)
  assert.equal(find({ dataType: "panel", methods: ["pooled"] }, "panel_pooled_ols")!.severity, "info")
  for (const m of ["fe", "re", "gmm", "did"]) assert.equal(find({ dataType: "panel", methods: ["ols", m] }, "panel_pooled_ols"), undefined)
  assert.equal(find({ dataType: "cross_section", methods: ["ols"] }, "panel_pooled_ols"), undefined)
})

test("FE trên dữ liệu cắt ngang (hiệu ứng cố định theo ngành/vùng) KHÔNG bị báo", () => {
  assert.deepEqual(ids({ dataType: "cross_section", methods: ["ols", "fe"] }), [])
})

// ---------- cắt ngang + phương pháp chuỗi thời gian ----------

test("cắt ngang + ARIMA/VAR/VECM/ECM/GARCH → lỗi", () => {
  for (const m of ["arima", "var", "vecm", "ecm", "garch"]) {
    const a = find({ dataType: "cross_section", methods: [m] }, "xs_with_ts_method")
    assert.ok(a, m)
    assert.equal(a!.severity, "error")
  }
  assert.equal(find({ dataType: "panel", methods: ["var"] }, "xs_with_ts_method"), undefined)
  assert.equal(find({ dataType: "cross_section", methods: ["ols"] }, "xs_with_ts_method"), undefined)
})

test("lỗi được xếp trước cảnh báo và gợi ý", () => {
  const out = evaluateAdvice({ researchContext: { dataType: "cross_section", methods: ["arima", "ols"], dependentType: "binary", researchQuestion: "Tác động của X?" } })
  assert.equal(out[0].severity, "error")
  const order = out.map((a) => a.severity)
  const sorted = [...order].sort((a, b) => ({ error: 0, warn: 1, info: 2 }[a] - { error: 0, warn: 1, info: 2 }[b]))
  assert.deepEqual(order, sorted)
})

test("DiD cần trước/sau: chỉ nhắc nhẹ với dữ liệu cắt ngang", () => {
  assert.equal(find({ dataType: "cross_section", methods: ["did"] }, "did_needs_pre_post")!.severity, "info")
  assert.equal(find({ dataType: "panel", methods: ["did"] }, "did_needs_pre_post"), undefined)
})

// ---------- dạng biến phụ thuộc ----------

test("biến phụ thuộc nhị phân + OLS → gợi ý logit/probit; đã có logit/probit thì im lặng", () => {
  const a = find({ dependentType: "binary", methods: ["ols"] }, "binary_dv_ols")
  assert.ok(a)
  assert.match(a!.titleVi, /logit/i)
  assert.equal(find({ dependentType: "binary", methods: ["ols", "logit"] }, "binary_dv_ols"), undefined)
  assert.equal(find({ dependentType: "binary", methods: ["ols", "probit"] }, "binary_dv_ols"), undefined)
  assert.equal(find({ dependentType: "binary", methods: ["logit"] }, "binary_dv_ols"), undefined)
  assert.equal(find({ dependentType: "continuous", methods: ["ols"] }, "binary_dv_ols"), undefined)
})

test("biến phụ thuộc phân loại nhiều nhóm + OLS → logit đa thức", () => {
  assert.ok(find({ dependentType: "categorical", methods: ["ols"] }, "categorical_dv_ols"))
  assert.equal(find({ dependentType: "categorical", methods: ["ols", "mlogit"] }, "categorical_dv_ols"), undefined)
})

test("biến phụ thuộc thứ bậc + OLS chỉ là gợi ý (điểm trung bình nhiều mục vẫn dùng OLS được)", () => {
  assert.equal(find({ dependentType: "ordinal", methods: ["ols"] }, "ordinal_dv_ols")!.severity, "info")
  assert.equal(find({ dependentType: "ordinal", methods: ["ols", "ologit"] }, "ordinal_dv_ols"), undefined)
  assert.equal(find({ dependentType: "continuous", methods: ["ols"] }, "ordinal_dv_ols"), undefined)
})

test("biến phụ thuộc đếm + OLS → Poisson/nhị thức âm", () => {
  const a = find({ dependentType: "count", methods: ["ols"] }, "count_dv_ols")
  assert.ok(a)
  assert.match(a!.detailVi, /quá phân tán/)
  assert.equal(find({ dependentType: "count", methods: ["ols", "poisson"] }, "count_dv_ols"), undefined)
  assert.equal(find({ dependentType: "count", methods: ["negbin"] }, "count_dv_ols"), undefined)
})

test("logit/probit với biến phụ thuộc liên tục hoặc đếm → cảnh báo; nhị phân thì không", () => {
  assert.ok(find({ dependentType: "continuous", methods: ["logit"] }, "binary_model_nonbinary_dv"))
  assert.ok(find({ dependentType: "count", methods: ["probit"] }, "binary_model_nonbinary_dv"))
  assert.equal(find({ dependentType: "binary", methods: ["logit"] }, "binary_model_nonbinary_dv"), undefined)
  assert.equal(find({ dependentType: "ordinal", methods: ["logit"] }, "binary_model_nonbinary_dv"), undefined)
  assert.equal(find({ methods: ["logit"] }, "binary_model_nonbinary_dv"), undefined)
})

// ---------- cỡ mẫu ----------

test("CB-SEM: <100 cảnh báo, 100–199 gợi ý, ≥200 im lặng, không khai cỡ mẫu im lặng", () => {
  assert.equal(find({ methods: ["cb_sem"], sampleSize: 80 }, "cb_sem_small_sample")!.severity, "warn")
  assert.equal(find({ methods: ["cb_sem"], sampleSize: 150 }, "cb_sem_small_sample")!.severity, "info")
  assert.equal(find({ methods: ["cb_sem"], sampleSize: 200 }, "cb_sem_small_sample"), undefined)
  assert.equal(find({ methods: ["cb_sem"] }, "cb_sem_small_sample"), undefined)
  assert.match(find({ methods: ["cb_sem"], sampleSize: 80 }, "cb_sem_small_sample")!.detailVi, /ngón tay cái/)
})

test("PLS-SEM: <50 cảnh báo, 50–99 gợi ý, ≥100 im lặng", () => {
  assert.equal(find({ methods: ["pls_sem"], sampleSize: 40 }, "pls_sem_small_sample")!.severity, "warn")
  assert.equal(find({ methods: ["pls_sem"], sampleSize: 70 }, "pls_sem_small_sample")!.severity, "info")
  assert.equal(find({ methods: ["pls_sem"], sampleSize: 100 }, "pls_sem_small_sample"), undefined)
  assert.equal(find({ methods: ["pls_sem"] }, "pls_sem_small_sample"), undefined)
})

test("hồi quy: n ≤ số biến + 1 → lỗi; n < 10 × số biến → gợi ý; đủ mẫu → im lặng", () => {
  const vars = ["a", "b", "c", "d", "e"]
  assert.equal(find({ methods: ["ols"], independentVars: vars, sampleSize: 6 }, "ols_df_insufficient")!.severity, "error")
  assert.equal(find({ methods: ["ols"], independentVars: vars, sampleSize: 7 }, "ols_df_insufficient"), undefined)
  assert.equal(find({ methods: ["ols"], independentVars: vars, sampleSize: 30 }, "sample_per_variable")!.severity, "info")
  assert.equal(find({ methods: ["ols"], independentVars: vars, sampleSize: 6 }, "sample_per_variable"), undefined)
  assert.equal(find({ methods: ["ols"], independentVars: vars, sampleSize: 50 }, "sample_per_variable"), undefined)
  assert.equal(find({ methods: ["ols"], independentVars: vars }, "ols_df_insufficient"), undefined)
  assert.equal(find({ methods: ["ols"], sampleSize: 3 }, "ols_df_insufficient"), undefined) // chưa khai biến
  assert.equal(find({ methods: ["cb_sem"], independentVars: vars, sampleSize: 6 }, "ols_df_insufficient"), undefined)
})

// ---------- trung gian / điều tiết / EFA-CFA ----------

test("trung gian: thiếu bootstrap → gợi ý; có bootstrap hoặc PLS-SEM → im lặng", () => {
  assert.ok(find({ methods: ["mediation", "ols"] }, "mediation_bootstrap"))
  assert.equal(find({ methods: ["mediation", "bootstrap"] }, "mediation_bootstrap"), undefined)
  assert.equal(find({ methods: ["mediation", "pls_sem"] }, "mediation_bootstrap"), undefined)
  assert.equal(find({ methods: ["ols"] }, "mediation_bootstrap"), undefined)
})

test("điều tiết: chỉ báo khi chưa nêu mô hình chứa hạng tương tác", () => {
  assert.ok(find({ methods: ["moderation"] }, "moderation_needs_model"))
  assert.equal(find({ methods: ["moderation", "ols"] }, "moderation_needs_model"), undefined)
  assert.equal(find({ methods: ["moderation", "pls_sem"] }, "moderation_needs_model"), undefined)
  assert.equal(find({ methods: ["moderation", "bootstrap"] }, "moderation_needs_model"), undefined)
})

test("EFA + CFA: nhắc tách mẫu, kèm số liệu cỡ mẫu khi biết; EFA riêng thì im lặng", () => {
  const a = find({ methods: ["efa", "cfa"], sampleSize: 300 }, "efa_cfa_same_sample")
  assert.ok(a)
  assert.match(a!.detailVi, /150/)
  assert.ok(find({ methods: ["efa", "cb_sem"] }, "efa_cfa_same_sample"))
  assert.equal(find({ methods: ["efa"] }, "efa_cfa_same_sample"), undefined)
  assert.equal(find({ methods: ["cfa"] }, "efa_cfa_same_sample"), undefined)
  assert.doesNotMatch(find({ methods: ["efa", "cfa"] }, "efa_cfa_same_sample")!.detailVi, /Mẫu dự kiến/)
})

// ---------- câu hỏi nghiên cứu ----------

test("câu hỏi nghiên cứu: quá ngắn / không có dấu hỏi / đạt", () => {
  assert.ok(find({ researchQuestion: "Tác động AI" }, "rq_too_short"))
  assert.equal(find({ researchQuestion: "Tác động AI" }, "rq_no_question_mark"), undefined) // chỉ một gợi ý
  assert.equal(find({ researchQuestion: "AI ảnh hưởng gì?" }, "rq_too_short"), undefined) // 4 từ, có dấu hỏi: chấp nhận
  assert.ok(find({ researchQuestion: "Nghiên cứu tác động của chất lượng dịch vụ đến lòng trung thành khách hàng ngân hàng" }, "rq_no_question_mark"))
  const good = { researchQuestion: "Chất lượng dịch vụ ảnh hưởng thế nào đến lòng trung thành của khách hàng ngân hàng?" }
  assert.equal(find(good, "rq_no_question_mark"), undefined)
  assert.equal(find(good, "rq_too_short"), undefined)
  assert.equal(find({ researchQuestion: "AI có giúp học tốt hơn？" }, "rq_no_question_mark"), undefined) // dấu hỏi toàn chiều rộng
  // không khai → im lặng
  assert.equal(find({}, "rq_too_short"), undefined)
})

// ---------- theo giai đoạn ----------

test("activeStageOf: lấy giai đoạn doing; không có lifecycle/doing → null", () => {
  assert.equal(activeStageOf(lifecycleWith("analyze")), "analyze")
  assert.equal(activeStageOf(null), null)
  assert.equal(activeStageOf(lifecycleWith("none")), null)
  assert.equal(activeStageOf("x"), null)
})

test("giai đoạn Phân tích: thiếu phương pháp → cảnh báo; thiếu biến → nhắc, trừ nghiên cứu định tính", () => {
  const lc = lifecycleWith("analyze")
  assert.equal(find({}, "stage_analyze_no_methods", lc)!.severity, "warn")
  assert.ok(find({ methods: ["ols"] }, "stage_analyze_no_variables", lc))
  assert.equal(find({ methods: ["ols"], dependentVars: ["Y"] }, "stage_analyze_no_variables", lc), undefined)
  assert.equal(find({ methods: ["thematic_analysis"] }, "stage_analyze_no_variables", lc), undefined)
  assert.equal(find({ dataType: "text", methods: ["ols"] }, "stage_analyze_no_variables", lc), undefined)
  assert.equal(find({ methods: ["ols"] }, "stage_analyze_no_methods", lc), undefined)
  // không ở giai đoạn Phân tích → im lặng
  assert.equal(find({}, "stage_analyze_no_methods", lifecycleWith("design")), undefined)
  assert.equal(find({}, "stage_analyze_no_methods"), undefined)
})

test("giai đoạn Thiết kế: chưa có câu hỏi nghiên cứu → cảnh báo; có câu hỏi nhưng chưa có dữ liệu/phương pháp → nhắc", () => {
  const lc = lifecycleWith("design")
  assert.equal(find({}, "stage_design_no_rq", lc)!.severity, "warn")
  assert.equal(find({ researchQuestion: "X ảnh hưởng thế nào đến Y?" }, "stage_design_no_rq", lc), undefined)
  const plan = find({ researchQuestion: "X ảnh hưởng thế nào đến Y?" }, "stage_design_no_plan", lc)
  assert.ok(plan)
  assert.equal(plan!.toolAlias, "surveylab")
  assert.equal(find({ researchQuestion: "X ảnh hưởng thế nào đến Y?", dataType: "panel" }, "stage_design_no_plan", lc), undefined)
  assert.equal(find({}, "stage_design_no_plan", lc), undefined)
})

test("giai đoạn Tổng quan / Viết / Công bố: nhắc điền từ khoá hoặc câu hỏi", () => {
  assert.ok(find({}, "stage_review_no_keywords", lifecycleWith("review")))
  assert.equal(find({ keywords: ["AI"] }, "stage_review_no_keywords", lifecycleWith("review")), undefined)
  assert.ok(find({}, "stage_write_no_rq", lifecycleWith("write")))
  assert.ok(find({}, "stage_write_no_rq", lifecycleWith("publish")))
  assert.equal(find({}, "stage_write_no_rq", lifecycleWith("analyze")), undefined)
})

// ---------- cấu trúc ----------

test("mọi quy tắc: id duy nhất; gợi ý có đủ tiêu đề/chi tiết song ngữ; literatureQuery là tiếng Anh không dấu", () => {
  assert.equal(new Set(ALL_RULE_IDS).size, ALL_RULE_IDS.length)
  assert.equal(RULES.length, ALL_RULE_IDS.length)
  // Kích hoạt mọi quy tắc bằng một bộ dữ liệu "xấu" tổng hợp, theo từng giai đoạn
  const bad = {
    dataType: "cross_section",
    dependentType: "binary",
    methods: ["ols", "arima", "did", "mediation", "moderation", "efa", "cfa", "cb_sem", "pls_sem"],
    independentVars: ["a", "b", "c", "d", "e", "f"],
    sampleSize: 30,
    researchQuestion: "Tác động của X",
  }
  const seen = new Map<string, boolean>()
  const collect = (ctx: Record<string, unknown>, lc?: unknown) => {
    for (const a of evaluateAdvice({ researchContext: ctx, lifecycle: lc })) {
      seen.set(a.id, true)
      assert.ok(a.titleVi && a.titleEn && a.detailVi && a.detailEn, a.id)
      assert.ok(["info", "warn", "error"].includes(a.severity))
      if (a.literatureQuery) assert.match(a.literatureQuery, /^[\x20-\x7e]+$/, a.id)
    }
  }
  collect(bad)
  collect({ ...bad, dataType: "time_series", dependentType: "count", sampleSize: 20 })
  collect({ ...bad, dataType: "panel", dependentType: "categorical", methods: ["ols", "pooled", "mediation"] })
  collect({ dependentType: "continuous", methods: ["logit"], sampleSize: 40 })
  collect({ dependentType: "ordinal", methods: ["ols"] })
  collect({ dataType: "time_series", methods: ["arima"], sampleSize: 40 })
  collect({ methods: ["cb_sem"], sampleSize: 150 })
  collect({ methods: ["pls_sem"], sampleSize: 70 })
  collect({ methods: ["ols"], independentVars: ["a", "b", "c", "d", "e"], sampleSize: 30 })
  collect({ dataType: "time_series", methods: ["ols"] })
  collect({ methods: ["moderation"] })
  collect({ methods: ["ols"], independentVars: ["a", "b", "c"], sampleSize: 4 })
  collect({ researchQuestion: "Tác động AI" })
  collect({ researchQuestion: "Nghiên cứu tác động của chất lượng dịch vụ đến lòng trung thành khách hàng" })
  for (const st of ["review", "design", "analyze", "write", "publish"]) collect({}, lifecycleWith(st))
  collect({ researchQuestion: "X ảnh hưởng thế nào đến Y?" }, lifecycleWith("design"))
  collect({ methods: ["ols"] }, lifecycleWith("analyze"))
  const missing = ALL_RULE_IDS.filter((id) => !seen.has(id))
  assert.deepEqual(missing, [], "quy tắc chưa được kích hoạt trong test: " + missing.join(", "))
})

test("đầu vào xấu/độc hại không làm hỏng: mã phương pháp lạ bị bỏ, kiểu sai bị bỏ", () => {
  assert.deepEqual(ids({ methods: ["; DROP TABLE", 42, null], dataType: "bogus", dependentType: "x", sampleSize: "abc" }), [])
  assert.deepEqual(evaluateAdvice({ researchContext: { independentVars: "không phải mảng", methods: "ols" } }), [])
})
