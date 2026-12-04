/**
 * Bối cảnh nghiên cứu có cấu trúc của dự án (cột ai_portal.projects.research_context, JSONB).
 *
 * Gồm: câu hỏi nghiên cứu, biến độc lập/phụ thuộc, loại dữ liệu, dạng biến phụ thuộc, phương pháp dự kiến
 * (mã chuẩn hoá trong METHOD_CATALOG), dữ liệu dự kiến, từ khoá, cỡ mẫu dự kiến.
 *
 * - parseResearchContextInput: kiểm tra CHẶT đầu vào từ client (ném ResearchContextValidationError, thông báo tiếng Việt).
 * - normalizeResearchContext: làm sạch dữ liệu đọc từ DB (không ném lỗi; bỏ trường/mã lạ).
 * - formatResearchContextForCentral: chuỗi tiếng Việt gọn (có giới hạn độ dài) cho trợ lý Central.
 *
 * Hàm thuần (trừ ensureResearchContextColumn) — dùng chung cho routes/users.ts, routes/project-context.ts, project-advisor.
 */
import { query } from "./db"
import { DATA_TYPES, type DataType, type ResearchContext } from "./personalization/types"

export class ResearchContextValidationError extends Error {}

/** Dạng biến phụ thuộc — cần cho trợ lý phát hiện điểm bất hợp lý (OLS với biến nhị phân/đếm…). */
export type DependentType = "continuous" | "binary" | "categorical" | "ordinal" | "count"

export const DEPENDENT_TYPES: readonly DependentType[] = ["continuous", "binary", "categorical", "ordinal", "count"]

export const DEPENDENT_TYPE_LABELS: Record<DependentType, { vi: string; en: string }> = {
  continuous: { vi: "Liên tục (số đo, thang điểm trung bình…)", en: "Continuous (measure, mean scale score…)" },
  binary: { vi: "Nhị phân (có/không, 0/1)", en: "Binary (yes/no, 0/1)" },
  categorical: { vi: "Phân loại nhiều nhóm (không thứ bậc)", en: "Categorical, 3+ unordered groups" },
  ordinal: { vi: "Thứ bậc (một mục Likert, xếp hạng)", en: "Ordinal (single Likert item, ranking)" },
  count: { vi: "Đếm (số lần, số bài…: 0, 1, 2…)", en: "Count (0, 1, 2… occurrences)" },
}

export const DATA_TYPE_LABELS: Record<DataType, { vi: string; en: string }> = {
  cross_section: { vi: "Cắt ngang (một thời điểm)", en: "Cross-section (one time point)" },
  time_series: { vi: "Chuỗi thời gian", en: "Time series" },
  panel: { vi: "Dữ liệu bảng (nhiều đơn vị × nhiều thời kỳ)", en: "Panel (units × periods)" },
  text: { vi: "Văn bản", en: "Text" },
  image_audio: { vi: "Hình ảnh / âm thanh", en: "Image / audio" },
  experiment: { vi: "Thực nghiệm", en: "Experiment" },
  mixed: { vi: "Hỗn hợp", en: "Mixed" },
  other: { vi: "Khác", en: "Other" },
}

/** Dự án có cấu hình bối cảnh: mở rộng ResearchContext (kiểu dùng chung) bằng trường dependentType. */
export interface ProjectResearchContext extends ResearchContext {
  /** Dạng biến phụ thuộc (khi có một biến phụ thuộc chính). Chưa khai = không suy diễn. */
  dependentType?: DependentType
}

// ---------------------------------------------------------------------------
// Danh mục phương pháp
// ---------------------------------------------------------------------------

export type MethodGroup = "regression" | "panel" | "timeseries" | "tests" | "multivariate" | "sem" | "causal" | "qualitative" | "other"

export interface MethodInfo {
  code: string
  labelVi: string
  labelEn: string
  group: MethodGroup
}

