/**
 * Suy luận sở thích nghiên cứu từ hành vi (hàm THUẦN, không đụng DB).
 *
 * Nguồn tín hiệu: sự kiện (search, paper_view/open/download, paper_feedback 👍), bài đã lưu, từ khoá dự án,
 * sở thích tự khai. Mỗi tín hiệu có trọng số và phân rã theo thời gian (bán rã mặc định 30 ngày).
 *
 * Cách làm (đơn giản, có chủ ý — đây là SUY LUẬN CÓ THỂ SAI, giao diện luôn cho người dùng xác nhận/bỏ):
 *  - Tách từ: chữ/số Unicode; từ dừng (Việt + Anh) và từ học thuật chung chung đóng vai trò dấu ngắt cụm.
 *  - Ứng viên chủ đề: tiếng Anh lấy cụm 2 từ liên tiếp + từ đơn (chỉ chữ a-z, ≥ 5 ký tự).
 *    Tiếng Việt viết rời từng âm tiết nên lấy mọi cụm 2..12 âm tiết liền nhau; cụm nào chỉ xuất hiện bên trong
 *    một cụm dài hơn thì là mảnh của cụm đó và bị bỏ («dục đại» trong «giáo dục đại học»).
 *  - Khoá chuẩn hoá: bỏ dấu, chữ thường, bỏ s số nhiều tiếng Anh đơn giản → gộp biến thể; nhãn giữ dạng gốc (có dấu).
 *  - Chủ đề suy luận phải đến từ ≥ 2 nguồn khác nhau: hai lượt tìm, hoặc hai bài (xem, mở, đọc, lưu cùng một bài chỉ là một) (hoặc đến từ từ khoá dự án/tự khai) mới được đề xuất,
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
const MAX_VI_PHRASE = 12
/** Âm tiết tiếng Việt viết không dấu: phụ âm đầu (nếu có) + 1–3 nguyên âm + phụ âm cuối (nếu có). */
const PLAIN_VI_SYLLABLE = /^(ngh|ng|nh|ch|gh|gi|kh|ph|qu|th|tr|[bcdghklmnpqrstvx])?[aeiouy]{1,3}(ch|ng|nh|c|m|n|p|t)?$/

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
  "via", "through", "across", "within", "without", "using", "use", "based", "towards", "toward", "about", "how", "what", "why", "when", "which", "who", "can",
  "do", "does", "not", "no", "new", "my", "our", "your", "their", "i", "we", "you", "they", "than", "then", "also",
  "paper", "papers", "study", "studies", "research", "review",
  "literature", "article", "articles", "find", "search", "show", "some", "any", "all", "more", "most", "such",
]
/** Cụm chung chung không nên làm chủ đề. */
const GENERIC_PHRASES = new Set(["nghien cuu", "bai bao", "tai lieu", "phan tich", "ung dung", "mo hinh", "phuong phap", "ket qua",
  "viet nam", "anh huong", "ho tro", "nhan to", "yeu to", "tac dong", "giai phap", "thuc trang", "danh gia", "de xuat"])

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

/** Đoạn chữ có dấu, hoặc toàn âm tiết kiểu Việt gõ không dấu. */
function looksVietnamese(run: string[]): boolean {
  return run.some((t) => /[^a-z0-9]/.test(t)) || run.every((t) => PLAIN_VI_SYLLABLE.test(t))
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
    .filter((t) => (t.length >= 2 || /[^a-z0-9]|y/.test(t)) && !/^\d+$/.test(t))
}

export interface Phrase {
  key: string
  label: string
  /** Số từ (tiếng Việt: số âm tiết) trong cụm. */
  n: number
  /** Cụm lấy từ đoạn tiếng Việt. */
  vi: boolean
}

