/**
 * Khối cá nhân hoá cho trợ lý Central: hồ sơ nghiên cứu (đã đồng bộ + tự khai) và sở thích đã xác nhận/suy ra.
 * Chỉ trả văn bản; không bao giờ ném lỗi. Tôn trọng cài đặt tắt cá nhân hoá của người dùng.
 */
import { query } from "./db"
import { getResearchProfile, profileToPersonalFields } from "./profile"
import { importedPromptLines } from "./profile/personal"
import { getInterestsForContext } from "./interests/store"

const EXPERIENCE_LABELS: Record<string, string> = {
  researchExperience: "Kinh nghiệm nghiên cứu",
  searchSkill: "Kỹ năng tìm tài liệu",
  analysisSkill: "Kỹ năng phân tích dữ liệu",
  aiSkill: "Mức dùng AI",
  publishedBefore: "Đã công bố",
  orientation: "Định hướng",
}

const LEVEL_LABELS: Record<string, string> = {
  undergrad: "sinh viên đại học",
  master: "học viên cao học",
  phd: "nghiên cứu sinh",
  staff: "giảng viên/cán bộ",
}

export async function buildCentralPersonalLines(userId: string): Promise<string[]> {
  try {
    const s = await query<{ settings_json: any }>(`SELECT settings_json FROM ai_portal.users WHERE id = $1::uuid LIMIT 1`, [userId])
    if (s.rows[0]?.settings_json?.ai?.personalization === false) return []
    const profile = await getResearchProfile(userId)
    const lines: string[] = []
    if (profile) {
      const f = profileToPersonalFields(profile)
      if (f.level) lines.push(`- Vai trò/trình độ: ${LEVEL_LABELS[f.level] ?? f.level}`)
      else if (f.role === "student") lines.push("- Vai trò/trình độ: sinh viên/người học")
      lines.push(...importedPromptLines(profile.imported))
      const exp = Object.entries(EXPERIENCE_LABELS)
        .map(([k, label]) => (f.experience[k] ? `${label}: ${f.experience[k]}` : ""))
        .filter(Boolean)
      if (exp.length) lines.push(`- Tự khai: ${exp.join("; ")}`)
      if (f.languages?.length) lines.push(`- Ngôn ngữ tài liệu ưu tiên: ${f.languages.join(", ")}`)
    }
    const interests = await getInterestsForContext(userId, 8)
    if (interests.length) lines.push(`- Chủ đề quan tâm: ${interests.map((i) => i.label).join("; ")}`)
    return lines
  } catch {
    return []
  }
}
