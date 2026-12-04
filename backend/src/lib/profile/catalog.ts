/**
 * Danh mục trường TỰ KHAI của hồ sơ nghiên cứu. Dễ mở rộng: thêm một phần tử vào CATALOG_FIELDS
 * (và, nếu cần, một mục vào CATALOG_SECTIONS) là đủ — giao diện dựng form từ API /catalog, kiểm tra dữ liệu và
 * tính % hoàn thiện đều đọc từ danh mục này. Đổi/bỏ một lựa chọn: giá trị cũ đã lưu sẽ bị lọc khi đọc (không báo lỗi).
 *
 * Quy ước:
 *  - id trường: snake_case, ổn định (đã lưu trong CSDL — đừng đổi tên, chỉ thêm mới).
 *  - value của lựa chọn: mã ổn định không dấu; nhãn Việt/Anh để hiển thị.
 *  - appliesTo bỏ trống = áp dụng cho mọi người; "student"/"lecturer" = chỉ nhóm đó.
 */
import type { Completeness, DeclaredProfile, DeclaredValue, ProfileRole } from "./types"
import { cleanText } from "./text"

export const CATALOG_VERSION = 1

export type FieldType = "single" | "multi" | "text" | "number"

export interface CatalogOption {
  value: string
  labelVi: string
  labelEn: string
}

export interface CatalogField {
  id: string
  section: string
  type: FieldType
  options?: CatalogOption[]
  labelVi: string
  labelEn: string
  helpVi?: string
  helpEn?: string
  required?: boolean
  appliesTo?: "student" | "lecturer"
  /** text: số ký tự tối đa (mặc định 500). */
  maxLength?: number
  /** number: khoảng hợp lệ. */
  min?: number
  max?: number
}

export interface CatalogSection {
  id: string
  labelVi: string
  labelEn: string
}

export const CATALOG_SECTIONS: CatalogSection[] = [
  { id: "experience", labelVi: "Kinh nghiệm nghiên cứu", labelEn: "Research experience" },
  { id: "skills", labelVi: "Phương pháp, kỹ năng và công cụ", labelEn: "Methods, skills and tools" },
  { id: "learning", labelVi: "Học tập", labelEn: "Studies" },
  { id: "interests", labelVi: "Quan tâm và định hướng", labelEn: "Interests and goals" },
]

const opt = (value: string, labelVi: string, labelEn: string): CatalogOption => ({ value, labelVi, labelEn })

/** Thang mức dùng chung cho các câu "tự đánh giá mức độ". */
const LEVEL_OPTIONS: CatalogOption[] = [
  opt("none", "Chưa biết / chưa dùng", "None / never used"),
  opt("basic", "Cơ bản", "Basic"),
  opt("intermediate", "Khá", "Intermediate"),
  opt("advanced", "Thành thạo", "Advanced"),
]

