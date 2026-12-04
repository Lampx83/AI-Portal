/**
 * Suy luận sở thích nghiên cứu từ hành vi (hàm THUẦN, không đụng DB).
 *
 * Nguồn tín hiệu: sự kiện (search, paper_view/open/download, paper_feedback 👍), bài đã lưu, từ khoá dự án,
 * sở thích tự khai. Mỗi tín hiệu có trọng số và phân rã theo thời gian (bán rã mặc định 30 ngày).
 *
 * Cách làm (đơn giản, có chủ ý — đây là SUY LUẬN CÓ THỂ SAI, giao diện luôn cho người dùng xác nhận/bỏ):
 *  - Tách từ: chữ/số Unicode; từ dừng (Việt + Anh) và từ học thuật chung chung đóng vai trò dấu ngắt cụm.
 *  - Ứng viên chủ đề: cụm 2 từ liên tiếp (cả tiếng Việt lẫn Anh) + từ đơn tiếng Anh (chỉ chữ a-z, ≥ 5 ký tự).
 *    Tiếng Việt chỉ lấy cụm ≥ 2 âm tiết vì âm tiết đơn quá nhiễu.
 *  - Khoá chuẩn hoá: bỏ dấu, chữ thường, bỏ s số nhiều tiếng Anh đơn giản → gộp biến thể; nhãn giữ dạng gốc (có dấu).
 *  - Chủ đề suy luận phải xuất hiện ở ≥ 2 tín hiệu khác nhau (hoặc đến từ từ khoá dự án/tự khai) mới được đề xuất,
 *    để một lần tìm lẻ không sinh ra cả chục «sở thích».
 *  - Trọng số 0..1 = điểm/(điểm+3) (bão hoà); tự khai ≥ 0,9.
 */

export interface InferEvent {
  type: string
  payload?: Record<string, unknown> | null
  createdAt: Date | string | number
}

export interface InferSavedPaper {
  title: string
  tags?: string[]
  createdAt: Date | string | number
}

export interface InferInput {
  now?: Date
  events?: InferEvent[]
  savedPapers?: InferSavedPaper[]
  projectKeywords?: string[]
  /** Chủ đề người dùng tự khai (nhãn). */
  declared?: string[]
  /** Khoá chủ đề không được đề xuất lại (người dùng đã bỏ). */
  blockedKeys?: Iterable<string>
  /** Số chủ đề tối đa trả về (mặc định 20). */
  limit?: number
  halfLifeDays?: number
}

export interface InferredInterest {
  key: string
  label: string
  /** 0..1 */
  weight: number
  source: "declared" | "inferred"
  /** Bằng chứng ngắn tiếng Việt: «tìm kiếm "..." 3 lần». */
  evidence: string[]
}

export const DEFAULT_HALF_LIFE_DAYS = 30
export const DEFAULT_LIMIT = 20
const MIN_OCCURRENCES = 2
const MIN_UNIGRAM_LEN = 5
const MAX_LABEL = 80

const VI_STOP = [
  "và", "của", "là", "các", "những", "một", "trong", "cho", "với", "về", "được", "có", "không", "để", "khi", "theo",
  "từ", "này", "đó", "tại", "như", "hay", "hoặc", "đến", "ở", "bằng", "cũng", "rất", "đã", "sẽ", "đang", "tôi", "em",
  "anh", "chị", "nào", "gì", "thì", "mà", "nên", "vì", "do", "bị", "ra", "vào", "lên", "xuống", "trên", "dưới", "sau",
  "trước", "giữa", "qua", "đối", "với", "hơn", "nhất", "mỗi", "mọi", "tất", "cả", "còn", "lại", "nếu", "thế", "sao",
  "bài", "tìm", "kiếm", "xem", "cần", "muốn", "giúp", "làm", "hãy", "vui", "lòng",
]
const EN_STOP = [
  "a", "an", "the", "of", "and", "or", "in", "on", "for", "to", "with", "by", "from", "at", "as", "is", "are", "was",
  "were", "be", "been", "it", "its", "this", "that", "these", "those", "into", "over", "under", "between", "among",
  "via", "using", "use", "based", "towards", "toward", "about", "how", "what", "why", "when", "which", "who", "can",
  "do", "does", "not", "no", "new", "my", "our", "your", "their", "i", "we", "you", "they", "than", "then", "also",
  "paper", "papers", "study", "studies", "research", "review",
  "literature", "article", "articles", "find", "search", "show", "some", "any", "all", "more", "most", "such",
]
/** Cụm chung chung không nên làm chủ đề. */
const GENERIC_PHRASES = new Set(["nghien cuu", "bai bao", "tai lieu", "phan tich", "ung dung", "mo hinh", "phuong phap", "ket qua"])

