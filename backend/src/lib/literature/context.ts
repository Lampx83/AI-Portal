/**
 * Lắp ngữ cảnh cá nhân hoá cho tra cứu bài báo: PersonalContext + giai đoạn + từ khoá/tạp chí mục tiêu của dự án.
 *
 * Hợp nhất: hồ sơ nghiên cứu (lib/profile), sở thích (lib/interests), bối cảnh dự án (projects.research_context + vòng đời)
 * và cài đặt người dùng. Mọi truy vấn phụ bọc try/catch để không bao giờ làm hỏng tra cứu.
 */
import { query } from "../db"
import { applyLevelsToProfile, ALL_LEVELS_ON, levelSwitches, type LevelSwitches } from "../personalization/levels"
import { mutedSignals, pinnedSignals, type MutedSignal } from "./recommend"
import { computeCurrentStage, normalizeLifecycle } from "../project-lifecycle"
import { getResearchProfile, profileToPersonalFields } from "../profile"
import { getInterestsForContext } from "../interests/store"
import { STAGE_IDS, type InterestItem, type PersonalContext, type ResearchContext, type StageId } from "../personalization/types"

export interface SearchContextResult {
  ctx: PersonalContext
  /** Từ khoá + câu hỏi nghiên cứu của dự án (rỗng nếu không có). */
  projectQuestion?: string
  /** Tạp chí mục tiêu (nếu dự án khai). */
  targetVenue?: string
  /** Người dùng đã tắt cá nhân hoá trong cài đặt (settings_json.ai.personalization = false). */
  personalizationOff: boolean
  /** Bốn mức dữ liệu người dùng cho phép dùng. */
  levels: LevelSwitches
  /** Nguồn người dùng không muốn dùng để gợi ý. */
  muted: MutedSignal[]
  /** Nguồn người dùng ghim để luôn được gợi ý. */
  pinned: MutedSignal[]
}

export function stageFromLifecycle(lifecycle: unknown): StageId | undefined {
  try {
    if (!lifecycle) return undefined
    const lc = normalizeLifecycle(lifecycle)
    const idx = computeCurrentStage(lc.stages)
    return STAGE_IDS[idx]
  } catch {
    return undefined
  }
}

/** Từ khoá của dự án: research_context.keywords + biến + tags (đã khử trùng, tối đa 15). */
export function projectKeywordsOf(rc: ResearchContext | null | undefined, tags?: string[] | null): string[] {
  const out: string[] = []
  const push = (v: unknown) => {
    if (typeof v !== "string") return
    const s = v.replace(/\s+/g, " ").trim().slice(0, 80)
    if (s.length >= 2 && !out.some((x) => x.toLowerCase() === s.toLowerCase())) out.push(s)
  }
  for (const k of rc?.keywords ?? []) push(k)
  for (const k of rc?.independentVars ?? []) push(k)
  for (const k of rc?.dependentVars ?? []) push(k)
  for (const k of tags ?? []) push(k)
  return out.slice(0, 15)
}

export async function getPersonalContextForSearch(
  userId: string,
  opts: { stage?: StageId; projectId?: string | null; projectRow?: { lifecycle?: unknown; research_context?: unknown; tags?: unknown } | null } = {}
): Promise<SearchContextResult> {
  const ctx: PersonalContext = { userId, role: "unknown", interests: [], projectKeywords: [], languages: [], experience: {}, stage: opts.stage }
  let personalizationOff = false
  let levels = ALL_LEVELS_ON
  let muted: MutedSignal[] = []
  let pinned: MutedSignal[] = []

  // Cài đặt người dùng: ngôn ngữ giao diện (dự phòng) + công tắc cá nhân hoá
  let uiLang = ""
  try {
    const r = await query<{ settings_json: any }>(`SELECT settings_json FROM ai_portal.users WHERE id = $1::uuid LIMIT 1`, [userId])
    const s = r.rows[0]?.settings_json ?? {}
    if (s?.ai?.personalization === false) personalizationOff = true
    levels = levelSwitches(s)
    muted = mutedSignals(s)
    pinned = pinnedSignals(s)
    uiLang = typeof s?.language === "string" ? s.language.slice(0, 2) : ""
  } catch {
    /* bỏ qua */
  }

  // Hồ sơ nghiên cứu hợp nhất (mảng P): vai trò, đơn vị, trình độ, ngôn ngữ tài liệu, kinh nghiệm tự khai
  let declaredInterestItems: InterestItem[] = []
  try {
    const profile = await getResearchProfile(userId)
    if (profile) {
      const f = profileToPersonalFields(applyLevelsToProfile(profile, levels))
      ctx.role = f.role === "lecturer" || f.role === "student" ? f.role : "unknown"
      ctx.unit = f.unit
      ctx.level = f.level
      ctx.experience = f.experience
      if (f.languages.length) ctx.languages = f.languages
      declaredInterestItems = f.interests
    }
  } catch {
    /* hồ sơ chưa sẵn sàng → dùng giá trị mặc định */
  }
  if (!ctx.languages.length && uiLang) ctx.languages = [uiLang]

  // Sở thích (mảng E): bỏ rejected, ưu tiên confirmed; tôn trọng việc người dùng tắt theo dõi hành vi.
  // Gộp thêm sở thích tự khai trong hồ sơ, khử trùng theo khoá.
  try {
    // Sở thích tự khai hoặc đã xác nhận thuộc mức 2; chủ đề suy luận đã tự lọc theo công tắc theo dõi (mức 3).
    const stored = (await getInterestsForContext(userId, 20)).filter((i) => levels.profile || i.source !== "declared")
    const seen = new Set(stored.map((i) => i.key))
    ctx.interests = [...stored, ...declaredInterestItems.filter((i) => !seen.has(i.key))].slice(0, 25)
  } catch {
    ctx.interests = declaredInterestItems.slice(0, 25)
  }

  // Dự án: nếu nơi gọi đã kiểm quyền và đưa sẵn hàng dự án thì dùng, ngược lại đọc theo id (nơi gọi PHẢI đã kiểm quyền)
  let proj = levels.project ? (opts.projectRow ?? null) : null
  if (!proj && levels.project && opts.projectId) {
    try {
      const r = await query(`SELECT lifecycle, research_context, tags FROM ai_portal.projects WHERE id = $1::uuid`, [opts.projectId])
      proj = (r.rows[0] as typeof proj) ?? null
    } catch {
      proj = null
    }
  }
  let projectQuestion: string | undefined
  let targetVenue: string | undefined
  if (proj) {
    const rc = (proj.research_context && typeof proj.research_context === "object" ? proj.research_context : null) as (ResearchContext & { targetVenue?: string; targetJournal?: string }) | null
    ctx.projectKeywords = projectKeywordsOf(rc, Array.isArray(proj.tags) ? (proj.tags as string[]) : null)
    projectQuestion = rc?.researchQuestion?.slice(0, 300)
    const tv = rc?.targetVenue ?? rc?.targetJournal
    if (typeof tv === "string" && tv.trim()) targetVenue = tv.trim().slice(0, 200)
    if (!ctx.stage) ctx.stage = stageFromLifecycle(proj.lifecycle)
  }

  return { ctx, projectQuestion, targetVenue, personalizationOff, levels, muted, pinned }
}
