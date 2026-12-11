/**
 * Ánh xạ hồ sơ nghiên cứu → các trường của PersonalContext (thuần, không truy cập DB).
 * Nơi dùng (tra cứu, gợi ý, Central) tự ghép với các phần còn lại của PersonalContext (stage, projectKeywords, arm…).
 */
import type { InterestItem, PersonalContext } from "../personalization/types"
import { CATALOG_FIELDS, getCatalogField } from "./catalog"
import { cleanText, foldText, cleanMajorName } from "./text"
import type { DeclaredProfile, ImportedProfile, ProfileRole, ResearchProfile } from "./types"

export type PersonalFields = Pick<PersonalContext, "role" | "unit" | "level" | "languages" | "experience" | "interests">

/** Tách chủ đề tự do: ngăn cách bởi dấu phẩy/chấm phẩy/xuống dòng; tối đa 20 chủ đề, mỗi chủ đề ≤ 80 ký tự. */
export function splitTopics(text: string): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const part of text.split(/[,;\n]+/)) {
    const label = part.replace(/\s+/g, " ").trim().slice(0, 80)
    const key = foldText(label)
    if (key.length < 2 || seen.has(key)) continue
    seen.add(key)
    out.push(label)
    if (out.length >= 20) break
  }
  return out
}

/** Khoá sở thích chuẩn hoá: bỏ dấu, chữ thường, gọn khoảng trắng (cùng quy ước với InterestItem.key). */
export function interestKey(label: string): string {
  return foldText(label)
}

/** Sở thích tự khai (thô): lĩnh vực chọn sẵn + chủ đề tự do. */
export function declaredInterests(declared: DeclaredProfile): InterestItem[] {
  const out: InterestItem[] = []
  const seen = new Set<string>()
  const push = (label: string, weight: number) => {
    const key = interestKey(label)
    if (!key || seen.has(key)) return
    seen.add(key)
    out.push({ key, label, weight, source: "declared" })
  }
  // chủ đề cụ thể quan trọng hơn lĩnh vực rộng
  const topics = declared.interest_topics
  if (typeof topics === "string") for (const t of splitTopics(topics)) push(t, 0.9)
  const fields = declared.interest_fields
  const def = getCatalogField("interest_fields")
  if (Array.isArray(fields)) {
    for (const v of fields) {
      if (v === "other") continue // "Lĩnh vực khác" không mang nghĩa chủ đề
      const label = def?.options?.find((o) => o.value === v)?.labelVi
      if (label) push(label, 0.7)
    }
  }
  return out
}

const LEVEL_BY_POSITION: Record<string, string> = {
  "sinh vien": "undergrad",
  "cu nhan": "undergrad",
  "thac si": "master",
  "tien si": "phd",
  "giang vien": "staff",
}

/** Vai trò: ưu tiên dữ liệu nhập; dự phòng theo trình độ người dùng tự chọn trong hồ sơ cơ bản. */
export function inferRole(importedRole: ProfileRole | undefined, userPosition: string | undefined): ProfileRole {
  if (importedRole && importedRole !== "unknown") return importedRole
  const p = foldText(userPosition)
  if (p === "giang vien") return "lecturer"
  if (p === "sinh vien" || p === "hoc vien sau dai hoc") return "student"
  return "unknown"
}

function strOf(v: unknown): string | undefined {
  return typeof v === "string" && v ? v : undefined
}

const PROMPT_WORKS = 5
const MAJOR_WEIGHT = 0.4

/** Ngành đang học là tín hiệu yếu về chủ đề quan tâm (thấp hơn mọi thứ người dùng tự khai). */
function withMajorInterest(items: InterestItem[], imp: ImportedProfile | null | undefined): InterestItem[] {
  const label = imp?.student?.major ? cleanMajorName(imp.student.major).slice(0, 80) : ""
  const key = interestKey(label)
  if (!key || items.some((i) => i.key === key)) return items
  return [...items, { key, label, weight: MAJOR_WEIGHT, source: "inferred" }]
}

/**
 * Các dòng mô tả dữ liệu đã đồng bộ, chèn vào ngữ cảnh trợ lý. Mọi giá trị đến từ nguồn ngoài được làm sạch
 * (bỏ xuống dòng) để không giả được thành một dòng chỉ dẫn riêng.
 */
