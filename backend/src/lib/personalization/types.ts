/**
 * Kiểu dữ liệu chung cho cá nhân hoá (hồ sơ, sở thích, bối cảnh dự án, nhánh thử nghiệm).
 * Các module (profile, interests, literature, project-advisor) trao đổi qua các kiểu này; không import chéo triển khai.
 */

/** Mã giai đoạn — khớp LIFECYCLE_STAGES trong lib/project-lifecycle.ts. */
export type StageId = "explore" | "review" | "design" | "analyze" | "write" | "publish"

export const STAGE_IDS: readonly StageId[] = ["explore", "review", "design", "analyze", "write", "publish"]

export function isStageId(v: unknown): v is StageId {
  return typeof v === "string" && (STAGE_IDS as readonly string[]).includes(v)
}

/** Nhánh thử nghiệm: control = tra cứu không cá nhân hoá; personalized = có cá nhân hoá. */
export type ExperimentArm = "control" | "personalized"

export type DataType = "cross_section" | "time_series" | "panel" | "text" | "image_audio" | "experiment" | "mixed" | "other"

export const DATA_TYPES: readonly DataType[] = [
  "cross_section",
  "time_series",
  "panel",
  "text",
  "image_audio",
  "experiment",
  "mixed",
  "other",
]

/** Bối cảnh nghiên cứu của dự án (cột projects.research_context). */
export interface ResearchContext {
  researchQuestion?: string
  independentVars?: string[]
  dependentVars?: string[]
  dataType?: DataType
  /** Phương pháp dự kiến, dạng mã chuẩn hoá (vd "ols", "logit", "fe", "re", "pls_sem", "arima", "ttest", "anova", "efa", "cfa", "mediation"). */
  methods?: string[]
  plannedData?: string
  keywords?: string[]
  /** Cỡ mẫu dự kiến (nếu biết). */
  sampleSize?: number
}

export interface InterestItem {
  /** Khoá chuẩn hoá (chữ thường, bỏ dấu cách thừa) dùng để gộp. */
  key: string
  label: string
  /** 0..1 */
  weight: number
  source: "declared" | "inferred"
}

/** Ngữ cảnh cá nhân hoá hợp nhất, truyền vào các hàm xếp hạng/gợi ý (thuần, không truy cập DB). */
export interface PersonalContext {
  userId: string
  role: "student" | "lecturer" | "unknown"
  /** Đơn vị/khoa/viện (tên hiển thị). */
  unit?: string
  /** Trình độ: undergrad | master | phd | staff … */
  level?: string
  interests: InterestItem[]
  /** Giai đoạn của dự án đang xét (nếu có). */
  stage?: StageId
  projectKeywords: string[]
  /** Ngôn ngữ tài liệu ưu tiên, theo thứ tự. */
  languages: string[]
  /** Các mức tự khai: researchExperience, searchSkill, analysisSkill, aiSkill, publishedBefore… */
  experience: Record<string, string>
  arm?: ExperimentArm
}

/** Một bài báo đã chuẩn hoá từ các nguồn (dùng chung giữa tra cứu, lưu bài, sự kiện). */
export interface PaperRef {
  /** Khoá ổn định: "doi:<doi>" nếu có, ngược lại "<nguồn>:<id>". */
  key: string
  doi?: string
  title: string
  authors: string[]
  year?: number
  venue?: string
  url?: string
  oaUrl?: string
  isOpenAccess?: boolean
}
