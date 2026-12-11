/**
 * Tự điền hồ sơ nghiên cứu cho giảng viên (hàm THUẦN).
 *  - Phần theo luật: chỉ điền mục có bằng chứng trong dữ liệu nhân sự (đề tài, bài báo, học vị). Không có bằng chứng thì
 *    để trống — không suy ra «chưa từng». Không tự đánh giá kỹ năng, phương pháp, công cụ thay người dùng.
 *  - Phần AI gợi ý: lĩnh vực, chủ đề, đối tượng — suy từ TÊN công trình và đơn vị (không gửi thông tin về người).
 * Giá trị người dùng khai luôn thắng; mục người dùng đã xoá thì không điền lại.
 */
import crypto from "node:crypto"
import { hasCjk } from "../llm-guard"
import { getCatalogField, sanitizeStoredDeclared } from "./catalog"
import { cleanText, foldText } from "./text"
import type { AutoBasis, DeclaredProfile, ImportedProfile } from "./types"

export interface Autofill {
  values: DeclaredProfile
  /** Lý do điền từng mục, để người dùng kiểm tra. */
  basis: Record<string, AutoBasis>
}

export function autofillFromImported(imp: ImportedProfile | null | undefined, now: Date = new Date()): Autofill {
  const out: Autofill = { values: {}, basis: {} }
  if (!imp || imp.role !== "lecturer") return out
  const put = (id: string, value: DeclaredProfile[string], vi: string, en: string) => {
    out.values[id] = value
    out.basis[id] = { vi, en }
  }
  const r = imp.record

  if (r?.projectsLed) {
    put("research_experience", "led", `Bạn chủ trì ${r.projectsLed} đề tài trong dữ liệu nhân sự`, `You led ${r.projectsLed} project(s) in the HR records`)
  } else if (r?.projects) {
    put(
      "research_experience",
      r.projects >= 2 ? "joined_2plus" : "joined_1",
      `Bạn tham gia ${r.projects} đề tài trong dữ liệu nhân sự`,
      `You joined ${r.projects} project(s) in the HR records`
    )
  }

  if (r?.firstYear) {
    const years = Math.min(60, Math.max(1, now.getUTCFullYear() - r.firstYear + 1))
    put("research_years", years, `Tính từ công trình đầu tiên được ghi nhận (năm ${r.firstYear})`, `Counted from your first recorded work (${r.firstYear})`)
  }

  const papers = r ? r.international + r.domestic : 0
  if (papers || r?.indexed) {
    put("report_writing", "paper", "Bạn đã có bài báo hoặc báo cáo hội thảo", "You have journal or conference papers")
  } else if (/tien si|thac si/.test(foldText(imp.academicDegree))) {
    put("report_writing", "thesis", `Bạn có học vị ${cleanText(imp.academicDegree!)}`, "Based on your degree")
  }

  const pubs = imp.publications
  if (r?.indexed) {
    put("published_before", "ranked", `Bạn có ${r.indexed} bài trên tạp chí thuộc Scopus/WoS`, `You have ${r.indexed} paper(s) in Scopus/WoS journals`)
  } else if (pubs && pubs.q1q2 > 0) {
    put("published_before", "ranked", `Báo cáo NCKH ghi ${pubs.q1q2} bài Q1/Q2`, `The research report lists ${pubs.q1q2} Q1/Q2 paper(s)`)
  } else if (r?.international) {
    put("published_before", "international", `Bạn có ${r.international} bài quốc tế`, `You have ${r.international} international paper(s)`)
  } else if (r?.domestic) {
    put("published_before", "domestic", `Bạn có ${r.domestic} bài trong nước`, `You have ${r.domestic} domestic paper(s)`)
  }

  if (r && (r.international || r.indexed)) {
    put("doc_languages", ["vi", "en"], "Bạn có công bố quốc tế", "You have international publications")
  }
  return out
}

/** Gộp: lời người dùng thắng; mục người dùng đã xoá không điền lại. */
export function mergeAutofill(own: DeclaredProfile, auto: DeclaredProfile, dismissed: readonly string[]): { declared: DeclaredProfile; autoFields: string[] } {
  const skip = new Set(dismissed)
  const autoFields = Object.keys(auto).filter((k) => !(k in own) && !skip.has(k))
  const declared: DeclaredProfile = { ...own }
  for (const k of autoFields) declared[k] = auto[k]
  return { declared, autoFields }
}