export const CATALOG_FIELDS: CatalogField[] = [
  // ── Kinh nghiệm nghiên cứu ──
  {
    id: "research_experience",
    section: "experience",
    type: "single",
    required: true,
    labelVi: "Bạn đã tham gia nghiên cứu khoa học chưa?",
    labelEn: "Have you taken part in research before?",
    options: [
      opt("none", "Chưa tham gia", "Not yet"),
      opt("joined_1", "Đã tham gia 1 đề tài/dự án", "Joined 1 project"),
      opt("joined_2plus", "Đã tham gia từ 2 đề tài/dự án trở lên", "Joined 2 or more projects"),
      opt("led", "Đã chủ trì đề tài/dự án", "Have led a project"),
    ],
  },
  {
    id: "research_years",
    section: "experience",
    type: "number",
    appliesTo: "lecturer",
    min: 0,
    max: 60,
    labelVi: "Số năm làm nghiên cứu",
    labelEn: "Years of research experience",
    helpVi: "Ước chừng, tính cả thời gian làm nghiên cứu sinh.",
    helpEn: "A rough estimate, including doctoral study.",
  },
  {
    id: "report_writing",
    section: "experience",
    type: "single",
    labelVi: "Kinh nghiệm viết báo cáo/văn bản khoa học",
    labelEn: "Experience writing scientific reports",
    options: [
      opt("none", "Chưa từng viết", "Never written one"),
      opt("course", "Báo cáo/tiểu luận môn học", "Course reports / essays"),
      opt("thesis", "Khoá luận/luận văn/luận án", "Thesis or dissertation"),
      opt("paper", "Bài báo/báo cáo hội thảo", "Journal or conference paper"),
    ],
  },
  {
    id: "published_before",
    section: "experience",
    type: "single",
    required: true,
    labelVi: "Bạn đã công bố bài báo khoa học chưa?",
    labelEn: "Have you published a research paper?",
    options: [
      opt("none", "Chưa", "Not yet"),
      opt("domestic", "Đã có bài trong nước (tạp chí/hội thảo)", "Yes, domestic journal/conference"),
      opt("international", "Đã có bài quốc tế (tạp chí/hội thảo)", "Yes, international journal/conference"),
      opt("ranked", "Đã có bài trên tạp chí thuộc Scopus/WoS", "Yes, in a Scopus/WoS-indexed journal"),
    ],
  },

  // ── Phương pháp, kỹ năng, công cụ ──
  {
    id: "method_knowledge",
    section: "skills",
    type: "multi",
    required: true,
    labelVi: "Bạn nắm phương pháp nghiên cứu nào?",
    labelEn: "Which research approaches do you know?",
    helpVi: "Chọn những loại bạn đã học hoặc đã dùng.",
    helpEn: "Pick the ones you have studied or used.",
    options: [
      opt("qualitative", "Định tính", "Qualitative"),
      opt("quantitative", "Định lượng", "Quantitative"),
      opt("mixed", "Hỗn hợp", "Mixed methods"),
    ],
  },
  {
    id: "search_skill",
    section: "skills",
    type: "single",
    labelVi: "Kỹ năng tìm kiếm tài liệu khoa học",
    labelEn: "Literature search skill",
    options: LEVEL_OPTIONS,
  },
  {
    id: "analysis_skill",
    section: "skills",
    type: "single",
    labelVi: "Kỹ năng phân tích dữ liệu",
    labelEn: "Data analysis skill",
    options: LEVEL_OPTIONS,
  },
  {
    id: "analysis_tools",
    section: "skills",
    type: "multi",
    labelVi: "Công cụ phân tích dữ liệu đã dùng",
    labelEn: "Data analysis tools you have used",
    options: [
      opt("excel", "Excel", "Excel"),
      opt("spss", "SPSS", "SPSS"),
      opt("r", "R", "R"),
      opt("python", "Python", "Python"),
      opt("stata", "Stata", "Stata"),
      opt("smartpls", "SmartPLS", "SmartPLS"),
      opt("eviews", "EViews", "EViews"),
      opt("amos", "AMOS", "AMOS"),
      opt("jamovi", "Jamovi", "Jamovi"),
      opt("jasp", "JASP", "JASP"),
      opt("other", "Khác", "Other"),
    ],
  },
  {
    id: "ai_skill",
    section: "skills",
    type: "single",
    labelVi: "Năng lực dùng AI hỗ trợ nghiên cứu",
    labelEn: "Skill using AI for research",
    options: LEVEL_OPTIONS,
  },

  // ── Học tập ──
  {
    id: "study_level",
    section: "learning",
    type: "single",
    appliesTo: "student",
    labelVi: "Bậc đang học",
    labelEn: "Study level",
    options: [
      opt("undergrad", "Đại học", "Undergraduate"),
      opt("master", "Thạc sĩ", "Master's"),
      opt("phd", "Nghiên cứu sinh", "PhD"),
    ],
  },
  {
    id: "courses_taken",
    section: "learning",
    type: "multi",
    appliesTo: "student",
    labelVi: "Học phần liên quan đã học",
    labelEn: "Relevant courses taken",
    options: [
      opt("econometrics", "Kinh tế lượng", "Econometrics"),
      opt("research_methods", "Phương pháp nghiên cứu khoa học", "Research methods"),
      opt("statistics", "Thống kê", "Statistics"),
      opt("data_analysis", "Phân tích dữ liệu", "Data analysis"),
      opt("machine_learning", "Học máy", "Machine learning"),
      opt("academic_writing", "Viết học thuật", "Academic writing"),
    ],
  },

  // ── Quan tâm và định hướng ──
  {
    id: "interest_fields",
    section: "interests",
    type: "multi",
    required: true,
    labelVi: "Lĩnh vực quan tâm",
    labelEn: "Fields of interest",
    options: [
      opt("economics_finance", "Kinh tế, tài chính, ngân hàng", "Economics, finance, banking"),
      opt("business_management", "Quản trị, marketing, kinh doanh", "Management, marketing, business"),
      opt("it_ai", "Công nghệ thông tin, dữ liệu, AI", "IT, data, AI"),
      opt("education", "Giáo dục", "Education"),
      opt("law_policy", "Luật, chính sách công", "Law, public policy"),
      opt("environment_sustainability", "Môi trường, phát triển bền vững", "Environment, sustainability"),
      opt("health", "Sức khoẻ, y tế", "Health"),
      opt("society_behavior", "Xã hội, hành vi, tâm lý", "Society, behavior, psychology"),
      opt("other", "Lĩnh vực khác", "Other"),
    ],
  },
  {
    id: "interest_topics",
    section: "interests",
    type: "text",
    maxLength: 500,
    labelVi: "Chủ đề cụ thể bạn quan tâm",
    labelEn: "Specific topics you care about",
    helpVi: "Ngăn cách bằng dấu phẩy, ví dụ: tài chính xanh, học tập thích ứng, kinh tế lượng không gian.",
    helpEn: "Separate with commas, e.g. green finance, adaptive learning, spatial econometrics.",
  },
  {
    id: "study_objects",
    section: "interests",
    type: "text",
    maxLength: 300,
    labelVi: "Đối tượng bạn muốn nghiên cứu",
    labelEn: "Who or what you want to study",
    helpVi: "Ví dụ: sinh viên, doanh nghiệp nhỏ và vừa, người tiêu dùng trẻ.",
    helpEn: "For example: students, small and medium firms, young consumers.",
  },
  {
    id: "orientation",
    section: "interests",
    type: "single",
    labelVi: "Định hướng nghiên cứu",
    labelEn: "Research orientation",
    options: [
      opt("theory", "Thiên về lý thuyết", "Theoretical"),
      opt("applied", "Thiên về ứng dụng", "Applied"),
      opt("both", "Cả hai", "Both"),
    ],
  },
  {
    id: "goals",
    section: "interests",
    type: "multi",
    labelVi: "Mục tiêu khi dùng hệ thống",
    labelEn: "Your goals",
    options: [
      opt("student_research", "Nghiên cứu khoa học sinh viên", "Student research project"),
      opt("thesis", "Khoá luận tốt nghiệp", "Bachelor's thesis"),
      opt("masters_thesis", "Luận văn thạc sĩ", "Master's thesis"),
      opt("phd_thesis", "Luận án tiến sĩ", "PhD dissertation"),
      opt("paper", "Viết bài báo khoa học", "Write a research paper"),
      opt("grant", "Đề tài/dự án các cấp", "Funded project / grant"),
      opt("other", "Mục tiêu khác", "Other"),
    ],
  },
  {
    id: "doc_languages",
    section: "interests",
    type: "multi",
    required: true,
    labelVi: "Ngôn ngữ tài liệu ưu tiên",
    labelEn: "Preferred document languages",
    options: [opt("vi", "Tiếng Việt", "Vietnamese"), opt("en", "Tiếng Anh", "English")],
  },
]

