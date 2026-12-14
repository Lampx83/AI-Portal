/**
 * Khối cá nhân hoá cho trợ lý Central, theo bốn mức dữ liệu:
 *   1 thông tin tài khoản (vai trò, đơn vị, ngành, công trình)
 *   2 hồ sơ nghiên cứu và sở thích
 *   3 hành vi gần đây (chủ đề đã tìm, bài đã lưu, công cụ hay dùng) — không dùng nội dung trò chuyện
 *   4 dự án đang làm (giai đoạn, hạn)
 * kèm một dòng nói trợ lý nên trả lời thế nào cho hợp trình độ.
 * Chỉ trả văn bản; không bao giờ ném lỗi. Tôn trọng cài đặt tắt cá nhân hoá và công tắc từng mức.
 */
import { query } from "./db"
import { applyLevelsToProfile, levelSwitches, type LevelSwitches } from "./personalization/levels"
import type { InterestItem, ResearchContext } from "./personalization/types"
import { projectKeywordsOf } from "./literature/context"
import { getResearchProfile, profileToPersonalFields } from "./profile"
import { getCatalogField } from "./profile/catalog"
import { importedPromptLines } from "./profile/personal"
import { cleanText, foldText } from "./profile/text"
import type { DeclaredProfile } from "./profile/types"
import { getInterestsForContext } from "./interests/store"
import { LIFECYCLE_STAGES, normalizeLifecycle } from "./project-lifecycle"

/** Thứ tự và nhãn ngắn của các mục hồ sơ gửi cho trợ lý. */
const DECLARED_LABELS: [string, string][] = [
  ["research_experience", "Kinh nghiệm nghiên cứu"],
  ["research_years", "Số năm nghiên cứu"],
  ["published_before", "Đã công bố"],
  ["report_writing", "Đã viết"],
  ["search_skill", "Kỹ năng tìm tài liệu"],
  ["analysis_skill", "Kỹ năng phân tích dữ liệu"],
  ["ai_skill", "Mức dùng AI"],
  ["method_knowledge", "Phương pháp"],
  ["analysis_tools", "Công cụ phân tích"],
  ["courses_taken", "Học phần đã học"],
  ["orientation", "Định hướng"],
  ["goals", "Mục tiêu"],
  ["study_objects", "Đối tượng nghiên cứu"],
]

const LEVEL_LABELS: Record<string, string> = {
  undergrad: "sinh viên đại học",
  master: "học viên cao học",
  phd: "nghiên cứu sinh",
  staff: "giảng viên/cán bộ",
}

const MAX_SEARCHES = 5
const MAX_ITEMS = 3
const MAX_INTERESTS = 8

export interface ActivitySummary {
  searches: string[]
  saved: string[]
  tools: string[]
  projects: { name: string; stage?: string; due?: string; keywords?: string[]; question?: string }[]
}

const NO_ACTIVITY: ActivitySummary = { searches: [], saved: [], tools: [], projects: [] }

/** Chữ do người dùng gõ: gọn một dòng, bỏ dấu ngoặc dùng làm ranh giới. */
const safe = (v: unknown, max = 100): string => (typeof v === "string" ? cleanText(v).replace(/[«»]/g, "").trim().slice(0, max) : "")

