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

export const SIGNAL_KINDS = ["project", "writing", "search", "saved", "interest", "map", "work"] as const
export type SignalKind = (typeof SIGNAL_KINDS)[number]

export interface Signal {
  kind: SignalKind
  /** Câu truy vấn gửi tới các nguồn. */
  text: string
  /** Chữ hiện cho người dùng để giải thích vì sao gợi ý. */
  label: string
  weight: number
  /** Nguồn gốc: mã dự án, còn lại là câu chữ đã chuẩn hoá. Dùng để mở đúng chỗ sửa và để tắt. */
  ref: string
  /** Người dùng ghim: luôn được dùng và được ưu tiên. */
  pinned?: boolean
  /** Dự án có câu hỏi nghiên cứu, hoặc câu tìm nằm trong chủ đề dự án đó: mô tả dự án để loại bài lạc bối cảnh (project-filter.ts). */
  context?: string
  /** Câu tìm ghép hai mục ghim: bài phải nói về cả hai. */
  parts?: [Signal, Signal]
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
  /** Mã nguồn («loại:ref») người dùng không muốn dùng để gợi ý. */
  muted?: string[]
  /** Mã nguồn người dùng đã ghim. */
  pinned?: string[]
}

export interface Because {
  kind: SignalKind
  ref: string
  label: string
  /** Mục ghim thứ hai, khi bài nói về cả hai mục. */
  with?: Because
}

export type Recommended = RankedPaper & { because: Because; match?: Match }

const DAY_MS = 86_400_000
export const SEARCH_WINDOW_DAYS = 60
const SEARCH_HALF_LIFE_DAYS = 14
export const ACTIVE_WINDOW_DAYS = 180
const WORK_WINDOW_YEARS = 5
const MAX_QUERY_WORDS = 14
const MAX_PER_KIND = 2
export const MAX_PINNED = 2
/** Cộng vào trọng số của nguồn ghim, đủ để đứng trên mọi nguồn không ghim. */
const PIN_BOOST = 1
/** Số bài tối đa nói về cả hai mục ghim, để còn chỗ cho bài riêng từng mục. */
const MAX_COMBINED = 6
const PART_WORDS = 7
/** Hai câu trùng chữ từ mức này coi là một chủ đề. */
const SAME_TOPIC = 0.75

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

/** Mã các lượt tìm đã tạo ra tín hiệu có mã `ref`, để người dùng xoá khỏi lịch sử. */
export function matchingSearchIds(rows: { id: unknown; query: unknown }[], ref: string): string[] {
  if (!ref) return []
  return rows.filter((r) => typeof r.query === "string" && foldText(condense(r.query)) === ref).map((r) => String(r.id))
}