export const METHOD_GROUP_LABELS: Record<MethodGroup, { vi: string; en: string }> = {
  regression: { vi: "Hồi quy", en: "Regression" },
  panel: { vi: "Dữ liệu bảng", en: "Panel data" },
  timeseries: { vi: "Chuỗi thời gian", en: "Time series" },
  tests: { vi: "Kiểm định và so sánh nhóm", en: "Tests and group comparison" },
  multivariate: { vi: "Đa biến, thang đo", en: "Multivariate, measurement" },
  sem: { vi: "Mô hình cấu trúc, trung gian, điều tiết", en: "SEM, mediation, moderation" },
  causal: { vi: "Suy luận nhân quả", en: "Causal inference" },
  qualitative: { vi: "Định tính, văn bản, tổng quan", en: "Qualitative, text, reviews" },
  other: { vi: "Khác", en: "Other" },
}

export const METHOD_CATALOG: readonly MethodInfo[] = [
  // Hồi quy
  { code: "ols", labelVi: "Hồi quy tuyến tính OLS", labelEn: "Linear regression (OLS)", group: "regression" },
  { code: "logit", labelVi: "Hồi quy Logit", labelEn: "Logit regression", group: "regression" },
  { code: "probit", labelVi: "Hồi quy Probit", labelEn: "Probit regression", group: "regression" },
  { code: "ologit", labelVi: "Logit/Probit thứ bậc", labelEn: "Ordered logit/probit", group: "regression" },
  { code: "mlogit", labelVi: "Logit đa thức (nhiều nhóm)", labelEn: "Multinomial logit", group: "regression" },
  { code: "poisson", labelVi: "Hồi quy Poisson", labelEn: "Poisson regression", group: "regression" },
  { code: "negbin", labelVi: "Hồi quy nhị thức âm", labelEn: "Negative binomial regression", group: "regression" },
  { code: "tobit", labelVi: "Hồi quy Tobit (dữ liệu bị chặn)", labelEn: "Tobit (censored data)", group: "regression" },
  { code: "quantile", labelVi: "Hồi quy phân vị", labelEn: "Quantile regression", group: "regression" },
  // Dữ liệu bảng
  { code: "pooled", labelVi: "Hồi quy gộp (Pooled OLS)", labelEn: "Pooled OLS", group: "panel" },
  { code: "fe", labelVi: "Hiệu ứng cố định (FE)", labelEn: "Fixed effects (FE)", group: "panel" },
  { code: "re", labelVi: "Hiệu ứng ngẫu nhiên (RE)", labelEn: "Random effects (RE)", group: "panel" },
  { code: "gmm", labelVi: "GMM (bảng động)", labelEn: "GMM (dynamic panel)", group: "panel" },
  // Chuỗi thời gian
  { code: "arima", labelVi: "ARIMA", labelEn: "ARIMA", group: "timeseries" },
  { code: "var", labelVi: "VAR", labelEn: "VAR", group: "timeseries" },
  { code: "vecm", labelVi: "VECM (đồng liên kết)", labelEn: "VECM (cointegration)", group: "timeseries" },
  { code: "ecm", labelVi: "Mô hình hiệu chỉnh sai số (ECM)", labelEn: "Error correction model (ECM)", group: "timeseries" },
  { code: "garch", labelVi: "GARCH (biến động)", labelEn: "GARCH (volatility)", group: "timeseries" },
  // Kiểm định
  { code: "ttest", labelVi: "Kiểm định t", labelEn: "t-test", group: "tests" },
  { code: "anova", labelVi: "ANOVA", labelEn: "ANOVA", group: "tests" },
  { code: "ancova", labelVi: "ANCOVA", labelEn: "ANCOVA", group: "tests" },
  { code: "manova", labelVi: "MANOVA", labelEn: "MANOVA", group: "tests" },
  { code: "chi2", labelVi: "Kiểm định Chi-bình phương", labelEn: "Chi-square test", group: "tests" },
  { code: "nonparametric", labelVi: "Kiểm định phi tham số", labelEn: "Non-parametric tests", group: "tests" },
  { code: "correlation", labelVi: "Tương quan", labelEn: "Correlation", group: "tests" },
  // Đa biến, thang đo
  { code: "efa", labelVi: "Phân tích nhân tố khám phá (EFA)", labelEn: "Exploratory factor analysis (EFA)", group: "multivariate" },
  { code: "cfa", labelVi: "Phân tích nhân tố khẳng định (CFA)", labelEn: "Confirmatory factor analysis (CFA)", group: "multivariate" },
  { code: "cluster", labelVi: "Phân cụm thứ bậc", labelEn: "Hierarchical clustering", group: "multivariate" },
  { code: "kmeans", labelVi: "Phân cụm K-means", labelEn: "K-means clustering", group: "multivariate" },
  // SEM
  { code: "cb_sem", labelVi: "SEM dựa trên hiệp phương sai (CB-SEM)", labelEn: "Covariance-based SEM (CB-SEM)", group: "sem" },
  { code: "pls_sem", labelVi: "PLS-SEM", labelEn: "PLS-SEM", group: "sem" },
  { code: "mediation", labelVi: "Biến trung gian (mediation)", labelEn: "Mediation", group: "sem" },
  { code: "moderation", labelVi: "Biến điều tiết (moderation)", labelEn: "Moderation", group: "sem" },
  { code: "bootstrap", labelVi: "Bootstrap (khoảng tin cậy hiệu ứng gián tiếp, PROCESS)", labelEn: "Bootstrap (indirect-effect CIs, PROCESS)", group: "sem" },
  // Nhân quả
  { code: "did", labelVi: "Sai khác trong sai khác (DiD)", labelEn: "Difference-in-differences (DiD)", group: "causal" },
  { code: "rdd", labelVi: "Gián đoạn hồi quy (RDD)", labelEn: "Regression discontinuity (RDD)", group: "causal" },
  { code: "iv", labelVi: "Biến công cụ (IV/2SLS)", labelEn: "Instrumental variables (IV/2SLS)", group: "causal" },
  { code: "psm", labelVi: "Ghép điểm xu hướng (PSM)", labelEn: "Propensity score matching (PSM)", group: "causal" },
  // Định tính, văn bản, tổng quan
  { code: "content_analysis", labelVi: "Phân tích nội dung", labelEn: "Content analysis", group: "qualitative" },
  { code: "thematic_analysis", labelVi: "Phân tích chủ đề", labelEn: "Thematic analysis", group: "qualitative" },
  { code: "sentiment", labelVi: "Phân tích cảm xúc", labelEn: "Sentiment analysis", group: "qualitative" },
  { code: "systematic_review", labelVi: "Tổng quan hệ thống", labelEn: "Systematic review", group: "qualitative" },
  { code: "meta_analysis", labelVi: "Phân tích tổng hợp (meta-analysis)", labelEn: "Meta-analysis", group: "qualitative" },
  { code: "bibliometric", labelVi: "Phân tích trắc lượng thư mục", labelEn: "Bibliometric analysis", group: "qualitative" },
  // Khác
  { code: "ml", labelVi: "Học máy", labelEn: "Machine learning", group: "other" },
  { code: "bayesian", labelVi: "Phương pháp Bayes", labelEn: "Bayesian methods", group: "other" },
]