const FIELD_BY_ID = new Map(CATALOG_FIELDS.map((f) => [f.id, f]))

export function getCatalogField(id: string): CatalogField | undefined {
  return FIELD_BY_ID.get(id)
}

/** Trường áp dụng cho một vai trò (unknown được coi như sinh viên: nhóm đông nhất; trường dành riêng giảng viên thì ẩn). */
export function fieldsForRole(role: ProfileRole | undefined): CatalogField[] {
  const r = role === "lecturer" ? "lecturer" : "student"
  return CATALOG_FIELDS.filter((f) => !f.appliesTo || f.appliesTo === r)
}

export function getCatalogForClient(): { version: number; sections: CatalogSection[]; fields: CatalogField[] } {
  return { version: CATALOG_VERSION, sections: CATALOG_SECTIONS, fields: CATALOG_FIELDS }
}

// ───────────────────────── kiểm tra dữ liệu ─────────────────────────

export type DeclaredErrorCode = "invalid_type" | "invalid_option" | "too_long" | "out_of_range" | "too_many" | "invalid_body"

export interface DeclaredError {
  field: string
  code: DeclaredErrorCode
}

export interface ValidateResult {
  /** Các trường hợp lệ (đã chuẩn hoá). */
  value: DeclaredProfile
  /** Trường bị yêu cầu xoá (null / chuỗi rỗng / mảng rỗng). */
  cleared: string[]
  errors: DeclaredError[]
  /** Khoá không có trong danh mục (bị loại). */
  unknown: string[]
}

const MAX_MULTI_ITEMS = 30

function isEmptyInput(v: unknown): boolean {
  if (v === null || v === undefined) return true
  if (typeof v === "string") return v.trim() === ""
  if (Array.isArray(v)) return v.length === 0
  return false
}