function stripDiacritics(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
}

const STOP_FULL = new Set([...VI_STOP, ...EN_STOP])
const STOP_ASCII = new Set([...VI_STOP, ...EN_STOP].map((w) => stripDiacritics(w)))

function isStop(token: string): boolean {
  if (STOP_FULL.has(token)) return true
  // Người dùng gõ không dấu («cua», «va»): so khớp bản bỏ dấu nhưng chỉ với từ đã không dấu sẵn.
  return /^[a-z]+$/.test(token) && STOP_ASCII.has(token) && token.length >= 2
}

/** Từ ASCII (a-z) tiếng Anh gần đúng: dùng để cho phép từ đơn. */
function isAsciiWord(t: string): boolean {
  return /^[a-z]+$/.test(t)
}

function stemEn(w: string): string {
  if (!/^[a-z]+$/.test(w) || w.length <= 4) return w
  if (w.endsWith("ies")) return w.slice(0, -3) + "y"
  if (w.endsWith("ss") || w.endsWith("us") || w.endsWith("is") || w.endsWith("ics")) return w
  if (w.endsWith("s")) return w.slice(0, -1)
  return w
}

/** Khoá chuẩn hoá của một cụm: bỏ dấu, chữ thường, bỏ ký tự lạ, bỏ s số nhiều tiếng Anh, gộp khoảng trắng. */
export function normalizeTopicKey(s: string): string {
  const words = stripDiacritics(String(s ?? "").toLowerCase())
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map(stemEn)
  return words.join(" ").slice(0, 120)
}

/** Tách token (chữ thường, giữ dấu). Bỏ số thuần. */
export function tokenize(text: string): string[] {
  return String(text ?? "")
    .toLowerCase()
    .normalize("NFC")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t.length >= 2 && !/^\d+$/.test(t))
}

export interface Phrase {
  key: string
  label: string
  /** Số từ trong cụm (1 hoặc 2). */
  n: number
}

/** Rút các cụm ứng viên (từ đơn tiếng Anh + cụm 2 từ liên tiếp) từ một đoạn văn. Một cụm chỉ xuất hiện một lần/đoạn. */
export function extractPhrases(text: string): Phrase[] {
  const tokens = tokenize(text)
  const runs: string[][] = []
  let cur: string[] = []
  for (const t of tokens) {
    if (isStop(t)) {
      if (cur.length) runs.push(cur)
      cur = []
    } else cur.push(t)
  }
  if (cur.length) runs.push(cur)

  const seen = new Map<string, Phrase>()
  const add = (key: string, label: string, n: number) => {
    if (!key || GENERIC_PHRASES.has(key) || seen.has(key)) return
    seen.set(key, { key, label: label.slice(0, MAX_LABEL), n })
  }
  for (const run of runs) {
    for (let i = 0; i < run.length; i++) {
      const w = run[i]
      if (isAsciiWord(w) && w.length >= MIN_UNIGRAM_LEN) add(normalizeTopicKey(w), w, 1)
      if (i + 1 < run.length) {
        const label = `${w} ${run[i + 1]}`
        add(normalizeTopicKey(label), label, 2)
      }
    }
  }
  return [...seen.values()]
}