const METHOD_CODES: ReadonlySet<string> = new Set(METHOD_CATALOG.map((m) => m.code))

/** Một số cách gõ quen thuộc → mã chuẩn. Khoá đã chuẩn hoá (chữ thường, ký tự lạ → "_"). */
const METHOD_ALIASES: Record<string, string> = {
  pls: "pls_sem",
  plssem: "pls_sem",
  cbsem: "cb_sem",
  fixed_effects: "fe",
  fixed_effect: "fe",
  random_effects: "re",
  random_effect: "re",
  pooled_ols: "pooled",
  hoi_quy_gop: "pooled",
  t_test: "ttest",
  chi_square: "chi2",
  chi_squared: "chi2",
  kmean: "kmeans",
  k_means: "kmeans",
  machine_learning: "ml",
  diff_in_diff: "did",
  difference_in_differences: "did",
  "2sls": "iv",
  process: "bootstrap",
  mediator: "mediation",
  moderator: "moderation",
}

export function isMethodCode(v: unknown): v is string {
  return typeof v === "string" && METHOD_CODES.has(v)
}

/** Chuẩn hoá một mã phương pháp do người dùng/ứng dụng khác gửi; trả null nếu không nhận ra. */
export function normalizeMethodCode(v: unknown): string | null {
  if (typeof v !== "string") return null
  const k = v
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
  if (!k) return null
  if (METHOD_CODES.has(k)) return k
  const alias = METHOD_ALIASES[k]
  return alias && METHOD_CODES.has(alias) ? alias : null
}

