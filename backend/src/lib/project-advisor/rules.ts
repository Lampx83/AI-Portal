/**
 * Trợ lý phát hiện điểm bất hợp lý trong thiết kế nghiên cứu của dự án — HÀM THUẦN, không truy cập DB.
 *
 * Đầu vào: bối cảnh nghiên cứu (cột projects.research_context) + vòng đời (projects.lifecycle, để biết giai đoạn đang làm).
 * Đầu ra: danh sách Advice (song ngữ Việt/Anh) kèm từ khoá tiếng Anh để tra cứu bài báo (literatureQuery).
 *
 * Nguyên tắc:
 *  - CHỈ báo khi đủ dữ kiện để chắc chắn (hoặc nêu rõ điều kiện «nếu…»). Thiếu dữ liệu → im lặng, hoặc chỉ nhắc điền thêm.
 *  - Không trích dẫn tác giả/năm. Các ngưỡng cỡ mẫu là QUY TẮC NGÓN TAY CÁI và được ghi rõ như vậy trong lời khuyên.
 *  - Mức độ: error = không thể/không đúng về nguyên tắc; warn = rủi ro sai lệch kết quả nếu không xử lý;
 *    info = gợi ý thực hành tốt/nhắc điền thêm.
 *  - Mỗi quy tắc có id ổn định (dùng cho «Bỏ qua» ở bảng project_advice_dismissals).
 */
import { isStageId, type StageId } from "../personalization/types"
import { normalizeLifecycle } from "../project-lifecycle"
import { METHOD_CATALOG, normalizeResearchContext, type ProjectResearchContext } from "../project-context"

export type AdviceSeverity = "info" | "warn" | "error"

export interface Advice {
  id: string
  severity: AdviceSeverity
  titleVi: string
  titleEn: string
  detailVi: string
  detailEn: string
  /** Truy vấn tiếng Anh đưa thẳng vào tra cứu bài báo. */
  literatureQuery?: string
  /** Alias công cụ nhúng gợi ý mở (khớp LIFECYCLE_STAGES[].tools). */
  toolAlias?: string
}

export interface AdvisorInput {
  /** Giá trị cột projects.research_context (hoặc đối tượng đã chuẩn hoá). */
  researchContext: unknown
  /** Giá trị cột projects.lifecycle (tuỳ chọn). */
  lifecycle?: unknown
}

interface Ctx {
  c: ProjectResearchContext
  m: ReadonlySet<string>
  /** Giai đoạn đang thực hiện (status = doing) đầu tiên; null nếu không có. */
  stage: StageId | null
}

type Rule = { id: string; run: (x: Ctx) => Omit<Advice, "id"> | null }

const TS_METHODS = ["arima", "var", "vecm", "ecm", "garch"] as const
const REGRESSION_LIKE = ["ols", "logit", "probit", "ologit", "mlogit", "poisson", "negbin", "tobit", "quantile", "pooled", "fe", "re", "gmm", "pls_sem", "cb_sem", "bootstrap"] as const
const QUALITATIVE_CODES: ReadonlySet<string> = new Set(METHOD_CATALOG.filter((m) => m.group === "qualitative").map((m) => m.code))

const has = (m: ReadonlySet<string>, ...codes: readonly string[]) => codes.some((c) => m.has(c))

function wordCount(s: string): number {
  return s.trim().split(/\s+/).filter(Boolean).length
}

// ---------------------------------------------------------------------------
// Quy tắc
// ---------------------------------------------------------------------------