function toMs(v: Date | string | number): number {
  const t = v instanceof Date ? v.getTime() : typeof v === "number" ? v : Date.parse(String(v))
  return Number.isFinite(t) ? t : NaN
}

function decay(ageDays: number, halfLifeDays: number): number {
  if (!(ageDays > 0)) return 1
  return Math.pow(0.5, ageDays / halfLifeDays)
}

function str(v: unknown): string {
  return typeof v === "string" ? v : ""
}

interface Acc {
  key: string
  label: string
  labelCount: Map<string, number>
  score: number
  signals: number
  n: number
  buckets: Map<string, number>
  fromStrong: boolean
  declared: boolean
}

function round2(n: number): number {
  return Math.round(n * 100) / 100
}

/** Suy luận danh sách chủ đề có trọng số, sắp giảm dần theo trọng số. */
export function inferInterests(input: InferInput): InferredInterest[] {
  const now = (input.now ?? new Date()).getTime()
  const half = input.halfLifeDays && input.halfLifeDays > 0 ? input.halfLifeDays : DEFAULT_HALF_LIFE_DAYS
  const limit = Math.max(1, Math.min(100, input.limit ?? DEFAULT_LIMIT))
  const blocked = new Set<string>()
  for (const k of input.blockedKeys ?? []) blocked.add(k)

  const acc = new Map<string, Acc>()
  const get = (key: string, label: string, n: number): Acc => {
    let a = acc.get(key)
    if (!a) {
      a = { key, label, labelCount: new Map(), score: 0, signals: 0, n, buckets: new Map(), fromStrong: false, declared: false }
      acc.set(key, a)
    }
    a.labelCount.set(label, (a.labelCount.get(label) ?? 0) + 1)
    return a
  }
  const bump = (a: Acc, w: number, bucket: string) => {
    a.score += w
    a.signals += 1
    a.buckets.set(bucket, (a.buckets.get(bucket) ?? 0) + 1)
  }

  const feedText = (text: string, weight: number, ts: number, bucket: string) => {
    if (!text.trim()) return
    const age = Number.isFinite(ts) ? Math.max(0, (now - ts) / 86_400_000) : 0
    const w = weight * decay(age, half)
    for (const p of extractPhrases(text)) bump(get(p.key, p.label, p.n), w, bucket)
  }

  // 1) Sự kiện
  for (const e of input.events ?? []) {
    const p = (e.payload ?? {}) as Record<string, unknown>
    const ts = toMs(e.createdAt)
    switch (e.type) {
      case "search": {
        const q = str(p.query).trim().slice(0, 300)
        feedText(q, 1.0, ts, `search:${q.toLowerCase().replace(/\s+/g, " ")}`)
        break
      }
      case "paper_view":
        feedText(str(p.title), 0.6, ts, "view")
        break
      case "read_time":
        // Lướt qua không nói lên gì; đọc đủ lâu mới tính.
        if (Number(p.seconds) >= 15) feedText(str(p.title), 0.7, ts, "read")
        break
      case "paper_open":
        feedText(str(p.title), 0.8, ts, "open")
        break
      case "paper_download":
        feedText(str(p.title), 1.0, ts, "download")
        break
      case "paper_feedback":
        // Chỉ 👍 là tín hiệu quan tâm; 👎 một bài không có nghĩa là không quan tâm chủ đề.
        if (Number(p.value) > 0) feedText(str(p.title) || str(p.query), 1.5, ts, "like")
        break
      default:
        break
    }
  }

  // 2) Bài đã lưu (tín hiệu mạnh: dùng tiêu đề + thẻ)
  for (const s of input.savedPapers ?? []) {
    const ts = toMs(s.createdAt)
    feedText(str(s.title), 2.0, ts, "save")
    for (const tag of s.tags ?? []) {
      const key = normalizeTopicKey(str(tag))
      if (!key || GENERIC_PHRASES.has(key)) continue
      const age = Number.isFinite(ts) ? Math.max(0, (now - ts) / 86_400_000) : 0
      const a = get(key, str(tag).trim().slice(0, MAX_LABEL), key.split(" ").length)
      bump(a, 2.0 * decay(age, half), "tag")
      a.fromStrong = true
    }
  }

  // 3) Từ khoá dự án: cụm nguyên văn, không phân rã (đang theo đuổi)
  for (const kw of input.projectKeywords ?? []) {
    const label = str(kw).trim().slice(0, MAX_LABEL)
    const key = normalizeTopicKey(label)
    if (!key || GENERIC_PHRASES.has(key)) continue
    const a = get(key, label, key.split(" ").length)
    bump(a, 2.0, "keyword")
    a.fromStrong = true
  }

  // 4) Tự khai
  for (const d of input.declared ?? []) {
    const label = str(d).trim().slice(0, MAX_LABEL)
    const key = normalizeTopicKey(label)
    if (!key) continue
    const a = get(key, label, key.split(" ").length)
    bump(a, 3.0, "declared")
    a.declared = true
    a.fromStrong = true
  }

  // Lọc + chọn
  const kept: Acc[] = []
  for (const a of acc.values()) {
    if (blocked.has(a.key)) continue
    if (!a.declared && !a.fromStrong && a.signals < MIN_OCCURRENCES) continue
    kept.push(a)
  }
  // Từ đơn bị cụm 2 từ chứa nó "nuốt" khi cụm xuất hiện gần bằng.
  const bigrams = kept.filter((a) => a.n === 2)
  const final = kept.filter((a) => {
    if (a.n !== 1 || a.declared || a.fromStrong) return true
    return !bigrams.some((b) => b.key.split(" ").includes(a.key) && b.signals >= a.signals * 0.8)
  })

  const out: InferredInterest[] = final.map((a) => {
    const label = [...a.labelCount.entries()].sort((x, y) => y[1] - x[1] || x[0].length - y[0].length)[0][0]
    let weight = a.score / (a.score + 3)
    if (a.declared) weight = Math.max(weight, 0.9)
    return {
      key: a.key,
      label,
      weight: round2(Math.min(1, weight)),
      source: a.declared ? "declared" : "inferred",
      evidence: buildEvidence(a),
    }
  })
  out.sort((x, y) => y.weight - x.weight || x.key.localeCompare(y.key))
  return out.slice(0, limit)
}