export function methodLabel(code: string, lang: "vi" | "en" = "vi"): string {
  const m = METHOD_CATALOG.find((x) => x.code === code)
  if (!m) return code
  return lang === "vi" ? m.labelVi : m.labelEn
}

// ---------------------------------------------------------------------------
// Giới hạn + làm sạch
// ---------------------------------------------------------------------------

export const LIMITS = {
  researchQuestion: 5000,
  varName: 120,
  maxIndependentVars: 25,
  maxDependentVars: 10,
  maxMethods: 12,
  plannedData: 3000,
  keyword: 60,
  maxKeywords: 15,
  sampleSizeMax: 10_000_000,
  // Đủ chỗ khi mọi trường đầy tối đa bằng tiếng Việt (tới 3 byte/ký tự).
  jsonBytes: 64 * 1024,
} as const

function cleanText(v: unknown, max: number): string {
  if (typeof v !== "string") return ""
  // eslint-disable-next-line no-control-regex
  return v.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").replace(/[ \t]+/g, " ").trim().slice(0, max)
}

/** Trường văn bản dài: quá giới hạn thì báo lỗi (không âm thầm cắt mất chữ người dùng nhập). */
function longText(v: unknown, max: number, strict: boolean, label: string): string {
  const full = cleanText(v, Number.MAX_SAFE_INTEGER)
  if (strict && full.length > max) throw new ResearchContextValidationError(`${label} tối đa ${max} ký tự (đang có ${full.length}).`)
  return full.slice(0, max)
}

function cleanList(v: unknown, maxItems: number, maxLen: number, strict: boolean, label: string): string[] {
  if (v === undefined || v === null) return []
  if (!Array.isArray(v)) {
    if (strict) throw new ResearchContextValidationError(`«${label}» phải là một danh sách.`)
    return []
  }
  if (strict && v.length > maxItems) throw new ResearchContextValidationError(`«${label}» tối đa ${maxItems} mục.`)
  const out: string[] = []
  const seen = new Set<string>()
  for (const x of v) {
    if (typeof x !== "string") continue
    const s = cleanText(x, maxLen).replace(/\s+/g, " ")
    if (!s) continue
    const k = s.toLowerCase()
    if (seen.has(k)) continue
    seen.add(k)
    out.push(s)
    if (out.length >= maxItems) break
  }
  return out
}

function cleanSampleSize(v: unknown, strict: boolean): number | undefined {
  if (v === undefined || v === null || v === "") return undefined
  const n = typeof v === "number" ? v : typeof v === "string" && /^\s*\d+(\.\d+)?\s*$/.test(v) ? Number(v) : NaN
  if (!Number.isFinite(n) || n < 1 || n > LIMITS.sampleSizeMax) {
    if (strict) throw new ResearchContextValidationError(`Cỡ mẫu phải là số nguyên từ 1 đến ${LIMITS.sampleSizeMax.toLocaleString("en-US")}.`)
    return undefined
  }
  return Math.floor(n)
}