export function summarizeActivity(raw: {
  searches: { query?: unknown }[]
  saved: { title?: unknown }[]
  tools: { name?: unknown }[]
  projects: { name?: unknown; lifecycle?: unknown; research_context?: unknown; tags?: unknown }[]
}): ActivitySummary {
  const seen = new Set<string>()
  const searches: string[] = []
  for (const s of raw.searches) {
    const q = safe(s.query)
    const key = foldText(q)
    if (!key || seen.has(key)) continue
    seen.add(key)
    searches.push(q)
    if (searches.length >= MAX_SEARCHES) break
  }
  const projects: ActivitySummary["projects"] = []
  for (const p of raw.projects) {
    const name = safe(p.name)
    if (!name) continue
    const lc = p.lifecycle ? normalizeLifecycle(p.lifecycle) : null
    // Chỉ nói giai đoạn khi người dùng đã đánh dấu tiến độ.
    const started = lc?.stages.some((s) => s.status !== "todo")
    const stage = started ? LIFECYCLE_STAGES[lc!.currentStage]?.name : undefined
    const due = started ? (lc!.stages[lc!.currentStage]?.dueDate ?? undefined) : undefined
    const rc = (p.research_context && typeof p.research_context === "object" ? p.research_context : null) as ResearchContext | null
    const keywords = projectKeywordsOf(rc, Array.isArray(p.tags) ? p.tags : null).map((k) => safe(k, 60)).filter(Boolean).slice(0, 6)
    const question = safe(rc?.researchQuestion, 200)
    projects.push({ name, ...(stage ? { stage } : {}), ...(due ? { due } : {}), ...(keywords.length ? { keywords } : {}), ...(question ? { question } : {}) })
    if (projects.length >= MAX_ITEMS) break
  }
  return {
    searches,
    saved: raw.saved.map((s) => safe(s.title, 150)).filter(Boolean).slice(0, MAX_ITEMS),
    tools: raw.tools.map((t) => safe(t.name, 60)).filter(Boolean).slice(0, MAX_ITEMS),
    projects,
  }
}

function labelsOf(id: string, v: DeclaredProfile[string]): string {
  const options = getCatalogField(id)?.options
  const one = (x: string) => options?.find((o) => o.value === x)?.labelVi ?? safe(x, 300)
  return Array.isArray(v) ? v.map(one).join(", ") : one(String(v))
}

/** Cách trả lời hợp trình độ. "" nếu hồ sơ chưa đủ để kết luận. */
function answerStyle(d: DeclaredProfile): string {
  const exp = d.research_experience
  const pub = d.published_before
  const parts: string[] = []
  if (exp === "led" || pub === "ranked" || pub === "international") {
    parts.push("người đã có kinh nghiệm nghiên cứu, công bố — bỏ phần nhập môn, đi thẳng vào thiết kế, phương pháp và hạn chế")
  } else if (exp === "none" || (pub === "none" && exp !== "joined_2plus")) {
    parts.push("người mới làm nghiên cứu — giải thích thuật ngữ khi dùng lần đầu, chia thành từng bước, kèm ví dụ cụ thể")
  }
  const tools = Array.isArray(d.analysis_tools) ? d.analysis_tools.filter((x) => x !== "other") : []
  if (tools.length) parts.push(`khi hướng dẫn phân tích dữ liệu, ưu tiên công cụ họ đã dùng: ${labelsOf("analysis_tools", tools)}`)
  return parts.join("; ")
}