// ───────────────────────── phần AI gợi ý ─────────────────────────

export const AI_FIELD_IDS = ["interest_fields", "interest_topics", "study_objects"] as const
export const AI_BASIS: AutoBasis = { vi: "AI gợi ý từ tên các công trình của bạn", en: "Suggested by AI from the titles of your publications" }

const MAX_FIELDS = 3
const MAX_TOPICS = 6
const MAX_OBJECTS = 3
const MAX_PHRASE = 60

function titlesOf(imp: ImportedProfile): string[] {
  return (imp.works ?? []).map((w) => cleanText(w.title)).filter(Boolean)
}

/** Mã băm của danh sách công trình: đổi thì mới hỏi AI lại. Không có công trình → "". */
export function topicsHash(imp: ImportedProfile | null | undefined): string {
  const t = imp ? titlesOf(imp) : []
  return t.length ? crypto.createHash("sha1").update(t.join("\n")).digest("hex").slice(0, 16) : ""
}

function fieldOptions() {
  return (getCatalogField("interest_fields")?.options ?? []).filter((o) => o.value !== "other")
}

export function topicsSystemPrompt(): string {
  return (
    "Bạn gợi ý hồ sơ nghiên cứu cho một giảng viên, CHỈ dựa trên tên các công trình được liệt kê. Không suy đoán ngoài những tên đó.\n" +
    "Trả về DUY NHẤT một đối tượng JSON, không giải thích:\n" +
    '{"fields": [tối đa 3 mã lĩnh vực], "topics": [tối đa 6 chủ đề nghiên cứu cụ thể, tiếng Việt, mỗi chủ đề 2–6 từ], "objects": [tối đa 3 đối tượng được nghiên cứu, tiếng Việt]}\n' +
    "Mã lĩnh vực hợp lệ: " +
    fieldOptions()
      .map((o) => `${o.value} (${o.labelVi})`)
      .join(", ") +
    ". Không chắc thì để mảng rỗng."
  )
}

function phrases(v: unknown, max: number): string[] {
  if (!Array.isArray(v)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const x of v) {
    if (typeof x !== "string" || hasCjk(x)) continue
    const s = cleanText(x).replace(/[,;«»]/g, " ").replace(/\s+/g, " ").trim()
    const key = foldText(s)
    if (key.length < 2 || s.length > MAX_PHRASE || seen.has(key)) continue
    seen.add(key)
    out.push(s)
    if (out.length >= max) break
  }
  return out
}

/** Đọc câu trả lời của AI; chỉ giữ mã có trong danh mục và cụm từ hợp lệ. null nếu không dùng được. */
export function parseTopicSuggestion(raw: string): DeclaredProfile | null {
  const body = (raw || "").replace(/<think>[\s\S]*?<\/think>/gi, " ").match(/\{[\s\S]*\}/)?.[0]
  if (!body) return null
  let o: { fields?: unknown; topics?: unknown; objects?: unknown }
  try {
    o = JSON.parse(body)
  } catch {
    return null
  }
  const allowed = new Set(fieldOptions().map((x) => x.value))
  const fields = Array.isArray(o.fields) ? [...new Set(o.fields.filter((x): x is string => typeof x === "string" && allowed.has(x)))].slice(0, MAX_FIELDS) : []
  const topics = phrases(o.topics, MAX_TOPICS)
  const objects = phrases(o.objects, MAX_OBJECTS)
  const out = sanitizeStoredDeclared({
    ...(fields.length ? { interest_fields: fields } : {}),
    ...(topics.length ? { interest_topics: topics.join(", ") } : {}),
    ...(objects.length ? { study_objects: objects.join(", ") } : {}),
  })
  return Object.keys(out).length ? out : null
}

export type TopicComplete = (system: string, user: string) => Promise<string | null>

/** Hỏi AI. Chỉ gửi đơn vị và tên công trình. null nếu không có công trình hoặc câu trả lời không dùng được. */
export async function suggestTopics(imp: ImportedProfile, complete: TopicComplete): Promise<DeclaredProfile | null> {
  const titles = titlesOf(imp)
  if (!titles.length) return null
  const user = `${imp.unit ? `Đơn vị: ${cleanText(imp.unit)}\n` : ""}Tên các công trình:\n${titles.map((t) => `- ${t}`).join("\n")}`
  const raw = await complete(topicsSystemPrompt(), user)
  return raw ? parseTopicSuggestion(raw) : null
}
