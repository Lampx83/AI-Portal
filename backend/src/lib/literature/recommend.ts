/**
 * «Gợi ý cho bạn» ở mục tra cứu bài báo (hàm THUẦN, không truy cập DB/mạng).
 *
 * Tín hiệu: dự án đang chọn và các dự án còn hoạt động, bài đang viết, lịch sử tìm kiếm, bài đã lưu, sở thích,
 * chủ đề bản đồ trắc lượng, công trình đã công bố. Mỗi tín hiệu có trọng số, phân rã theo thời gian. Chọn vài truy vấn
 * đa dạng, rồi chỉ giữ bài thật sự khớp truy vấn và luân phiên giữa các tín hiệu để một nguồn không lấn hết.
 * Không dùng nội dung hội thoại, ghi chú hay dữ liệu cá nhân nhạy cảm.
 * Các trọng số là giá trị khởi điểm, chưa hiệu chỉnh bằng dữ liệu thật.
 */
import type { InterestItem, StageId } from "../personalization/types"
import { foldText } from "./normalize"
import { stemmedTokens } from "./rank"
import type { RankedPaper } from "./types"

export type SignalKind = "project" | "writing" | "search" | "saved" | "interest" | "map" | "work"

export interface Signal {
  kind: SignalKind
  /** Câu truy vấn gửi tới các nguồn. */
  text: string
  /** Chữ hiện cho người dùng để giải thích vì sao gợi ý. */
  label: string
  weight: number
}

export interface ProjectSignal {
  id: string
  name: string
  keywords: string[]
  question?: string
  stage?: StageId
  updatedAt: Date | string
}

export interface RecommendInput {
  now?: Date
  currentProjectId?: string
  projects: ProjectSignal[]
  writings: { title: string; updatedAt: Date | string }[]
  searches: { query: string; createdAt: Date | string }[]
  saved: { title: string; createdAt: Date | string }[]
  interests: InterestItem[]
  maps: { topic: string; updatedAt: Date | string }[]
  works: { title: string; year?: number }[]
}

export interface Because {
  kind: SignalKind
  label: string
}

export type Recommended = RankedPaper & { because: Because }

const DAY_MS = 86_400_000
export const SEARCH_WINDOW_DAYS = 60
const SEARCH_HALF_LIFE_DAYS = 14
export const ACTIVE_WINDOW_DAYS = 180
const WORK_WINDOW_YEARS = 5
const MAX_QUERY_WORDS = 14
const MAX_PER_KIND = 2

const PLACEHOLDERS = new Set(["test", "testing", "thu", "demo", "abc", "abcd", "asdf", "qwerty", "new project", "untitled", "untitled document", "du an moi", "bai viet moi", "bai chua dat ten", "chua dat ten", "khong ten"])
/** Tên của bài mẫu/khung soạn thảo, không phải chủ đề của người dùng. */
const TEMPLATE_TITLE = /^bai mau\b|\(khung\)$/

/** Loại chữ gõ bừa («fdsfsdf»), tên giữ chỗ và chuỗi không có nghĩa. */
export function isMeaningfulTopic(text: string): boolean {
  const raw = text.replace(/\s+/g, " ").trim()
  if (/^[A-Z][A-Z0-9-]{1,5}$/.test(raw)) return true
  const folded = foldText(raw)
  if (folded.length < 4 || PLACEHOLDERS.has(folded) || TEMPLATE_TITLE.test(folded)) return false
  // Từ có nghĩa dài từ 3 chữ trở lên gần như luôn có nguyên âm.
  return folded.split(/[^a-z]+/).some((w) => w.length >= 3 && /[aeiouy]/.test(w))
}

/** Cụm mở đầu chung chung của đề tài/câu hỏi tiếng Việt và Anh: bỏ đi để truy vấn đi thẳng vào chủ đề. */
const LEADS = /^(nghiên cứu|đề tài|đánh giá|phân tích|khảo sát|tìm hiểu|ảnh hưởng của|tác động của|vai trò của|các yếu tố ảnh hưởng đến|yếu tố ảnh hưởng đến|a study (of|on)|an? analysis of|the (effect|impact|role) of|exploring|investigating)\s+/i