export function buildSignals(input: RecommendInput): Signal[] {
  const now = input.now ?? new Date()
  const byText = new Map<string, Signal>()
  const muted = new Set(input.muted ?? [])
  const pinned = new Set(input.pinned ?? [])
  const add = (kind: SignalKind, text: string, label: string, weight: number, ref?: string, context?: string) => {
    const q = condense(text)
    if (!isMeaningfulTopic(q)) return
    const key = foldText(q)
    if (muted.has(`${kind}:${ref ?? key}`)) return
    const old = byText.get(key)
    const isPinned = pinned.has(`${kind}:${ref ?? key}`)
    const total = weight + (isPinned ? PIN_BOOST : 0)
    if (!old || total > old.weight)
      byText.set(key, { kind, ref: ref ?? key, text: q, label: label.slice(0, 120), weight: total, ...(isPinned ? { pinned: true } : {}), ...(context ? { context } : {}) })
  }

  for (const p of input.projects) {
    const current = p.id === input.currentProjectId
    if (!current && ageDays(p.updatedAt, now) > ACTIVE_WINDOW_DAYS) continue
    const keywords = p.keywords.filter(isMeaningfulTopic).slice(0, 3)
    const text = keywords.length ? keywords.join(" ") : p.question && isMeaningfulTopic(p.question) ? p.question : p.name
    const publishing = p.stage === "write" || p.stage === "publish"
    const context = p.question && isMeaningfulTopic(p.question) ? [p.name, p.keywords.join(", "), p.question].filter(Boolean).join(". ") : undefined
    add("project", text, p.name || text, current ? 1.3 : publishing ? 0.85 : 0.65, p.id, context)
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

/**
 * Chủ đề tiếng Việt chỉ là mảnh của một chủ đề cụ thể hơn: «cá nhân» khi đã có «cá nhân hóa» khớp cả «nhà đầu tư cá nhân».
 * Tiêu đề bài viết, bài đã lưu dài và chứa đủ thứ nên không xét.
 */
function isFragment(s: Signal, signals: Signal[]): boolean {
  const part = syllables(s.text)
  if (!isVietnamese(s.text) || part.length > 2) return false
  return signals.some((x) => {
    if (x === s || !["project", "search", "interest"].includes(x.kind)) return false
    const whole = syllables(x.text)
    return whole.length > part.length && whole.length <= PART_WORDS && ` ${whole.join(" ")} `.includes(` ${part.join(" ")} `)
  })
}

/** Ghim hai mục thì còn một câu ghép cả hai (combinePinned), nên bớt một câu để không thêm lượt gọi nguồn ngoài. */
export function pickQueries(signals: Signal[], max = signals.filter((s) => s.pinned).length >= 2 ? 3 : 4): Signal[] {
  const out: Signal[] = []
  for (const s of signals) {
    if (out.length >= max) break
    if (!s.pinned && isFragment(s, signals)) continue
    if (!s.pinned && out.filter((x) => x.kind === s.kind).length >= MAX_PER_KIND) continue
    if (!s.pinned && out.some((x) => overlap(x.text, s.text) >= SAME_TOPIC)) continue
    out.push(s)
  }
  // Dự án đang làm luôn có một chỗ: nó nhẹ hơn tìm kiếm và sở thích nên nếu chỉ xét trọng số thì không bao giờ được dùng.
  const project = signals.find((s) => s.kind === "project")
  if (project && !out.some((x) => x.kind === "project")) out.splice(max - 1, 1, project)
  return out
}

/** Từ chỉ phương pháp, công nghệ nói chung: câu chỉ gồm các từ này («data driven», «AI») khớp bài ở mọi ngành. */
const GENERIC_WORDS = new Set(
  stemmedTokens("data driven based ai artificial intelligence system model analysis technology approach method framework application digital smart intelligent information dữ liệu công nghệ trí tuệ nhân tạo thông tin")
)

export function isGenericTopic(text: string): boolean {
  const words = stemmedTokens(text)
  return words.length > 0 && words.every((w) => GENERIC_WORDS.has(w))
}

/** Số năm đứng một mình không nói gì về chủ đề. */
const YEAR = /^(19|20)\d\d$/
const VIETNAMESE = /[ăâđêôơưàảãáạằẳẵắặầẩẫấậèẻẽéẹềểễếệìỉĩíịòỏõóọồổỗốộờởỡớợùủũúụừửữứựỳỷỹýỵ]/
const TONE_PLACEMENT: Record<string, string> = { oà: "òa", oả: "ỏa", oã: "õa", oá: "óa", oạ: "ọa", oè: "òe", oẻ: "ỏe", oẽ: "õe", oé: "óe", oẹ: "ọe", uỳ: "ùy", uỷ: "ủy", uỹ: "ũy", uý: "úy", uỵ: "ụy" }

const lower = (s: string) => s.normalize("NFC").toLowerCase()
const isVietnamese = (s: string) => VIETNAMESE.test(lower(s))
/** Âm tiết còn dấu; hai cách đặt dấu (hoá/hóa) đưa về một. */
const syllables = (s: string) =>
  lower(s)
    .replace(/o[àảãáạèẻẽéẹ]|u[ỳỷỹýỵ]/g, (m) => TONE_PLACEMENT[m] ?? m)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)

/**
 * Tiếng Việt viết rời từng âm tiết, bỏ dấu thì trùng bừa (phát/Phật): bài phải có một đoạn liền nhau của câu, đúng dấu.
 * Câu từ ba âm tiết thì đoạn đó phải dài ba: chỉ trùng một từ ghép («công nghệ» trong «Công nghệ thông tin») chưa phải cùng chủ đề.
 */
function sharesVietnamesePhrase(paper: RankedPaper, query: string): boolean {
  if (!isVietnamese(query)) return true
  const words = syllables(query).filter((w) => !YEAR.test(w))
  if (words.length < 2) return true
  const text = `${paper.title} ${paper.abstract ?? ""}`
  // Bài ghi không dấu thì đành so không dấu.
  const form = isVietnamese(text) ? (w: string) => w : foldText
  const hay = ` ${syllables(text).map(form).join(" ")} `
  const run = Math.min(3, words.length)
  return words.slice(run - 1).some((_, i) => hay.includes(` ${words.slice(i, i + run).map(form).join(" ")} `))
}

/** Bài có thật sự nói về truy vấn không: đủ số từ của truy vấn xuất hiện trong tiêu đề + tóm tắt. */
export function matchesTopic(paper: RankedPaper, query: string): boolean {
  const all = [...new Set(stemmedTokens(query))]
  const topical = all.filter((t) => !YEAR.test(t))
  const wanted = topical.length ? topical : all
  if (!wanted.length) return false
  const have = new Set(stemmedTokens(`${paper.title} ${paper.abstract ?? ""}`))
  const need = wanted.length === 1 ? 1 : Math.max(2, Math.ceil(wanted.length * 0.35))
  return wanted.filter((t) => have.has(t)).length >= need && sharesVietnamesePhrase(paper, query)
}

/** Từ chung chung thêm ở phép so chặt: «AI research» không đủ để coi là cùng chủ đề. */
const BROAD_WORDS = new Set([...GENERIC_WORDS, ...stemmedTokens("research study")])
/** personalization, personalised, personalize là một. */
const family = (stem: string) => stem.replace(/i[sz](ation|ed?|er|ing)$/, "iz")
const coreWords = (text: string) => {
  const all = [...new Set(stemmedTokens(text).filter((t) => !YEAR.test(t)).map(family))]
  const core = all.filter((t) => !BROAD_WORDS.has(t))
  return core.length ? core : all
}

/** So chặt hơn matchesTopic: chỉ tính từ nói lên chủ đề, bỏ từ chung chung. Dùng khi bài phải thuộc cả hai chủ đề. */
function matchesCore(paper: RankedPaper, query: string): boolean {
  if (isVietnamese(query)) return matchesTopic(paper, query)
  const wanted = coreWords(query)
  if (!wanted.length) return false
  const have = new Set(stemmedTokens(`${paper.title} ${paper.abstract ?? ""}`).map(family))
  const need = wanted.length === 1 ? 1 : Math.max(2, Math.ceil(wanted.length * 0.35))
  return wanted.filter((t) => have.has(t)).length >= need
}

export interface QueryResult {
  signal: Signal
  translated?: string
  items: RankedPaper[]
}

const sameSource = (a: Signal, b: Signal) => a.kind === b.kind && a.ref === b.ref

/** Câu tìm ghép hai mục ghim; null khi không đủ hai mục hoặc hai mục gần như trùng nhau. */
export function combinePinned(queries: Signal[]): Signal | null {
  const [a, b] = queries.filter((s) => s.pinned && !s.parts)
  if (!a || !b || overlap(a.text, b.text) >= SAME_TOPIC) return null
  const text = [a, b].map((s) => s.text.split(" ").slice(0, PART_WORDS).join(" ")).join(" ")
  return { kind: a.kind, ref: a.ref, label: a.label, text, weight: a.weight + b.weight, pinned: true, parts: [a, b] }
}

/** Bài nói về cả hai mục ghim cũng có thể nằm trong kết quả của từng mục: dồn về câu ghép, chỉ giữ bài thật sự khớp cả hai. */
export function poolCombined<T extends QueryResult>(results: T[]): T[] {
  return results.map((r) => {
    if (!r.signal.parts) return r
    const own = r.signal.parts.map((p) => results.find((x) => !x.signal.parts && sameSource(x.signal, p)))
    const seen = new Set<string>()
    const items = [r, ...own].flatMap((x) => x?.items ?? []).filter((p) => {
      if (seen.has(p.key)) return false
      seen.add(p.key)
      return r.signal.parts!.every((part, i) => matchesCore(p, part.text) || (!!own[i]?.translated && matchesCore(p, own[i]!.translated!)))
    })
    return { ...r, items }
  })
}

/**
 * Câu tìm ngắn nằm trọn trong chủ đề dự án («personalization» của dự án cá nhân hoá học tập) thì lọc theo bối cảnh dự án,
 * nếu không sẽ kéo về bài ngành khác (bán lẻ, du lịch).
 */
export function adoptProjectContext<T extends QueryResult>(results: T[]): T[] {
  const project = results.find((r) => r.signal.kind === "project" && r.signal.context && !r.signal.parts)
  if (!project) return results
  const topic = new Set(coreWords(`${project.signal.text} ${project.translated ?? ""} ${project.signal.context}`))
  return results.map((r) => {
    if (r.signal.context || r.signal.parts) return r
    const inside = [r.signal.text, r.translated ?? ""].some((t) => {
      const words = coreWords(t)
      return words.length > 0 && words.length <= 3 && words.every((w) => topic.has(w)) && sharesVietnamesePhrase({ title: project.signal.context } as RankedPaper, t)
    })
    return inside ? { ...r, signal: { ...r.signal, context: project.signal.context } } : r
  })
}

export interface Match {
  /** Cụm từ của truy vấn có trong bài, giữ nguyên cách viết; chỉ gộp thành cụm khi bài cũng viết liền như vậy. */
  terms: string[]
  inTitle: boolean
}

/** Giải thích một bài khớp truy vấn ở đâu: đúng những gì dùng để chọn bài, không suy diễn thêm. */
export function explainMatch(paper: RankedPaper, query: string): Match | undefined {
  const title = new Set(stemmedTokens(paper.title))
  const titleText = stemmedTokens(paper.title)
  const bodyText = stemmedTokens(paper.abstract ?? "")
  const have = new Set([...titleText, ...bodyText])
  const joined = [titleText, bodyText].map((t) => ` ${t.join(" ")} `)
  const adjacent = (words: string[]) => joined.some((t) => t.includes(` ${stemmedTokens(words.join(" ")).join(" ")} `))
  const terms: string[] = []
  let phrase: string[] = []
  const flush = () => {
    if (phrase.length) terms.push(phrase.join(" "))
    phrase = []
  }
  for (const word of query.split(/\s+/)) {
    const stems = stemmedTokens(word)
    if (stems.length && stems.every((t) => have.has(t))) {
      if (phrase.length && !adjacent([...phrase, word])) flush()
      phrase.push(word)
    } else flush()
  }
  flush()
  let found = [...new Set(terms)].filter((x) => !x.split(" ").every((w) => YEAR.test(w)))
  // Với tiếng Việt, âm tiết lẻ không nói gì khi đã có cụm.
  if (isVietnamese(query) && found.some((x) => x.includes(" "))) found = found.filter((x) => x.includes(" "))
  const unique = found.slice(0, 3)
  const inTitle = unique.some((x) => stemmedTokens(x).some((t) => title.has(t)))
  return unique.length ? { terms: unique, inTitle } : undefined
}

export function mergeRecommendations(
  results: QueryResult[],
  exclude: { keys?: string[]; titles?: string[] },
  limit = 10,
  /** Mọi chủ đề đang có của người dùng, kể cả chủ đề không được chọn làm truy vấn. */
  topics: string[] = []
): Recommended[] {
  const keys = new Set(exclude.keys ?? [])
  const titles = new Set((exclude.titles ?? []).map(foldText))
  // Câu chung chung thì bài phải dính thêm một chủ đề cụ thể của người dùng; không có chủ đề cụ thể nào thì giữ như cũ.
  const context = [...topics, ...results.map((r) => r.translated ?? "")].filter((t) => t && !isGenericTopic(t))
  const anchored = (p: RankedPaper, query: string) => !isGenericTopic(query) || !context.length || context.some((t) => matchesTopic(p, t))
  const queues = [...results]
    .sort((a, b) => b.signal.weight - a.signal.weight)
    .map(({ signal, translated, items }) => ({
      signal,
      translated,
      items: items
        // Câu ghép đã được lọc ở poolCombined.
        .filter((p) => signal.parts || p.nearMeaning || ((matchesTopic(p, signal.text) || (!!translated && matchesTopic(p, translated))) && anchored(p, signal.text)))
        // Có thứ tự theo nghĩa (semantic.ts) thì xếp theo đó, không thì theo điểm của máy tìm.
        .sort((a, b) => (b.meaningOrder ?? 0) - (a.meaningOrder ?? 0) || b.score - a.score),
    }))
  const out: Recommended[] = []
  // Bài khớp cả hai mục ghim trước, rồi bài của từng mục ghim; nguồn không ghim chỉ lấp chỗ còn trống.
  const phases = [
    { queues: queues.filter((q) => q.signal.parts), upTo: Math.min(limit, MAX_COMBINED) },
    { queues: queues.filter((q) => q.signal.pinned && !q.signal.parts), upTo: limit },
    { queues: queues.filter((q) => !q.signal.pinned), upTo: limit },
  ]
  for (const phase of phases) {
    while (out.length < phase.upTo && phase.queues.some((q) => q.items.length)) {
      for (const q of phase.queues) {
        if (out.length >= phase.upTo) break
        let next = q.items.shift()
        while (next && (keys.has(next.key) || titles.has(foldText(next.title)))) next = q.items.shift()
        if (!next) continue
        keys.add(next.key)
        titles.add(foldText(next.title))
        const match = explainMatch(next, q.signal.text) ?? (q.translated ? explainMatch(next, q.translated) : undefined)
        const second = q.signal.parts?.[1]
        const because: Because = { kind: q.signal.kind, ref: q.signal.ref, label: q.signal.label, ...(second ? { with: { kind: second.kind, ref: second.ref, label: second.label } } : {}) }
        out.push({ ...next, because, ...(match ? { match } : {}) })
      }
    }
  }
  return out
}

export interface MutedSignal {
  id: string
  label: string
}

const MAX_MUTED = 200

export function isSignalId(v: unknown): v is string {
  if (typeof v !== "string" || v.length > 500) return false
  const at = v.indexOf(":")
  return at > 0 && at < v.length - 1 && (SIGNAL_KINDS as readonly string[]).includes(v.slice(0, at))
}

/** Nguồn người dùng đã tắt, lưu ở settings_json.personalization.mutedSignals. */
export function mutedSignals(settings: unknown): MutedSignal[] {
  const list = (settings as { personalization?: { mutedSignals?: unknown } } | null)?.personalization?.mutedSignals
  if (!Array.isArray(list)) return []
  return list
    .filter((x): x is MutedSignal => !!x && isSignalId((x as MutedSignal).id) && typeof (x as MutedSignal).label === "string")
    .map((x) => ({ id: x.id, label: x.label }))
}

export function updateMuted(list: MutedSignal[], entry: MutedSignal, muted: boolean): MutedSignal[] {
  const rest = list.filter((x) => x.id !== entry.id)
  return muted ? [...rest, { id: entry.id, label: entry.label.slice(0, 120) }].slice(-MAX_MUTED) : rest
}

/** Nguồn đã ghim, lưu ở settings_json.personalization.pinnedSignals. */
export function pinnedSignals(settings: unknown): MutedSignal[] {
  const list = (settings as { personalization?: { pinnedSignals?: unknown } } | null)?.personalization?.pinnedSignals
  if (!Array.isArray(list)) return []
  return list
    .filter((x): x is MutedSignal => !!x && isSignalId((x as MutedSignal).id) && typeof (x as MutedSignal).label === "string")
    .map((x) => ({ id: x.id, label: x.label }))
    .slice(0, MAX_PINNED)
}

/** null = đã đủ số nguồn ghim. */
export function updatePinned(list: MutedSignal[], entry: MutedSignal, pinned: boolean): MutedSignal[] | null {
  const rest = list.filter((x) => x.id !== entry.id)
  if (!pinned) return rest
  return rest.length >= MAX_PINNED ? null : [...rest, { id: entry.id, label: entry.label.slice(0, 120) }]
}

export interface SignalRow {
  id: string
  kind: SignalKind
  ref: string
  label: string
  muted: boolean
  pinned: boolean
  /** Đang nằm trong số câu được dùng để gợi ý. */
  used: boolean
  /** Đã ghim nhưng không còn dữ liệu (mức dữ liệu đang tắt, hoặc lượt tìm quá cũ) nên không tạo gợi ý. */
  inactive?: boolean
}

/** Bảng «Nguồn gợi ý»: mọi nguồn đang có, kèm nguồn đã tắt để bật lại. */
export function listSignals(input: RecommendInput, muted: MutedSignal[], pinned: MutedSignal[] = []): SignalRow[] {
  const active = buildSignals({ ...input, muted: muted.map((m) => m.id), pinned: pinned.map((p) => p.id) })
  const used = new Set(pickQueries(active).map((s) => `${s.kind}:${s.ref}`))
  const rows: SignalRow[] = active.map((s) => {
    const id = `${s.kind}:${s.ref}`
    return { id, kind: s.kind, ref: s.ref, label: s.label, muted: false, pinned: !!s.pinned, used: used.has(id) }
  })
  for (const m of muted) {
    const at = m.id.indexOf(":")
    rows.push({ id: m.id, kind: m.id.slice(0, at) as SignalKind, ref: m.id.slice(at + 1), label: m.label, muted: true, pinned: false, used: false })
  }
  // Mục đã ghim mà không còn tín hiệu (lượt tìm quá cũ, mức dữ liệu đã tắt) vẫn hiện để bỏ ghim được.
  for (const p of pinned) {
    if (rows.some((r) => r.id === p.id)) continue
    const at = p.id.indexOf(":")
    rows.push({ id: p.id, kind: p.id.slice(0, at) as SignalKind, ref: p.id.slice(at + 1), label: p.label, muted: false, pinned: true, used: false, inactive: true })
  }
  return rows
}