function build(raw: Record<string, unknown>, strict: boolean): ProjectResearchContext {
  const out: ProjectResearchContext = {}
  const rq = longText(raw.researchQuestion, LIMITS.researchQuestion, strict, "Câu hỏi nghiên cứu")
  if (rq) out.researchQuestion = rq

  const iv = cleanList(raw.independentVars, LIMITS.maxIndependentVars, LIMITS.varName, strict, "Biến độc lập")
  if (iv.length) out.independentVars = iv
  const dv = cleanList(raw.dependentVars, LIMITS.maxDependentVars, LIMITS.varName, strict, "Biến phụ thuộc")
  if (dv.length) out.dependentVars = dv

  if (raw.dataType !== undefined && raw.dataType !== null && raw.dataType !== "") {
    if ((DATA_TYPES as readonly unknown[]).includes(raw.dataType)) out.dataType = raw.dataType as DataType
    else if (strict) throw new ResearchContextValidationError("Loại dữ liệu không hợp lệ.")
  }
  if (raw.dependentType !== undefined && raw.dependentType !== null && raw.dependentType !== "") {
    if ((DEPENDENT_TYPES as readonly unknown[]).includes(raw.dependentType)) out.dependentType = raw.dependentType as DependentType
    else if (strict) throw new ResearchContextValidationError("Dạng biến phụ thuộc không hợp lệ.")
  }

  if (raw.methods !== undefined && raw.methods !== null) {
    if (!Array.isArray(raw.methods)) {
      if (strict) throw new ResearchContextValidationError("«Phương pháp» phải là một danh sách mã.")
    } else {
      const codes: string[] = []
      const bad: string[] = []
      for (const m of raw.methods) {
        const c = normalizeMethodCode(m)
        if (!c) {
          if (typeof m === "string" && m.trim()) bad.push(m.trim().slice(0, 30))
          continue
        }
        if (!codes.includes(c)) codes.push(c)
      }
      if (strict && bad.length) throw new ResearchContextValidationError(`Mã phương pháp không có trong danh mục: ${bad.slice(0, 5).join(", ")}.`)
      if (strict && codes.length > LIMITS.maxMethods) throw new ResearchContextValidationError(`Tối đa ${LIMITS.maxMethods} phương pháp.`)
      if (codes.length) out.methods = codes.slice(0, LIMITS.maxMethods)
    }
  }

  const pd = longText(raw.plannedData, LIMITS.plannedData, strict, "Dữ liệu dự kiến")
  if (pd) out.plannedData = pd
  const kw = cleanList(raw.keywords, LIMITS.maxKeywords, LIMITS.keyword, strict, "Từ khoá")
  if (kw.length) out.keywords = kw
  const n = cleanSampleSize(raw.sampleSize, strict)
  if (n !== undefined) out.sampleSize = n
  return out
}

export function isEmptyResearchContext(c: ProjectResearchContext | null | undefined): boolean {
  return !c || Object.keys(c).length === 0
}

/** Đọc từ DB: không ném lỗi, bỏ trường/mã lạ. Trả {} nếu không có dữ liệu. */
export function normalizeResearchContext(raw: unknown): ProjectResearchContext {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {}
  try {
    return build(raw as Record<string, unknown>, false)
  } catch {
    return {}
  }
}

/**
 * Kiểm tra chặt đầu vào từ client. Trả null nếu bối cảnh rỗng (→ lưu NULL), ngược lại bản đã chuẩn hoá.
 * Ném ResearchContextValidationError khi sai kiểu/quá giới hạn/mã phương pháp lạ.
 */
export function parseResearchContextInput(input: unknown): ProjectResearchContext | null {
  if (input === null || input === undefined) return null
  if (typeof input !== "object" || Array.isArray(input)) throw new ResearchContextValidationError("Bối cảnh nghiên cứu không hợp lệ.")
  const out = build(input as Record<string, unknown>, true)
  if (Buffer.byteLength(JSON.stringify(out), "utf8") > LIMITS.jsonBytes) throw new ResearchContextValidationError("Bối cảnh nghiên cứu quá lớn.")
  return isEmptyResearchContext(out) ? null : out
}

const CONTEXT_KEYS: readonly (keyof ProjectResearchContext)[] = [
  "researchQuestion",
  "independentVars",
  "dependentVars",
  "dataType",
  "dependentType",
  "methods",
  "plannedData",
  "keywords",
  "sampleSize",
]

/**
 * Sửa từng trường (tự lưu): chỉ những khoá được gửi mới đổi, để hai thành viên sửa hai chỗ không đè nhau.
 * Giá trị rỗng/null = xoá trường đó. Khoá lạ bị bỏ qua.
 */