function buildEvidence(a: Acc): string[] {
  const ev: string[] = []
  const searches = [...a.buckets.entries()].filter(([k]) => k.startsWith("search:")).sort((x, y) => y[1] - x[1])
  for (const [k, n] of searches.slice(0, 2)) ev.push(`tìm kiếm «${k.slice(7)}» ${n} lần`)
  const b = a.buckets
  if (b.get("save")) ev.push(`đã lưu ${b.get("save")} bài có chủ đề này`)
  if (b.get("tag")) ev.push(`nằm trong thẻ của ${b.get("tag")} bài đã lưu`)
  const views = (b.get("view") ?? 0) + (b.get("open") ?? 0) + (b.get("download") ?? 0)
  if (views) ev.push(`đã xem/mở ${views} bài liên quan`)
  if (b.get("like")) ev.push(`đã thích ${b.get("like")} kết quả liên quan`)
  if (b.get("keyword")) ev.push("có trong từ khoá dự án của bạn")
  if (b.get("declared")) ev.push("bạn tự khai")
  return ev.slice(0, 5)
}

/** Ghép tối đa N khoá chủ đề cho prompt/ngữ cảnh: tiện ích nhỏ cho nơi dùng. */
export function topLabels(items: InferredInterest[], n: number): string[] {
  return items.slice(0, n).map((i) => i.label)
}