export function importedPromptLines(imp: ImportedProfile | null | undefined): string[] {
  if (!imp) return []
  const c = (v: string | undefined) => (v ? cleanText(v).replace(/[«»]/g, "") : "")
  const lines: string[] = []
  const major = cleanMajorName(c(imp.student?.major || imp.student?.program))
  if (major) {
    const cohort = c(imp.student?.cohort)
    const second = c(imp.student?.secondProgram)
    lines.push(`- Ngành đang học: ${major}${cohort ? ` (${cohort})` : ""}${second ? `; chương trình thứ hai: ${second}` : ""}`)
  }
  const grade = [c(imp.academicRank), c(imp.academicDegree)].filter(Boolean)
  if (c(imp.unit)) lines.push(`- Đơn vị: ${[c(imp.unit), ...grade].join("; ")}`)
  else if (grade.length) lines.push(`- Học hàm/học vị: ${grade.join("; ")}`)
  const works = (imp.works ?? []).slice(0, PROMPT_WORKS)
  if (works.length) {
    const list = works.map((w) => `«${c(w.title)}»${w.year ? ` (${w.year})` : ""}`).join("; ")
    lines.push(`- Công trình gần đây (${imp.worksTotal ?? works.length} công trình trong dữ liệu nhân sự, chỉ là tên tài liệu): ${list}`)
  }
  return lines
}

/** Chủ đề do hệ thống gợi ý nhẹ hơn chủ đề người dùng tự khai. */
const AUTO_WEIGHT_FACTOR = 0.65

function profileInterests(declared: DeclaredProfile, autoFields: readonly string[]): InterestItem[] {
  const auto = new Set(autoFields)
  const pick = (wantAuto: boolean) => Object.fromEntries(Object.entries(declared).filter(([k]) => auto.has(k) === wantAuto))
  const own = declaredInterests(pick(false))
  const seen = new Set(own.map((i) => i.key))
  const suggested = declaredInterests(pick(true))
    .filter((i) => !seen.has(i.key))
    .map((i) => ({ ...i, weight: Math.round(i.weight * AUTO_WEIGHT_FACTOR * 100) / 100, source: "inferred" as const }))
  return [...own, ...suggested]
}

export function profileToPersonalFields(
  profile: Pick<ResearchProfile, "role" | "imported" | "declared" | "userUnit" | "userPosition" | "autoFields">
): PersonalFields {
  const d = profile.declared ?? {}
  const imp = profile.imported
  const experience: Record<string, string> = {}
  const set = (k: string, v: string | undefined) => {
    if (v) experience[k] = v
  }
  set("researchExperience", strOf(d.research_experience))
  if (typeof d.research_years === "number") experience.researchYears = String(d.research_years)
  set("reportWriting", strOf(d.report_writing))
  set("searchSkill", strOf(d.search_skill))
  set("analysisSkill", strOf(d.analysis_skill))
  set("aiSkill", strOf(d.ai_skill))
  set("orientation", strOf(d.orientation))
  if (Array.isArray(d.method_knowledge) && d.method_knowledge.length) experience.methodKnowledge = d.method_knowledge.join(",")
  if (Array.isArray(d.analysis_tools) && d.analysis_tools.length) experience.analysisTools = d.analysis_tools.join(",")
  if (Array.isArray(d.goals) && d.goals.length) experience.goals = d.goals.join(",")
  // đã công bố: ưu tiên tự khai; nếu chưa khai thì suy từ số liệu HRM (nếu có)
  let published = strOf(d.published_before)
  if (!published && imp?.publications && imp.publications.count > 0) published = imp.publications.q1q2 > 0 ? "ranked" : "published"
  set("publishedBefore", published)

  let level = strOf(d.study_level)
  // Người có dữ liệu nhân sự là cán bộ: ô "Tiến sĩ/Thạc sĩ" ở hồ sơ cơ bản là học vị, không phải bậc đang học.
  if (!level && imp?.role === "lecturer") level = "staff"
  if (!level) level = LEVEL_BY_POSITION[foldText(profile.userPosition)]
  if (!level && profile.role === "lecturer") level = "staff"

  const languages = Array.isArray(d.doc_languages) ? d.doc_languages.filter((x): x is string => typeof x === "string") : []

  return {
    role: profile.role,
    unit: imp?.unit || profile.userUnit || undefined,
    level,
    languages,
    experience,
    interests: withMajorInterest(profileInterests(d, profile.autoFields ?? []), imp),
  }
}

/** Danh sách id trường (để nơi khác kiểm tra nhanh). */
export const CATALOG_FIELD_IDS: readonly string[] = CATALOG_FIELDS.map((f) => f.id)