/** Hàm thuần: chỉ đưa vào lời nhắc những gì thuộc mức người dùng đang bật. */
export function composeCentralLines(
  profile: Parameters<typeof applyLevelsToProfile>[0] | null,
  stored: InterestItem[],
  levels: LevelSwitches,
  activity: ActivitySummary = NO_ACTIVITY
): string[] {
  const lines: string[] = []
  let declared: DeclaredProfile = {}
  let fromProfile: InterestItem[] = []
  if (profile) {
    const allowed = applyLevelsToProfile(profile, levels)
    const f = profileToPersonalFields(allowed)
    declared = allowed.declared ?? {}
    fromProfile = f.interests
    if (f.level) lines.push(`- Vai trò/trình độ: ${LEVEL_LABELS[f.level] ?? f.level}`)
    else if (f.role === "student") lines.push("- Vai trò/trình độ: sinh viên/người học")
    lines.push(...importedPromptLines(allowed.imported))
    const said = DECLARED_LABELS.filter(([id]) => declared[id] !== undefined && declared[id] !== "")
      .map(([id, label]) => `${label}: ${labelsOf(id, declared[id])}`)
    if (said.length) lines.push(`- Hồ sơ nghiên cứu: ${said.join("; ")}`)
    if (f.languages?.length) lines.push(`- Ngôn ngữ tài liệu ưu tiên: ${labelsOf("doc_languages", f.languages)}`)
  }
  const seen = new Set<string>()
  const interests: string[] = []
  for (const i of [...stored.filter((x) => levels.profile || x.source !== "declared"), ...fromProfile]) {
    const key = foldText(i.label)
    if (!key || seen.has(key) || interests.length >= MAX_INTERESTS) continue
    seen.add(key)
    interests.push(safe(i.label))
  }
  if (interests.length) lines.push(`- Chủ đề quan tâm: ${interests.join("; ")}`)

  const quoted = (list: string[]) => list.map((x) => `«${safe(x, 150)}»`).join("; ")
  if (levels.behaviour) {
    if (activity.searches.length) lines.push(`- Gần đây đã tìm tài liệu về: ${quoted(activity.searches)}`)
    if (activity.saved.length) lines.push(`- Bài đã lưu gần đây: ${quoted(activity.saved)}`)
    if (activity.tools.length) lines.push(`- Công cụ hay dùng: ${activity.tools.map((t) => safe(t, 60)).join(", ")}`)
  }
  if (levels.project && activity.projects.length) {
    const list = activity.projects.map((p) => {
      const detail = [
        [p.stage ? `giai đoạn ${p.stage}` : "", p.due ? `hạn ${p.due}` : ""].filter(Boolean).join(", "),
        p.keywords?.length ? `từ khoá: ${p.keywords.join(", ")}` : "",
        p.question ? `câu hỏi nghiên cứu: «${p.question}»` : "",
      ].filter(Boolean).join("; ")
      return `«${safe(p.name)}»${detail ? ` (${detail})` : ""}`
    })
    lines.push(`- Dự án đang làm: ${list.join("; ")}`)
  }
  const style = answerStyle(declared)
  if (style) lines.push(`- Cách trả lời phù hợp: ${style}.`)
  return lines
}

async function loadActivity(userId: string, levels: LevelSwitches): Promise<ActivitySummary> {
  const rows = async (sql: string): Promise<any[]> => {
    try {
      return (await query(sql, [userId])).rows
    } catch {
      return []
    }
  }
  const none = Promise.resolve([] as any[])
  const b = levels.behaviour
  const [searches, saved, tools, projects] = await Promise.all([
    b
      ? rows(`SELECT payload->>'query' AS query FROM ai_portal.user_events
               WHERE user_id = $1::uuid AND deleted_at IS NULL AND type = 'search' AND created_at > now() - interval '30 days'
               ORDER BY created_at DESC LIMIT 40`)
      : none,
    b ? rows(`SELECT title FROM ai_portal.saved_papers WHERE user_id = $1::uuid AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 3`) : none,
    b
      ? rows(`SELECT COALESCE(t.config_json->>'displayName', e.object_id) AS name
                FROM ai_portal.user_events e LEFT JOIN ai_portal.tools t ON t.alias = e.object_id
               WHERE e.user_id = $1::uuid AND e.deleted_at IS NULL AND e.type = 'tool_open' AND e.created_at > now() - interval '30 days'
               GROUP BY 1 ORDER BY count(*) DESC LIMIT 3`)
      : none,
    levels.project
      ? rows(`SELECT name, lifecycle, to_jsonb(p)->'research_context' AS research_context, to_jsonb(p)->'tags' AS tags
                FROM ai_portal.projects p
               WHERE user_id = $1::uuid AND updated_at > now() - interval '120 days'
               ORDER BY (lifecycle IS NOT NULL) DESC, updated_at DESC LIMIT 3`)
      : none,
  ])
  return summarizeActivity({ searches, saved, tools, projects })
}

export async function buildCentralPersonalLines(userId: string): Promise<string[]> {
  try {
    const s = await query<{ settings_json: any }>(`SELECT settings_json FROM ai_portal.users WHERE id = $1::uuid LIMIT 1`, [userId])
    const settings = s.rows[0]?.settings_json
    if (settings?.ai?.personalization === false) return []
    const levels = levelSwitches(settings)
    const [profile, interests, activity] = await Promise.all([getResearchProfile(userId), getInterestsForContext(userId, 20), loadActivity(userId, levels)])
    return composeCentralLines(profile, interests, levels, activity)
  } catch {
    return []
  }
}