export const RULES: readonly Rule[] = [
  // --- Phương pháp ↔ loại dữ liệu ---
  {
    id: "ts_ols_nonstationary",
    run: ({ c, m }) => {
      if (c.dataType !== "time_series" || !has(m, "ols", "ttest") || has(m, ...TS_METHODS)) return null
      return {
        severity: "warn",
        titleVi: "Chuỗi thời gian với OLS/kiểm định t thông thường: cần kiểm tra tính dừng và tự tương quan",
        titleEn: "Time series with plain OLS / t-test: check stationarity and autocorrelation",
        detailVi:
          "Với chuỗi thời gian, các quan sát thường tương quan theo thời gian và nhiều biến kinh tế có nghiệm đơn vị (không dừng). OLS trên các biến không dừng có thể cho «hồi quy giả» (R² cao, thống kê t lớn nhưng không có quan hệ thật); kiểm định t thông thường giả định các quan sát độc lập. " +
          "Nên: (1) kiểm định tính dừng (ADF, KPSS); (2) kiểm tra tự tương quan của phần dư (Durbin–Watson, Breusch–Godfrey); (3) nếu biến không dừng: lấy sai phân, hoặc kiểm định đồng liên kết rồi dùng ECM/VECM; nếu dừng: cân nhắc ARIMA/VAR hoặc dùng sai số chuẩn vững với tự tương quan (Newey–West).",
        detailEn:
          "Time-series observations are usually serially correlated and many economic variables have unit roots. OLS on non-stationary variables can produce spurious regression (high R², large t-statistics, no real relationship); an ordinary t-test assumes independent observations. " +
          "Consider: (1) stationarity tests (ADF, KPSS); (2) residual autocorrelation tests (Durbin–Watson, Breusch–Godfrey); (3) if non-stationary: differencing, or cointegration tests followed by ECM/VECM; if stationary: ARIMA/VAR or Newey–West (HAC) standard errors.",
        literatureQuery: "unit root test spurious regression time series autocorrelation",
        toolAlias: "quantis",
      }
    },
  },
  {
    id: "panel_pooled_ols",
    run: ({ c, m }) => {
      if (c.dataType !== "panel" || !has(m, "ols", "pooled") || has(m, "fe", "re", "gmm", "did")) return null
      return {
        severity: m.has("ols") ? "warn" : "info",
        titleVi: "Dữ liệu bảng với OLS gộp: nên xét mô hình hiệu ứng cố định/ngẫu nhiên",
        titleEn: "Panel data with pooled OLS: consider fixed/random effects",
        detailVi:
          "OLS gộp coi mọi quan sát là độc lập và bỏ qua các đặc điểm không quan sát được, không đổi theo thời gian của từng đơn vị. Nếu các đặc điểm này tương quan với biến giải thích thì ước lượng bị chệch. " +
          "Nên ước lượng cả hiệu ứng cố định (FE) và ngẫu nhiên (RE); chọn bằng kiểm định F (gộp so với FE), Breusch–Pagan LM (gộp so với RE) và Hausman (FE so với RE); dùng sai số chuẩn vững hoặc gom cụm theo đơn vị.",
        detailEn:
          "Pooled OLS treats all observations as independent and ignores unobserved, time-invariant unit characteristics. If those are correlated with the regressors, estimates are biased. " +
          "Estimate both fixed effects (FE) and random effects (RE) and choose with the F-test (pooled vs FE), Breusch–Pagan LM (pooled vs RE) and Hausman test (FE vs RE); use robust or cluster-by-unit standard errors.",
        literatureQuery: "panel data fixed effects random effects Hausman test pooled OLS",
        toolAlias: "quantis",
      }
    },
  },
  {
    id: "xs_with_ts_method",
    run: ({ c, m }) => {
      if (c.dataType !== "cross_section" || !has(m, ...TS_METHODS)) return null
      return {
        severity: "error",
        titleVi: "Phương pháp chuỗi thời gian không áp dụng được cho dữ liệu cắt ngang",
        titleEn: "Time-series methods cannot be applied to cross-sectional data",
        detailVi:
          "ARIMA, VAR, VECM, ECM và GARCH khai thác cấu trúc theo thời gian (độ trễ, phụ thuộc chuỗi, biến động theo thời kỳ). Dữ liệu cắt ngang chỉ có một thời điểm nên không ước lượng được các mô hình này. " +
          "Hãy chọn phương pháp cắt ngang (OLS, logit, SEM…), hoặc thu thập nhiều thời kỳ (chuỗi thời gian hoặc dữ liệu bảng) và đổi loại dữ liệu cho đúng.",
        detailEn:
          "ARIMA, VAR, VECM, ECM and GARCH exploit time structure (lags, serial dependence, time-varying volatility). Cross-sectional data has a single time point, so these models cannot be estimated. " +
          "Choose a cross-sectional method (OLS, logit, SEM…), or collect several periods (time series or panel) and update the data type.",
        literatureQuery: "choosing econometric method cross-sectional versus time series versus panel data",
        toolAlias: "quantis",
      }
    },
  },
  {
    id: "did_needs_pre_post",
    run: ({ c, m }) => {
      if (c.dataType !== "cross_section" || !m.has("did")) return null
      return {
        severity: "info",
        titleVi: "DiD cần quan sát trước và sau can thiệp",
        titleEn: "DiD needs observations before and after the intervention",
        detailVi:
          "Sai khác trong sai khác (DiD) so sánh thay đổi theo thời gian giữa nhóm chịu tác động và nhóm đối chứng, nên cần dữ liệu trước và sau can thiệp (dữ liệu bảng hoặc nhiều lần cắt ngang lặp lại). Nếu dữ liệu của bạn chỉ có một thời điểm thì không thực hiện được DiD; nếu là nhiều lần cắt ngang lặp lại, hãy cập nhật loại dữ liệu cho đúng.",
        detailEn:
          "Difference-in-differences compares changes over time between treated and control groups, so it needs data before and after the intervention (panel or repeated cross-sections). With a single time point DiD is not possible; if you have repeated cross-sections, update the data type accordingly.",
        literatureQuery: "difference-in-differences design requirements pre-post treatment control group",
      }
    },
  },

  // --- Dạng biến phụ thuộc ↔ phương pháp ---
  {
    id: "binary_dv_ols",
    run: ({ c, m }) => {
      if (c.dependentType !== "binary" || !m.has("ols") || has(m, "logit", "probit")) return null
      return {
        severity: "warn",
        titleVi: "Biến phụ thuộc nhị phân với OLS: nên dùng logit/probit",
        titleEn: "Binary dependent variable with OLS: consider logit/probit",
        detailVi:
          "OLS trên biến 0/1 (mô hình xác suất tuyến tính) có thể cho xác suất dự báo ngoài khoảng [0, 1] và thường có phương sai sai số thay đổi. Logit/Probit phù hợp hơn khi cần dự báo xác suất hoặc tác động biên; nếu vẫn dùng mô hình xác suất tuyến tính thì cần sai số chuẩn vững và nên nêu lý do.",
        detailEn:
          "OLS on a 0/1 outcome (linear probability model) can predict probabilities outside [0, 1] and typically has heteroskedastic errors. Logit/probit are more suitable for predicted probabilities and marginal effects; if you keep the linear probability model use robust standard errors and justify the choice.",
        literatureQuery: "linear probability model versus logit probit binary dependent variable",
        toolAlias: "quantis",
      }
    },
  },
  {
    id: "categorical_dv_ols",
    run: ({ c, m }) => {
      if (c.dependentType !== "categorical" || !m.has("ols") || m.has("mlogit")) return null
      return {
        severity: "warn",
        titleVi: "Biến phụ thuộc phân loại nhiều nhóm không dùng OLS được",
        titleEn: "A multi-category dependent variable should not be modelled with OLS",
        detailVi:
          "Biến phụ thuộc gồm từ ba nhóm trở lên không có thứ bậc (ví dụ lựa chọn ngành, kênh mua) không có thang đo khoảng cách, nên OLS không có ý nghĩa. Hãy dùng logit đa thức (multinomial logit), và kiểm tra giả định độc lập của các phương án không liên quan (IIA) hoặc chuyển sang mô hình khác nếu bị vi phạm.",
        detailEn:
          "A dependent variable with three or more unordered groups (e.g. choice of major, purchase channel) has no interval scale, so OLS is not meaningful. Use multinomial logit and check the independence-of-irrelevant-alternatives (IIA) assumption, or use an alternative model if it fails.",
        literatureQuery: "multinomial logit categorical dependent variable independence of irrelevant alternatives",
        toolAlias: "quantis",
      }
    },
  },
  {
    id: "ordinal_dv_ols",
    run: ({ c, m }) => {
      if (c.dependentType !== "ordinal" || !m.has("ols") || m.has("ologit")) return null
      return {
        severity: "info",
        titleVi: "Biến phụ thuộc thứ bậc: cân nhắc logit/probit thứ bậc",
        titleEn: "Ordinal dependent variable: consider ordered logit/probit",
        detailVi:
          "Một mục Likert hay thứ hạng chỉ cho biết thứ tự, khoảng cách giữa các mức chưa chắc đều nhau. Nếu biến phụ thuộc là một mục đơn lẻ, hãy cân nhắc logit/probit thứ bậc (kiểm tra giả định đường song song); điểm trung bình của nhiều mục thường được coi là liên tục và dùng OLS được.",
        detailEn:
          "A single Likert item or ranking only conveys order; spacing between levels may not be equal. If the outcome is one item, consider ordered logit/probit (check the parallel-lines assumption); a mean score over several items is usually treated as continuous and can be modelled with OLS.",
        literatureQuery: "ordered logit ordinal dependent variable Likert item OLS",
        toolAlias: "quantis",
      }
    },
  },
  {
    id: "count_dv_ols",
    run: ({ c, m }) => {
      if (c.dependentType !== "count" || !m.has("ols") || has(m, "poisson", "negbin")) return null
      return {
        severity: "warn",
        titleVi: "Biến phụ thuộc dạng đếm: nên dùng Poisson hoặc nhị thức âm",
        titleEn: "Count dependent variable: consider Poisson or negative binomial",
        detailVi:
          "Biến đếm (0, 1, 2…) không âm, thường lệch phải và có phương sai tăng theo giá trị trung bình, nên OLS dễ vi phạm giả định. Hãy dùng hồi quy Poisson; nếu phương sai lớn hơn trung bình (kiểm định quá phân tán) thì dùng nhị thức âm; nếu có quá nhiều giá trị 0 thì cân nhắc mô hình có dư số 0 (zero-inflated).",
        detailEn:
          "Counts (0, 1, 2…) are non-negative, right-skewed, and their variance grows with the mean, so OLS assumptions are easily violated. Use Poisson regression; if variance exceeds the mean (overdispersion test) use negative binomial; with excess zeros consider zero-inflated models.",
        literatureQuery: "count data regression Poisson negative binomial overdispersion",
        toolAlias: "quantis",
      }
    },
  },
  {
    id: "binary_model_nonbinary_dv",
    run: ({ c, m }) => {
      if ((c.dependentType !== "continuous" && c.dependentType !== "count") || !has(m, "logit", "probit")) return null
      return {
        severity: "warn",
        titleVi: "Logit/Probit đòi hỏi biến phụ thuộc nhị phân",
        titleEn: "Logit/probit require a binary dependent variable",
        detailVi:
          "Bạn khai biến phụ thuộc là liên tục/đếm nhưng chọn logit hoặc probit. Hai mô hình này dành cho biến nhị phân (0/1). Nếu bạn định mã hoá lại biến thành hai nhóm (ví dụ trên/dưới một ngưỡng) thì hãy đổi dạng biến phụ thuộc và nêu cơ sở chọn ngưỡng, vì mã hoá lại làm mất thông tin; nếu không, hãy chọn mô hình hợp với dạng biến (OLS cho biến liên tục, Poisson/nhị thức âm cho biến đếm).",
        detailEn:
          "The dependent variable is declared continuous/count but logit or probit is selected; these models are for binary (0/1) outcomes. If you plan to dichotomise the variable (e.g. above/below a cut-off), change the declared type and justify the cut-off since dichotomising discards information; otherwise choose a model that matches the variable (OLS for continuous, Poisson/negative binomial for counts).",
        literatureQuery: "choosing regression model by type of dependent variable binary continuous count",
        toolAlias: "quantis",
      }
    },
  },

  // --- Cỡ mẫu ---
  {
    id: "ols_df_insufficient",
    run: ({ c, m }) => {
      const k = c.independentVars?.length ?? 0
      if (!c.sampleSize || k === 0 || !has(m, "ols", "logit", "probit", "poisson", "negbin")) return null
      if (c.sampleSize > k + 1) return null
      return {
        severity: "error",
        titleVi: "Cỡ mẫu không đủ để ước lượng số biến độc lập đã khai",
        titleEn: "Sample size is too small to estimate the declared number of independent variables",
        detailVi: `Cỡ mẫu dự kiến (${c.sampleSize}) không lớn hơn số biến độc lập cộng hằng số (${k + 1}), nên mô hình hồi quy không còn bậc tự do. Hãy tăng cỡ mẫu hoặc giảm số biến độc lập (biến phân loại nhiều nhóm còn chiếm nhiều tham số hơn).`,
        detailEn: `The planned sample size (${c.sampleSize}) is not larger than the number of independent variables plus the constant (${k + 1}), so the regression has no degrees of freedom. Increase the sample or reduce the number of independent variables (multi-category variables use even more parameters).`,
        literatureQuery: "sample size multiple regression number of predictors rule of thumb",
        toolAlias: "quantis",
      }
    },
  },
  {
    id: "sample_per_variable",
    run: ({ c, m }) => {
      const k = c.independentVars?.length ?? 0
      if (!c.sampleSize || k === 0 || !has(m, "ols", "logit", "probit", "poisson", "negbin")) return null
      if (c.sampleSize <= k + 1 || c.sampleSize >= 10 * k) return null
      return {
        severity: "info",
        titleVi: "Cỡ mẫu khá nhỏ so với số biến độc lập",
        titleEn: "Sample is small relative to the number of independent variables",
        detailVi: `Quy tắc ngón tay cái (không phải ngưỡng chính xác) thường đề nghị khoảng 10–20 quan sát cho mỗi biến độc lập; với logit/probit, tính theo số trường hợp của nhóm ít hơn. Dự kiến ${c.sampleSize} quan sát cho ${k} biến độc lập. Cân nhắc tăng mẫu, rút gọn biến, hoặc tính cỡ mẫu theo hiệu ứng mong đợi (phân tích công suất).`,
        detailEn: `A rule of thumb (not an exact threshold) suggests roughly 10–20 observations per independent variable; for logit/probit count cases in the smaller outcome group. You plan ${c.sampleSize} observations for ${k} independent variables. Consider a larger sample, fewer variables, or a power analysis based on the expected effect size.`,
        literatureQuery: "sample size multiple regression number of predictors rule of thumb power analysis",
        toolAlias: "quantis",
      }
    },
  },
  {
    id: "cb_sem_small_sample",
    run: ({ c, m }) => {
      if (!m.has("cb_sem") || !c.sampleSize || c.sampleSize >= 200) return null
      const tiny = c.sampleSize < 100
      return {
        severity: tiny ? "warn" : "info",
        titleVi: tiny ? "CB-SEM với cỡ mẫu rất nhỏ" : "CB-SEM: cỡ mẫu dưới mức thường khuyến nghị",
        titleEn: tiny ? "CB-SEM with a very small sample" : "CB-SEM: sample below the commonly recommended level",
        detailVi: `Theo quy tắc ngón tay cái, CB-SEM (ước lượng hợp lý cực đại) thường cần khoảng 200 quan sát trở lên, và nhiều hơn khi mô hình phức tạp hoặc mức tải nhân tố thấp; dưới 100 quan sát thường bị coi là nhỏ. Dự kiến ${c.sampleSize}. Ngưỡng thật phụ thuộc số tham số và chất lượng thang đo; hãy cân nhắc tăng mẫu, giản lược mô hình, hoặc dùng PLS-SEM nếu mục tiêu là dự báo/khám phá.`,
        detailEn: `As a rule of thumb, CB-SEM (maximum likelihood) usually needs about 200 observations or more, and more for complex models or low factor loadings; below 100 is generally regarded as small. Planned: ${c.sampleSize}. The true requirement depends on the number of parameters and measurement quality; consider a larger sample, a simpler model, or PLS-SEM if the aim is prediction/exploration.`,
        literatureQuery: "sample size requirements covariance-based structural equation modeling",
        toolAlias: "quantis",
      }
    },
  },
  {
    id: "pls_sem_small_sample",
    run: ({ c, m }) => {
      if (!m.has("pls_sem") || !c.sampleSize || c.sampleSize >= 100) return null
      const tiny = c.sampleSize < 50
      return {
        severity: tiny ? "warn" : "info",
        titleVi: tiny ? "PLS-SEM với cỡ mẫu rất nhỏ" : "PLS-SEM: cỡ mẫu dưới 100",
        titleEn: tiny ? "PLS-SEM with a very small sample" : "PLS-SEM: sample below 100",
        detailVi: `PLS-SEM chịu được mẫu nhỏ hơn CB-SEM nhưng không phải không có giới hạn. Quy tắc ngón tay cái thường dùng là cỡ mẫu tối thiểu bằng 10 lần số đường dẫn tối đa hướng vào một cấu trúc (quy tắc này có tranh luận), hoặc tính theo phân tích công suất cho hiệu ứng nhỏ nhất bạn muốn phát hiện. Dự kiến ${c.sampleSize}; kết quả bootstrap với mẫu quá nhỏ kém ổn định.`,
        detailEn: `PLS-SEM tolerates smaller samples than CB-SEM but it is not unlimited. A common rule of thumb (debated) is at least 10 times the largest number of paths pointing at one construct, or a power analysis for the smallest effect you want to detect. Planned: ${c.sampleSize}; bootstrap results from very small samples are unstable.`,
        literatureQuery: "minimum sample size PLS-SEM power analysis 10 times rule",
        toolAlias: "quantis",
      }
    },
  },
  {
    id: "ts_few_observations",
    run: ({ c, m }) => {
      if (c.dataType !== "time_series" || !c.sampleSize || !has(m, ...TS_METHODS)) return null
      if (c.sampleSize < 30) {
        return {
          severity: "warn",
          titleVi: "Quá ít quan sát cho mô hình chuỗi thời gian",
          titleEn: "Too few observations for a time-series model",
          detailVi: `Với ${c.sampleSize} quan sát, các mô hình ARIMA/VAR/VECM/ECM/GARCH thường không đủ bậc tự do và các kiểm định (nghiệm đơn vị, đồng liên kết) có công suất rất thấp. Hãy tăng tần suất quan sát (ví dụ từ năm sang quý/tháng) hoặc kéo dài kỳ nghiên cứu, hoặc dùng phương pháp đơn giản hơn.`,
          detailEn: `With ${c.sampleSize} observations, ARIMA/VAR/VECM/ECM/GARCH models usually run out of degrees of freedom and unit-root/cointegration tests have very low power. Increase the sampling frequency (e.g. quarterly/monthly instead of annual), extend the period, or use a simpler method.`,
          literatureQuery: "minimum number of observations time series models ARIMA VAR cointegration power",
          toolAlias: "quantis",
        }
      }
      // Ngưỡng ~50 quan sát cho ARIMA theo hướng dẫn Box–Jenkins thường được nhắc; chưa đối chiếu lại nguồn gốc con số.
      if (m.has("arima") && c.sampleSize < 50) {
        return {
          severity: "info",
          titleVi: "ARIMA: số quan sát dưới mức thường khuyến nghị",
          titleEn: "ARIMA: fewer observations than usually recommended",
          detailVi: `Hướng dẫn Box–Jenkins thường nêu cần ít nhất khoảng 50 quan sát cho ARIMA. Dự kiến ${c.sampleSize}; nếu mô hình có thành phần mùa vụ thì cần nhiều hơn nữa.`,
          detailEn: `Box–Jenkins guidance usually states at least about 50 observations for ARIMA. Planned: ${c.sampleSize}; with seasonal components you need more.`,
          literatureQuery: "ARIMA minimum number of observations Box-Jenkins",
          toolAlias: "quantis",
        }
      }
      return null
    },
  },

  // --- SEM, trung gian, điều tiết, thang đo ---
  {
    id: "mediation_bootstrap",
    run: ({ m }) => {
      if (!m.has("mediation") || has(m, "bootstrap", "pls_sem")) return null
      return {
        severity: "info",
        titleVi: "Phân tích trung gian: nêu cách kiểm định hiệu ứng gián tiếp (bootstrap)",
        titleEn: "Mediation: state how the indirect effect is tested (bootstrap)",
        detailVi:
          "Hiệu ứng gián tiếp (tích của các hệ số a×b) thường không có phân phối chuẩn, nên khuyến nghị kiểm định bằng bootstrap (khoảng tin cậy bootstrap, ví dụ macro PROCESS hoặc bootstrap trong phần mềm SEM) thay vì chỉ dùng kiểm định Sobel hoặc các bước Baron–Kenny. Hãy bổ sung phương pháp này vào kế hoạch phân tích.",
        detailEn:
          "The indirect effect (product a×b) is generally not normally distributed, so bootstrap confidence intervals (e.g. PROCESS macro or bootstrapping in SEM software) are recommended instead of relying only on the Sobel test or Baron–Kenny steps. Add this to the analysis plan.",
        literatureQuery: "mediation analysis bootstrap indirect effect PROCESS macro",
        toolAlias: "quantis",
      }
    },
  },
  {
    id: "moderation_needs_model",
    run: ({ m }) => {
      if (!m.has("moderation") || has(m, ...REGRESSION_LIKE)) return null
      return {
        severity: "info",
        titleVi: "Phân tích điều tiết: cần nêu mô hình chứa số hạng tương tác",
        titleEn: "Moderation: state the model that contains the interaction term",
        detailVi:
          "Chọn «điều tiết» là chưa đủ: cần nêu mô hình sẽ ước lượng số hạng tương tác (OLS/logit có tích X×W, PLS-SEM, hoặc PROCESS), có chuẩn hoá hoặc tâm hoá biến, kiểm định ý nghĩa của hạng tương tác và vẽ đường dốc đơn giản (simple slopes) ở các mức của biến điều tiết.",
        detailEn:
          "Selecting «moderation» alone is not enough: state the model that will estimate the interaction term (OLS/logit with an X×W product, PLS-SEM, or PROCESS), how variables are centred/standardised, test the interaction term and plot simple slopes at levels of the moderator.",
        literatureQuery: "moderation analysis interaction term simple slopes mean centering",
        toolAlias: "quantis",
      }
    },
  },
  {
    id: "efa_cfa_same_sample",
    run: ({ c, m }) => {
      if (!m.has("efa") || !has(m, "cfa", "cb_sem")) return null
      const n = c.sampleSize
      const splitVi = n ? ` Mẫu dự kiến ${n}: tách đôi chỉ còn khoảng ${Math.floor(n / 2)} cho mỗi nửa, hãy cân nhắc xem có đủ không.` : ""
      const splitEn = n ? ` Planned sample ${n}: a split leaves about ${Math.floor(n / 2)} per half, so check it is enough.` : ""
      return {
        severity: "info",
        titleVi: "EFA rồi CFA: tránh dùng cùng một mẫu",
        titleEn: "EFA then CFA: avoid using the same sample",
        detailVi:
          "Nếu cấu trúc nhân tố được khám phá bằng EFA rồi kiểm chứng bằng CFA trên cùng một mẫu thì CFA không còn là kiểm chứng độc lập (dễ cho độ phù hợp tốt giả tạo). Nên tách mẫu ngẫu nhiên (EFA một nửa, CFA nửa còn lại) hoặc thu mẫu mới cho CFA; nếu không thể, hãy nêu rõ đây là hạn chế." + splitVi,
        detailEn:
          "If the factor structure is found by EFA and then tested by CFA on the same sample, the CFA is no longer an independent test (fit tends to look better than it is). Split the sample at random (EFA on one half, CFA on the other) or collect a new sample for CFA; if impossible, state it as a limitation." + splitEn,
        literatureQuery: "exploratory factor analysis confirmatory factor analysis split sample cross-validation",
        toolAlias: "quantis",
      }
    },
  },

  // --- Câu hỏi nghiên cứu ---
  {
    id: "rq_too_short",
    run: ({ c }) => {
      const q = c.researchQuestion
      if (!q || wordCount(q) >= 4 || q.length >= 25) return null
      return {
        severity: "info",
        titleVi: "Câu hỏi nghiên cứu quá ngắn",
        titleEn: "The research question is very short",
        detailVi:
          "Một câu hỏi nghiên cứu tốt nêu rõ đối tượng/khái niệm, mối quan hệ cần tìm hiểu, bối cảnh hoặc phạm vi (ví dụ: «Chất lượng dịch vụ ảnh hưởng thế nào đến lòng trung thành của khách hàng ngân hàng tại Hà Nội?»). Hãy bổ sung để việc chọn biến, phương pháp và tra cứu tài liệu chính xác hơn.",
        detailEn:
          "A good research question names the concepts, the relationship of interest and the context or scope (e.g. «How does service quality affect customer loyalty at banks in Hanoi?»). Expand it so variable selection, method choice and literature search become more precise.",
        literatureQuery: "how to formulate a good research question",
      }
    },
  },
  {
    id: "rq_no_question_mark",
    run: ({ c }) => {
      const q = c.researchQuestion
      if (!q || (wordCount(q) < 4 && q.length < 25) || /[?？]/.test(q)) return null
      return {
        severity: "info",
        titleVi: "Câu hỏi nghiên cứu chưa ở dạng câu hỏi",
        titleEn: "The research question is not phrased as a question",
        detailVi:
          "Nội dung này chưa có dấu hỏi nên có thể là mục tiêu hoặc tên đề tài. Hãy diễn đạt thành câu hỏi cụ thể (ví dụ «X ảnh hưởng thế nào đến Y ở nhóm Z?»); mục tiêu và giả thuyết để ở phần khác của đề cương. Nếu đây đã là câu hỏi, có thể bỏ qua gợi ý này.",
        detailEn:
          "This text has no question mark, so it may be an aim or a title. Phrase it as a concrete question (e.g. «How does X affect Y among group Z?») and keep aims and hypotheses elsewhere in the proposal. If it already is a question, you can dismiss this hint.",
        literatureQuery: "how to formulate a good research question",
      }
    },
  },

  // --- Thiếu trường then chốt theo giai đoạn ---
  {
    id: "stage_review_no_keywords",
    run: ({ c, stage }) => {
      if (stage !== "review" || c.keywords?.length || c.researchQuestion) return null
      return {
        severity: "info",
        titleVi: "Giai đoạn Tổng quan: thêm từ khoá hoặc câu hỏi nghiên cứu",
        titleEn: "Review stage: add keywords or a research question",
        detailVi: "Hệ thống dùng từ khoá và câu hỏi nghiên cứu của dự án để gợi ý bài báo phù hợp. Hãy điền ít nhất một trong hai ở phần «Bối cảnh nghiên cứu».",
        detailEn: "The system uses the project's keywords and research question to suggest relevant papers. Fill in at least one of them under «Research context».",
        literatureQuery: "literature review search strategy keywords",
      }
    },
  },
  {
    id: "stage_design_no_rq",
    run: ({ c, stage }) => {
      if (stage !== "design" || c.researchQuestion) return null
      return {
        severity: "warn",
        titleVi: "Đang thiết kế mà chưa có câu hỏi nghiên cứu",
        titleEn: "In the design stage without a research question",
        detailVi: "Thiết kế khảo sát hoặc thu thập dữ liệu cần xuất phát từ câu hỏi nghiên cứu để biết cần đo biến nào, trên đối tượng nào. Hãy điền câu hỏi nghiên cứu trước khi chốt bảng hỏi hay kế hoạch lấy mẫu.",
        detailEn: "Survey or data-collection design should follow from the research question so you know which variables to measure and in whom. Fill in the research question before finalising the questionnaire or sampling plan.",
        literatureQuery: "how to formulate a good research question",
      }
    },
  },
  {
    id: "stage_design_no_plan",
    run: ({ c, m, stage }) => {
      if (stage !== "design" || !c.researchQuestion) return null
      if (c.dataType || m.size > 0) return null
      return {
        severity: "info",
        titleVi: "Giai đoạn Thiết kế: nên xác định loại dữ liệu và phương pháp dự kiến",
        titleEn: "Design stage: decide the data type and planned methods",
        detailVi: "Loại dữ liệu (cắt ngang, chuỗi thời gian, bảng…) và phương pháp phân tích dự kiến quyết định cách thiết kế mẫu và bảng hỏi. Hãy điền ở «Bối cảnh nghiên cứu» để hệ thống kiểm tra tính nhất quán giúp bạn.",
        detailEn: "The data type (cross-section, time series, panel…) and planned analysis methods drive sampling and questionnaire design. Fill them in under «Research context» so the system can check consistency for you.",
        toolAlias: "surveylab",
      }
    },
  },
  {
    id: "stage_analyze_no_methods",
    run: ({ m, stage }) => {
      if (stage !== "analyze" || m.size > 0) return null
      return {
        severity: "warn",
        titleVi: "Đang ở giai đoạn Phân tích nhưng chưa chọn phương pháp",
        titleEn: "In the analysis stage with no method selected",
        detailVi: "Hãy chọn phương pháp phân tích dự kiến trong «Bối cảnh nghiên cứu» để hệ thống kiểm tra sự phù hợp với loại dữ liệu và dạng biến, và gợi ý bài báo hướng dẫn kỹ thuật tương ứng.",
        detailEn: "Select the planned analysis method under «Research context» so the system can check fit with the data type and variable types, and suggest relevant methodological papers.",
        literatureQuery: "choosing statistical method for research data analysis",
        toolAlias: "quantis",
      }
    },
  },
  {
    id: "stage_analyze_no_variables",
    run: ({ c, m, stage }) => {
      if (stage !== "analyze" || c.independentVars?.length || c.dependentVars?.length) return null
      if (c.dataType === "text" || c.dataType === "image_audio") return null
      if (m.size > 0 && [...m].every((x) => QUALITATIVE_CODES.has(x))) return null
      return {
        severity: "info",
        titleVi: "Giai đoạn Phân tích: chưa khai báo biến",
        titleEn: "Analysis stage: no variables declared",
        detailVi: "Hãy điền biến độc lập và biến phụ thuộc trong «Bối cảnh nghiên cứu» để hệ thống kiểm tra sự phù hợp của phương pháp. Bỏ qua gợi ý này nếu nghiên cứu của bạn thuần định tính.",
        detailEn: "Fill in the independent and dependent variables under «Research context» so the system can check method suitability. Dismiss this hint if your study is purely qualitative.",
        toolAlias: "quantis",
      }
    },
  },
  {
    id: "stage_write_no_rq",
    run: ({ c, stage }) => {
      if ((stage !== "write" && stage !== "publish") || c.researchQuestion) return null
      return {
        severity: "info",
        titleVi: "Giai đoạn Viết/Công bố: bổ sung câu hỏi nghiên cứu",
        titleEn: "Write/Publish stage: add the research question",
        detailVi: "Câu hỏi nghiên cứu là trục của bản thảo và giúp hệ thống gợi ý bài mẫu cùng chủ đề cũng như tạp chí phù hợp. Hãy điền ở «Bối cảnh nghiên cứu».",
        detailEn: "The research question anchors the manuscript and lets the system suggest comparable papers and suitable journals. Fill it in under «Research context».",
        literatureQuery: "how to formulate a good research question",
      }
    },
  },
]