/** Rút các cụm ứng viên từ một đoạn văn (xem đầu file). Một cụm chỉ xuất hiện một lần/đoạn. */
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
  const add = (key: string, label: string, n: number, vi: boolean) => {
    if (!key || GENERIC_PHRASES.has(key) || seen.has(key)) return
    seen.set(key, { key, label: label.slice(0, MAX_LABEL), n, vi })
  }
  for (const run of runs) {
    const vi = looksVietnamese(run)
    const longest = vi ? MAX_VI_PHRASE : 2
    for (let i = 0; i < run.length; i++) {
      const w = run[i]
      // Trong đoạn tiếng Việt, âm tiết không dấu («doanh», «chuyen») chỉ là mảnh của một từ.
      if (isAsciiWord(w) && w.length >= MIN_UNIGRAM_LEN && !(vi && PLAIN_VI_SYLLABLE.test(w))) add(normalizeTopicKey(w), w, 1, vi)
      for (let n = 2; n <= longest && i + n <= run.length; n++) {
        const label = run.slice(i, i + n).join(" ")
        add(normalizeTopicKey(label), label, n, vi)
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
  /** Nguồn khác nhau đã nhắc cụm này: mỗi lượt tìm là một, mỗi bài (dù xem, mở, lưu nhiều lần) là một. */
  sources: Set<string>
  /** Các bài đã xem, mở, tải có cụm này. */
  viewed: Set<string>
  signals: number
  n: number
  vi: boolean
  /** Số đoạn văn (câu tìm, tiêu đề) có chứa cụm. */
  texts: number
  buckets: Map<string, number>
  fromStrong: boolean
  declared: boolean
}

/**
 * Khoá các cụm tiếng Việt chỉ xuất hiện bên trong một cụm dài hơn. Chỉ cần so với cụm dài hơn đúng một âm tiết:
 * cụm ngắn hơn luôn có mặt ở ít nhất những đoạn của cụm dài, nên quan hệ này bắc cầu.
 */
function fragmentKeys(acc: Map<string, Acc>): Set<string> {
  const out = new Set<string>()
  for (const a of acc.values()) {
    if (!a.vi || a.n < 3) continue
    const words = a.key.split(" ")
    for (const key of [words.slice(0, -1).join(" "), words.slice(1).join(" ")]) {
      const part = acc.get(key)
      if (part && part.texts === a.texts) out.add(key)
    }
  }
  return out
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
      a = { key, label, labelCount: new Map(), score: 0, sources: new Set(), viewed: new Set(), signals: 0, n, vi: false, texts: 0, buckets: new Map(), fromStrong: false, declared: false }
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

  let searchSeq = 0
  const feedText = (text: string, weight: number, ts: number, bucket: string) => {
    if (!text.trim()) return
    const age = Number.isFinite(ts) ? Math.max(0, (now - ts) / 86_400_000) : 0
    const w = weight * decay(age, half)
    const source = bucket.startsWith("search:") ? `search#${searchSeq++}` : `doc:${normalizeTopicKey(text)}`
    for (const p of extractPhrases(text)) {
      const a = get(p.key, p.label, p.n)
      a.vi ||= p.vi
      a.texts += 1
      a.sources.add(source)
      if (bucket === "view" || bucket === "open" || bucket === "download") a.viewed.add(source)
      bump(a, w, bucket)
    }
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
  // Tính mảnh trước khi bỏ khoá bị chặn: đã bỏ cả cụm thì mảnh của nó cũng không được mọc lại.
  const fragments = fragmentKeys(acc)
  const kept: Acc[] = []
  for (const a of acc.values()) {
    if (blocked.has(a.key)) continue
    if (!a.declared && !a.fromStrong && fragments.has(a.key)) continue
    if (!a.declared && !a.fromStrong && a.sources.size < MIN_OCCURRENCES) continue
    kept.push(a)
  }
  // Từ đơn bị cụm chứa nó "nuốt" khi cụm xuất hiện gần bằng.
  const inPhrase = new Map<string, number>() // từ → số tín hiệu lớn nhất của một cụm chứa nó
  for (const b of kept) {
    if (b.n < 2) continue
    for (const w of b.key.split(" ")) inPhrase.set(w, Math.max(inPhrase.get(w) ?? 0, b.signals))
  }
  const final = kept.filter((a) => {
    if (a.n !== 1 || a.declared || a.fromStrong) return true
    return !((inPhrase.get(a.key) ?? 0) >= a.signals * 0.8)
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
  if (a.viewed.size) ev.push(`đã xem/mở ${a.viewed.size} bài liên quan`)
  if (b.get("like")) ev.push(`đã thích ${b.get("like")} kết quả liên quan`)
  if (b.get("keyword")) ev.push("có trong từ khoá dự án của bạn")
  if (b.get("declared")) ev.push("bạn tự khai")
  return ev.slice(0, 5)
}

/** Ghép tối đa N khoá chủ đề cho prompt/ngữ cảnh: tiện ích nhỏ cho nơi dùng. */
export function topLabels(items: InferredInterest[], n: number): string[] {
  return items.slice(0, n).map((i) => i.label)
}
