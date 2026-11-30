/**
 * Hàm thuần chuẩn hoá dữ liệu bài báo (DOI, tiêu đề, tác giả, HTML/JATS, chỉ mục đảo OpenAlex, phân loại loại bài).
 */
import type { LitType } from "./types"

/** Bỏ dấu tiếng Việt/Latin, chữ thường — dùng để so khớp/gộp (KHÔNG dùng để hiển thị). */
export function foldText(s: string): string {
  return (s || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase()
}

/** DOI chuẩn hoá: chữ thường, bỏ tiền tố URL/doi:. Trả undefined nếu không giống DOI (10.xxxx/yyy). */
export function normalizeDoi(v: unknown): string | undefined {
  if (typeof v !== "string") return undefined
  let s = v.trim().toLowerCase()
  s = s.replace(/^(?:https?:\/\/)?(?:dx\.)?doi\.org\//, "").replace(/^doi:\s*/, "")
  try {
    if (/%[0-9a-f]{2}/.test(s)) s = decodeURIComponent(s)
  } catch {
    /* giữ nguyên */
  }
  s = s.replace(/[\s.,;]+$/, "")
  return /^10\.\d{4,9}\/\S+$/.test(s) ? s : undefined
}

/** Tiêu đề chuẩn hoá để so khớp: bỏ dấu, bỏ ký tự không chữ-số, gộp khoảng trắng. */
export function normalizeTitle(t: string): string {
  return foldText(decodeEntities(stripTags(t || "")))
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " }

export function decodeEntities(s: string): string {
  return (s || "").replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, g: string) => {
    if (g[0] === "#") {
      const code = g[1].toLowerCase() === "x" ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10)
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m
    }
    return ENTITIES[g.toLowerCase()] ?? m
  })
}