export function parseResearchContextPatch(input: unknown): { set: ProjectResearchContext; unset: string[] } {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new ResearchContextValidationError("Bối cảnh nghiên cứu không hợp lệ.")
  const raw = input as Record<string, unknown>
  const sent = CONTEXT_KEYS.filter((k) => raw[k] !== undefined)
  const set = build(Object.fromEntries(sent.map((k) => [k, raw[k]])), true)
  return { set, unset: sent.filter((k) => set[k] === undefined) }
}

// ---------------------------------------------------------------------------
// Cho trợ lý Central
// ---------------------------------------------------------------------------

export const CENTRAL_CONTEXT_MAX_CHARS = 2400
/** Phần dành cho câu hỏi nghiên cứu, để câu hỏi rất dài không đẩy mất biến, phương pháp, từ khoá. */
const CENTRAL_QUESTION_MAX_CHARS = 1500

/**
 * Mô tả bối cảnh nghiên cứu của dự án bằng tiếng Việt gọn cho trợ lý Central (≤ CENTRAL_CONTEXT_MAX_CHARS).
 * `project` có thể là hàng dự án ({ name, research_context }) hoặc đối tượng {name, researchContext}.
 * Trả "" nếu chưa có thông tin.
 */
export function formatResearchContextForCentral(project: { name?: unknown; research_context?: unknown; researchContext?: unknown } | null | undefined): string {
  if (!project) return ""
  const ctx = normalizeResearchContext(project.research_context ?? project.researchContext)
  if (isEmptyResearchContext(ctx)) return ""
  const parts: string[] = []
  const name = typeof project.name === "string" ? cleanText(project.name, 80) : ""
  parts.push(name ? `Bối cảnh nghiên cứu của dự án «${name}»:` : "Bối cảnh nghiên cứu của dự án:")
  if (ctx.researchQuestion) parts.push(`Câu hỏi: ${ellipsis(ctx.researchQuestion, CENTRAL_QUESTION_MAX_CHARS)}`)
  if (ctx.dependentVars?.length) parts.push(`Biến phụ thuộc: ${ctx.dependentVars.join(", ")}${ctx.dependentType ? ` (${DEPENDENT_TYPE_LABELS[ctx.dependentType].vi.split(" (")[0].toLowerCase()})` : ""}.`)
  if (ctx.independentVars?.length) parts.push(`Biến độc lập: ${ctx.independentVars.join(", ")}.`)
  if (ctx.dataType) parts.push(`Dữ liệu: ${DATA_TYPE_LABELS[ctx.dataType].vi.split(" (")[0].toLowerCase()}${ctx.sampleSize ? `, cỡ mẫu dự kiến ${ctx.sampleSize}` : ""}.`)
  else if (ctx.sampleSize) parts.push(`Cỡ mẫu dự kiến: ${ctx.sampleSize}.`)
  if (ctx.methods?.length) parts.push(`Phương pháp dự kiến: ${ctx.methods.map((m) => methodLabel(m, "vi")).join("; ")}.`)
  if (ctx.keywords?.length) parts.push(`Từ khoá: ${ctx.keywords.join(", ")}.`)
  if (ctx.plannedData) parts.push(`Dữ liệu dự kiến: ${ctx.plannedData}`)
  return ellipsis(parts.join(" "), CENTRAL_CONTEXT_MAX_CHARS)
}

function ellipsis(s: string, max: number): string {
  return s.length > max ? s.slice(0, max - 1).trimEnd() + "…" : s
}

// ---------------------------------------------------------------------------
// Lưới an toàn cột (migration 027 đã thêm)
// ---------------------------------------------------------------------------

let ensureP: Promise<void> | null = null
export function ensureResearchContextColumn(): Promise<void> {
  if (!ensureP) {
    ensureP = query(`ALTER TABLE ai_portal.projects ADD COLUMN IF NOT EXISTS research_context JSONB`)
      .then(() => undefined)
      .catch(async (e) => {
        try {
          const r = await query(
            `SELECT 1 FROM information_schema.columns WHERE table_schema='ai_portal' AND table_name='projects' AND column_name='research_context'`
          )
          if (r.rows.length > 0) return
        } catch {
          /* bỏ qua */
        }
        ensureP = null
        throw e
      })
  }
  return ensureP
}