export function condense(text: string): string {
  let s = text.normalize("NFC").replace(/[«»"“”?!:()[\]]/g, " ").replace(/\s+/g, " ").trim()
  for (let prev = ""; prev !== s; ) {
    prev = s
    s = s.replace(LEADS, "")
  }
  return s.split(" ").slice(0, MAX_QUERY_WORDS).join(" ")
}

const ageDays = (when: Date | string, now: Date): number => Math.max(0, (now.getTime() - new Date(when).getTime()) / DAY_MS)

export function buildSignals(input: RecommendInput): Signal[] {
  const now = input.now ?? new Date()
  const byText = new Map<string, Signal>()
  const add = (kind: SignalKind, text: string, label: string, weight: number) => {
    const q = condense(text)
    if (!isMeaningfulTopic(q)) return
    const key = foldText(q)
    const old = byText.get(key)
    if (!old || weight > old.weight) byText.set(key, { kind, text: q, label: label.slice(0, 120), weight })
  }

  for (const p of input.projects) {
    const current = p.id === input.currentProjectId
    if (!current && ageDays(p.updatedAt, now) > ACTIVE_WINDOW_DAYS) continue
    const keywords = p.keywords.filter(isMeaningfulTopic).slice(0, 3)
    const text = keywords.length ? keywords.join(" ") : p.question && isMeaningfulTopic(p.question) ? p.question : p.name
    const publishing = p.stage === "write" || p.stage === "publish"
    add("project", text, p.name || text, current ? 1.3 : publishing ? 0.85 : 0.65)
  }

  for (const w of input.writings) {
    const age = ageDays(w.updatedAt, now)
    if (age <= ACTIVE_WINDOW_DAYS) add("writing", w.title, w.title, age <= 30 ? 0.9 : 0.7)
  }

  const searches = new Map<string, { query: string; age: number; times: number }>()
  for (const s of input.searches) {
    const age = ageDays(s.createdAt, now)
    if (age > SEARCH_WINDOW_DAYS) continue
    const key = foldText(s.query)
    const old = searches.get(key)
    if (old) {
      old.times++
      old.age = Math.min(old.age, age)
    } else searches.set(key, { query: s.query, age, times: 1 })
  }
  for (const s of searches.values()) {
    add("search", s.query, s.query, 0.35 + 0.6 * 0.5 ** (s.age / SEARCH_HALF_LIFE_DAYS) + Math.min(0.2, 0.1 * (s.times - 1)))
  }

  for (const p of input.saved) {
    const age = ageDays(p.createdAt, now)
    if (age <= ACTIVE_WINDOW_DAYS) add("saved", p.title, p.title, 0.4 + 0.3 * 0.5 ** (age / 60))
  }
  // Sở thích suy luận chưa được xác nhận nhẹ hơn hẳn: đó là phỏng đoán từ chính hành vi ở trên.
  // Chủ đề tự khai nặng theo mức độ quan tâm người dùng đặt (trọng số 0,3 / 0,8 / 1).
  for (const i of input.interests) add("interest", i.label, i.label, i.source === "declared" ? 0.15 + 0.7 * Math.max(0, Math.min(1, i.weight)) : 0.35)
  for (const m of input.maps) {
    if (ageDays(m.updatedAt, now) <= ACTIVE_WINDOW_DAYS) add("map", m.topic, m.topic, 0.5)
  }
  for (const w of input.works) {
    const age = w.year ? now.getFullYear() - w.year : WORK_WINDOW_YEARS
    if (age <= WORK_WINDOW_YEARS) add("work", w.title, w.title, 0.45 - 0.03 * Math.max(0, age))
  }

  return [...byText.values()].sort((a, b) => b.weight - a.weight)
}

function overlap(a: string, b: string): number {
  const x = new Set(stemmedTokens(a))
  const y = new Set(stemmedTokens(b))
  if (!x.size || !y.size) return 0
  let both = 0
  for (const t of x) if (y.has(t)) both++
  return both / Math.min(x.size, y.size)
}

export function pickQueries(signals: Signal[], max = 4): Signal[] {
  const out: Signal[] = []
  for (const s of signals) {
    if (out.length >= max) break
    if (out.filter((x) => x.kind === s.kind).length >= MAX_PER_KIND) continue
    if (out.some((x) => overlap(x.text, s.text) >= 0.75)) continue
    out.push(s)
  }
  return out
}

/** Bài có thật sự nói về truy vấn không: đủ số từ của truy vấn xuất hiện trong tiêu đề + tóm tắt. */
export function matchesTopic(paper: RankedPaper, query: string): boolean {
  const wanted = [...new Set(stemmedTokens(query))]
  if (!wanted.length) return false
  const have = new Set(stemmedTokens(`${paper.title} ${paper.abstract ?? ""}`))
  const need = wanted.length === 1 ? 1 : Math.max(2, Math.ceil(wanted.length * 0.35))
  return wanted.filter((t) => have.has(t)).length >= need
}

export function mergeRecommendations(
  results: { signal: Signal; translated?: string; items: RankedPaper[] }[],
  exclude: { keys?: string[]; titles?: string[] },
  limit = 10
): Recommended[] {
  const keys = new Set(exclude.keys ?? [])
  const titles = new Set((exclude.titles ?? []).map(foldText))
  const queues = [...results]
    .sort((a, b) => b.signal.weight - a.signal.weight)
    .map(({ signal, translated, items }) => ({
      signal,
      items: items.filter((p) => matchesTopic(p, signal.text) || (!!translated && matchesTopic(p, translated))).sort((a, b) => b.score - a.score),
    }))
  const out: Recommended[] = []
  while (out.length < limit && queues.some((q) => q.items.length)) {
    for (const q of queues) {
      if (out.length >= limit) break
      let next = q.items.shift()
      while (next && (keys.has(next.key) || titles.has(foldText(next.title)))) next = q.items.shift()
      if (!next) continue
      keys.add(next.key)
      titles.add(foldText(next.title))
      out.push({ ...next, because: { kind: q.signal.kind, label: q.signal.label } })
    }
  }
  return out
}