function validateOne(f: CatalogField, v: unknown): { ok: true; value: DeclaredValue } | { ok: false; code: DeclaredErrorCode } {
  switch (f.type) {
    case "single": {
      if (typeof v !== "string") return { ok: false, code: "invalid_type" }
      const s = v.trim()
      return f.options?.some((o) => o.value === s) ? { ok: true, value: s } : { ok: false, code: "invalid_option" }
    }
    case "multi": {
      if (!Array.isArray(v)) return { ok: false, code: "invalid_type" }
      if (v.length > MAX_MULTI_ITEMS) return { ok: false, code: "too_many" }
      const picked = new Set<string>()
      for (const x of v) {
        if (typeof x !== "string") return { ok: false, code: "invalid_type" }
        if (!f.options?.some((o) => o.value === x.trim())) return { ok: false, code: "invalid_option" }
        picked.add(x.trim())
      }
      // giữ thứ tự theo danh mục để kết quả ổn định
      return { ok: true, value: (f.options ?? []).map((o) => o.value).filter((x) => picked.has(x)) }
    }
    case "text": {
      if (typeof v !== "string") return { ok: false, code: "invalid_type" }
      const s = cleanText(v)
      if (s.length > (f.maxLength ?? 500)) return { ok: false, code: "too_long" }
      return { ok: true, value: s }
    }
    case "number": {
      const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN
      if (!Number.isFinite(n)) return { ok: false, code: "invalid_type" }
      if ((f.min !== undefined && n < f.min) || (f.max !== undefined && n > f.max)) return { ok: false, code: "out_of_range" }
      return { ok: true, value: Math.round(n * 100) / 100 }
    }
  }
}

/**
 * Kiểm tra một bản vá tự khai: { <idTrường>: giá trị | null }.
 * Trường lạ bị loại (liệt kê trong `unknown`); giá trị rỗng/null = xoá trường; sai định dạng/lựa chọn → `errors`.
 */
export function validateDeclared(input: unknown): ValidateResult {
  const res: ValidateResult = { value: {}, cleared: [], errors: [], unknown: [] }
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    res.errors.push({ field: "*", code: "invalid_body" })
    return res
  }
  const entries = Object.entries(input as Record<string, unknown>)
  if (entries.length > 200) {
    res.errors.push({ field: "*", code: "too_many" })
    return res
  }
  for (const [k, v] of entries) {
    const f = FIELD_BY_ID.get(k)
    if (!f) {
      res.unknown.push(k.slice(0, 60))
      continue
    }
    if (isEmptyInput(v)) {
      res.cleared.push(f.id)
      continue
    }
    const r = validateOne(f, v)
    if (r.ok) {
      // văn bản chỉ còn khoảng trắng sau làm sạch → coi như xoá
      if (f.type === "text" && r.value === "") res.cleared.push(f.id)
      else res.value[f.id] = r.value
    } else res.errors.push({ field: f.id, code: r.code })
  }
  return res
}

/** Làm sạch dữ liệu đọc từ CSDL: bỏ trường/lựa chọn không còn trong danh mục (không báo lỗi). */
export function sanitizeStoredDeclared(raw: unknown): DeclaredProfile {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {}
  const out: DeclaredProfile = {}
  for (const f of CATALOG_FIELDS) {
    const v = (raw as Record<string, unknown>)[f.id]
    if (isEmptyInput(v)) continue
    if (f.type === "multi" && Array.isArray(v)) {
      const picked = new Set(v.filter((x): x is string => typeof x === "string"))
      const kept = (f.options ?? []).map((o) => o.value).filter((x) => picked.has(x))
      if (kept.length) out[f.id] = kept
      continue
    }
    const r = validateOne(f, v)
    if (r.ok && !(f.type === "text" && r.value === "")) out[f.id] = r.value
  }
  return out
}

// ───────────────────────── độ hoàn thiện ─────────────────────────

function isFilled(f: CatalogField, v: DeclaredValue | undefined): boolean {
  if (v === undefined || v === null) return false
  if (f.type === "multi") return Array.isArray(v) && v.length > 0
  if (f.type === "text") return typeof v === "string" && v.trim() !== ""
  if (f.type === "number") return typeof v === "number" && Number.isFinite(v)
  return typeof v === "string" && v !== ""
}

/** % hoàn thiện trên các trường áp dụng cho vai trò + danh sách còn thiếu. */
export function completeness(profile: { declared?: DeclaredProfile | null; role?: ProfileRole }): Completeness {
  const declared = profile.declared ?? {}
  const fields = fieldsForRole(profile.role)
  const missing: string[] = []
  const missingRequired: string[] = []
  let filled = 0
  for (const f of fields) {
    if (isFilled(f, declared[f.id])) filled++
    else {
      missing.push(f.id)
      if (f.required) missingRequired.push(f.id)
    }
  }
  const total = fields.length
  return { percent: total ? Math.round((filled / total) * 100) : 100, filled, total, missing, missingRequired }
}