/** Mọi mã quy tắc hợp lệ (dùng kiểm tra yêu cầu «Bỏ qua»). */
export const ALL_RULE_IDS: readonly string[] = RULES.map((r) => r.id)

const SEVERITY_ORDER: Record<AdviceSeverity, number> = { error: 0, warn: 1, info: 2 }

/** Giai đoạn đang làm (status = doing) đầu tiên; null nếu không có lifecycle hoặc không có giai đoạn «doing». */
export function activeStageOf(lifecycle: unknown): StageId | null {
  if (!lifecycle || typeof lifecycle !== "object") return null
  const lc = normalizeLifecycle(lifecycle)
  const st = lc.stages.find((s) => s.status === "doing")
  return st && isStageId(st.id) ? st.id : null
}

/** Chạy mọi quy tắc. Không ném lỗi; một quy tắc lỗi bị bỏ qua. Sắp theo mức độ (lỗi trước) rồi theo thứ tự quy tắc. */
export function evaluateAdvice(input: AdvisorInput): Advice[] {
  const c = normalizeResearchContext(input?.researchContext)
  const ctx: Ctx = { c, m: new Set(c.methods ?? []), stage: activeStageOf(input?.lifecycle) }
  const out: { a: Advice; i: number }[] = []
  RULES.forEach((r, i) => {
    try {
      const res = r.run(ctx)
      if (res) out.push({ a: { id: r.id, ...res }, i })
    } catch {
      /* bỏ qua quy tắc lỗi */
    }
  })
  out.sort((x, y) => SEVERITY_ORDER[x.a.severity] - SEVERITY_ORDER[y.a.severity] || x.i - y.i)
  return out.map((x) => x.a)
}

/** Dùng cho orchestrator/Central: nhận hàng dự án ({research_context, lifecycle}). */
export function getAdviceForProject(project: { research_context?: unknown; researchContext?: unknown; lifecycle?: unknown } | null | undefined): Advice[] {
  if (!project) return []
  return evaluateAdvice({ researchContext: project.research_context ?? project.researchContext, lifecycle: project.lifecycle })
}