/** Bỏ thẻ HTML/JATS (Crossref abstract dạng <jats:p>…) và giải mã thực thể; gộp khoảng trắng. */
export function stripTags(s: string): string {
  return decodeEntities((s || "").replace(/<\/?[a-zA-Z][^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim()
}

export function cleanText(v: unknown, max = 8000): string | undefined {
  if (typeof v !== "string") return undefined
  const s = stripTags(v)
  if (!s) return undefined
  return s.length > max ? s.slice(0, max) : s
}

/** OpenAlex trả abstract dạng chỉ mục đảo {từ: [vị trí…]} → ghép lại thành văn bản. */
export function abstractFromInvertedIndex(idx: unknown, maxWords = 2000): string | undefined {
  if (!idx || typeof idx !== "object") return undefined
  const entries: Array<[number, string]> = []
  for (const [word, positions] of Object.entries(idx as Record<string, unknown>)) {
    if (!Array.isArray(positions)) continue
    for (const p of positions) {
      if (typeof p === "number" && Number.isInteger(p) && p >= 0 && p < maxWords) entries.push([p, word])
    }
  }
  if (entries.length === 0) return undefined
  entries.sort((a, b) => a[0] - b[0])
  return entries.map((e) => e[1]).join(" ")
}

/** Họ của tác giả đầu (để gộp trùng). Hỗ trợ "Họ, Tên" và "Tên Họ". */
export function firstAuthorSurname(authors: string[] | undefined): string {
  const a = authors?.[0]?.trim()
  if (!a) return ""
  const surname = a.includes(",") ? a.split(",")[0] : a.split(/\s+/).slice(-1)[0]
  return foldText(surname).replace(/[^a-z0-9]/g, "")
}

export function parseYear(v: unknown): number | undefined {
  const n = typeof v === "number" ? v : typeof v === "string" ? parseInt(v.slice(0, 4), 10) : NaN
  return Number.isInteger(n) && n >= 1000 && n <= 2200 ? n : undefined
}

export function parseCount(v: unknown): number | undefined {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : undefined
}

export function makeKey(doi: string | undefined, source: string, id: string | undefined, title: string, year?: number): string {
  if (doi) return `doi:${doi}`
  if (id) return `${source}:${id}`
  return `${source}:t:${normalizeTitle(title).slice(0, 60).replace(/ /g, "-")}:${year ?? ""}`
}

export function detectLanguageCode(text: string | undefined): string | undefined {
  if (!text) return undefined
  return /[ăâđêôơưàáạảãằắặẳẵầấậẩẫèéẹẻẽềếệểễìíịỉĩòóọỏõồốộổỗờớợởỡùúụủũừứựửữỳýỵỷỹ]/i.test(text) ? "vi" : undefined
}

// --- Phân loại loại bài (SUY ĐOÁN bằng từ khoá khi nguồn không cho sẵn) ---

const REVIEW_RE =
  /\b(systematic(?:ally)? review|literature review|scoping review|meta[- ]?analys[ie]s|narrative review|state[- ]of[- ]the[- ]art|a review|an? (?:overview|survey) of|bibliometric(?:s)? (?:analysis|review)|mapping study|umbrella review)\b|(?:^|\s)(?:review|survey|overview)\s*(?::|$)|tổng quan|khảo sát hệ thống|tong quan/i
const METHOD_RE =
  /\b(scale development|development and validation|measurement (?:scale|model|invariance)|validation of (?:a|the)? ?(?:scale|instrument|questionnaire)|psychometric|framework for|estimator|estimation (?:method|procedure)|a (?:new|novel) method|methodolog(?:y|ical)|algorithm|tutorial|guidelines? for|best practices?|checklist|reporting guidelines?|thang đo|phương pháp)\b/i

/** Gợi ý loại bài từ tiêu đề + loại do nguồn cung cấp. Trả { type, inferred }. */
export function classifyType(args: { title: string; abstract?: string; sourceType?: string; isPreprint?: boolean; isBook?: boolean }): {
  type: LitType
  inferred: boolean
} {
  const st = (args.sourceType || "").toLowerCase()
  if (args.isPreprint || /preprint|posted-content|ppr/.test(st)) return { type: "preprint", inferred: false }
  if (args.isBook || /^(book|monograph|edited-book|book-chapter|reference-book|textbook)$/.test(st) || /\bbook\b/.test(st)) return { type: "book", inferred: false }
  if (/\breview\b/.test(st) && !/peer/.test(st)) return { type: "review", inferred: false }
  const head = args.title
  // "Book review: …", "Film review" … là điểm sách/phim, không phải bài tổng quan tài liệu.
  if (/\b(book|film|movie|product|software|game) reviews?\b/i.test(head)) return { type: "other", inferred: true }
  const body = `${args.title} ${(args.abstract || "").slice(0, 600)}`
  if (REVIEW_RE.test(head)) return { type: "review", inferred: true }
  if (METHOD_RE.test(head)) return { type: "method", inferred: true }
  if (REVIEW_RE.test(body) && /\b(this (?:paper|article|study) (?:reviews?|surveys?|synthesi[sz]es)|we (?:review|survey|synthesi[sz]e))\b/i.test(body)) return { type: "review", inferred: true }
  return { type: "empirical", inferred: true }
}

/** Tách từ khoá tìm kiếm cho nguồn có cú pháp riêng (arXiv, Europe PMC): bỏ ký tự đặc biệt, tối đa `max` từ. */
export function queryTokens(q: string, max = 8): string[] {
  const out: string[] = []
  for (const t of (q || "").normalize("NFC").split(/[^\p{L}\p{N}-]+/u)) {
    const w = t.replace(/^-+|-+$/g, "")
    if (w.length >= 2 && !/^(and|or|not)$/i.test(w) && !out.includes(w)) out.push(w)
    if (out.length >= max) break
  }
  return out
}

/** Mã ngôn ngữ 3 chữ (ISO 639-2) hoặc 2 chữ → mã 2 chữ. */
export function shortLang(v: unknown): string | undefined {
  if (typeof v !== "string") return undefined
  const s = v.trim().toLowerCase()
  const map: Record<string, string> = { eng: "en", vie: "vi", fre: "fr", fra: "fr", ger: "de", deu: "de", spa: "es", chi: "zh", zho: "zh", por: "pt", rus: "ru", jpn: "ja", kor: "ko", ita: "it" }
  if (map[s]) return map[s]
  return /^[a-z]{2}(?:-[a-z]{2,4})?$/.test(s) ? s.slice(0, 2) : undefined
}
