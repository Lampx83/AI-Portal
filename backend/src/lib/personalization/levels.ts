/**
 * Bốn mức dữ liệu cá nhân dùng để cá nhân hoá (hàm THUẦN):
 *   1 identity  — vai trò, đơn vị, ngành học từ tài khoản/nguồn của tổ chức (không gồm mã số, điểm, giấy tờ)
 *   2 profile   — sở thích, định hướng và năng lực nghiên cứu người dùng tự khai
 *   3 behaviour — hành vi sử dụng (tìm, xem, mở, lưu, phản hồi, thời gian đọc, công cụ đã dùng, chủ đề bản đồ trắc lượng)
 *   4 project   — ngữ cảnh dự án, giai đoạn và hạn, bài đang viết
 * Mỗi mức tắt riêng được. Mức 3 dùng chung công tắc theo dõi hành vi (tắt là không ghi và không dùng).
 */
import type { RecommendInput } from "../literature/recommend"
import { CATALOG_FIELDS } from "../profile/catalog"
import type { DeclaredProfile, ResearchProfile } from "../profile/types"

export const LEVEL_IDS = ["identity", "profile", "behaviour", "project"] as const
export type LevelId = (typeof LEVEL_IDS)[number]
export type LevelSwitches = Record<LevelId, boolean>

export const ALL_LEVELS_ON: LevelSwitches = { identity: true, profile: true, behaviour: true, project: true }

export function isLevelId(v: unknown): v is LevelId {
  return typeof v === "string" && (LEVEL_IDS as readonly string[]).includes(v)
}

export function levelSwitches(settings: unknown): LevelSwitches {
  const s = (settings && typeof settings === "object" ? settings : {}) as { personalization?: { levels?: Record<string, unknown> }; privacy?: { behaviorTracking?: unknown } }
  const levels = s.personalization?.levels ?? {}
  return {
    identity: levels.identity !== false,
    profile: levels.profile !== false,
    behaviour: String(s.privacy?.behaviorTracking ?? "true") !== "false",
    project: levels.project !== false,
  }
}

type ProfileInput = Pick<ResearchProfile, "role" | "imported" | "declared" | "userUnit" | "userPosition" | "autoFields">

export function applyLevelsToProfile(profile: ProfileInput, s: LevelSwitches): ProfileInput {
  // Mục hệ thống tự điền được suy từ dữ liệu của tổ chức (mức 1): tắt mức 1 thì bỏ luôn.
  const auto = new Set(profile.autoFields ?? [])
  const declared = !s.profile ? {} : s.identity ? profile.declared : Object.fromEntries(Object.entries(profile.declared ?? {}).filter(([k]) => !auto.has(k)))
  return {
    ...profile,
    ...(s.identity ? {} : { role: "unknown" as const, imported: null, userUnit: undefined, userPosition: undefined, autoFields: [] }),
    declared,
  }
}

/** Bỏ tín hiệu gợi ý thuộc mức đang tắt. Sở thích đã được lọc khi lắp ngữ cảnh. */
export function applyLevelsToRecommendInput(input: RecommendInput, s: LevelSwitches): RecommendInput {
  return {
    ...input,
    ...(s.identity ? {} : { works: [] }),
    ...(s.behaviour ? {} : { searches: [], saved: [], maps: [] }),
    ...(s.project ? {} : { projects: [], writings: [] }),
  }
}

export interface LevelItem {
  key: string
  labelVi: string
  labelEn: string
  value: string
  valueEn?: string
}

const item = (key: string, labelVi: string, labelEn: string, value: string, valueEn?: string): LevelItem => ({ key, labelVi, labelEn, value, ...(valueEn ? { valueEn } : {}) })

export function describeIdentity(profile: Pick<ResearchProfile, "role" | "imported" | "declared">): LevelItem[] {
  const imp = profile.imported
  const out: LevelItem[] = []
  if (profile.role === "student") out.push(item("role", "Vai trò", "Role", "Người học", "Student"))
  if (profile.role === "lecturer") out.push(item("role", "Vai trò", "Role", "Giảng viên, viên chức", "Lecturer or staff"))
  const add = (key: string, vi: string, en: string, v: string | undefined) => {
    if (v) out.push(item(key, vi, en, v))
  }
  add("unit", "Đơn vị", "Unit", imp?.unit)
  add("major", "Ngành", "Major", imp?.student?.major)
  add("program", "Chương trình", "Programme", imp?.student?.program)
  add("secondProgram", "Ngành thứ hai", "Second programme", imp?.student?.secondProgram)
  add("cohort", "Khoá", "Cohort", imp?.student?.cohort)
  add("degree", "Học vị", "Degree", imp?.academicDegree)
  add("rank", "Học hàm", "Academic rank", imp?.academicRank)
  if (imp?.works?.length) add("works", "Công trình đã nạp", "Publications on file", String(imp.worksTotal ?? imp.works.length))
  return out
}

export function describeDeclared(declared: DeclaredProfile, autoFields: readonly string[] = []): LevelItem[] {
  const out: LevelItem[] = []
  for (const f of CATALOG_FIELDS) {
    const v = declared?.[f.id]
    if (v === undefined || v === "" || (Array.isArray(v) && !v.length)) continue
    const label = (x: string, lang: "labelVi" | "labelEn") => f.options?.find((o) => o.value === x)?.[lang] ?? x
    const values = Array.isArray(v) ? v : [String(v)]
    const vi = values.map((x) => label(x, "labelVi")).join(", ")
    const en = values.map((x) => label(x, "labelEn")).join(", ")
    const auto = autoFields.includes(f.id)
    const shownVi = auto ? `${vi} (hệ thống điền)` : vi
    const shownEn = auto ? `${en} (filled by the system)` : en
    out.push(item(f.id, f.labelVi, f.labelEn, shownVi, shownEn !== shownVi ? shownEn : undefined))
  }
  return out
}

export function summarizeBehaviour(rows: { type: string; n: number; seconds: number }[], savedCount: number): LevelItem[] {
  const count = (...types: string[]) => String(rows.filter((r) => types.includes(r.type)).reduce((a, r) => a + r.n, 0))
  const seconds = rows.filter((r) => r.type === "read_time").reduce((a, r) => a + r.seconds, 0)
  return [
    item("searches", "Lần tìm bài báo và tài liệu", "Searches", count("search")),
    item("views", "Lần xem tóm tắt bài", "Abstracts viewed", count("paper_view")),
    item("opens", "Lần mở hoặc tải bài", "Papers opened or downloaded", count("paper_open", "paper_download")),
    item("readMinutes", "Phút đọc tóm tắt", "Minutes reading abstracts", String(Math.round(seconds / 60))),
    item("saved", "Bài đang lưu", "Saved papers", String(savedCount)),
    item("tools", "Lần mở công cụ", "Tools opened", count("tool_open")),
    // Hai dòng dưới chỉ có số khi quản trị viên bật TOOL_USAGE_EVENTS
    ...(rows.some((r) => r.type.startsWith("tool_result") || r.type === "tool_active")
      ? [
          item("toolRuns", "Lượt chạy công cụ", "Tool runs", count("tool_result_shown")),
          item("toolResults", "Lần xuất, chép hoặc in kết quả", "Results exported, copied or printed", count("tool_result_action")),
        ]
      : []),
    item("feedback", "Lần đánh giá nội dung gợi ý", "Ratings given", count("paper_feedback", "suggestion_feedback")),
    item("interestEdits", "Lần sửa chủ đề quan tâm", "Interest edits", count("interest_edit")),
  ]
}
