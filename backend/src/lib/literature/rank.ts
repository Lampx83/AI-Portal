/**
 * Xếp hạng kết quả tra cứu (hàm THUẦN, không truy cập DB/mạng).
 *
 * Cả hai nhánh:   liên quan văn bản (BM25 nhẹ trên tiêu đề + abstract, chuẩn hoá theo tập ứng viên) + độ mới.
 * Nhánh control:  CHỈ hai thành phần trên (độ mới nhẹ), không dùng hồ sơ/giai đoạn — đúng yêu cầu thử nghiệm đối chứng.
 * Nhánh personalized: thêm log(trích dẫn) + thưởng truy cập mở + (giai đoạn dự án, khớp sở thích/từ khoá dự án, ngôn ngữ, trình độ).
 *
 * Mỗi kết quả kèm `reasons` (tiếng Việt) để giải thích "vì sao gợi ý". Phân loại `type` do quy tắc từ khoá chỉ là SUY ĐOÁN
 * (xem normalize.classifyType); các thưởng theo giai đoạn dựa trên loại bài vì vậy cũng chỉ mang tính gợi ý.
 * Các trọng số dưới đây là giá trị khởi điểm chưa được hiệu chỉnh bằng dữ liệu thật — chờ kết quả thử nghiệm đối chứng.
 */
import type { ExperimentArm, InterestItem, PersonalContext, StageId } from "../personalization/types"
import { foldText } from "./normalize"
import type { LitPaper, LitType, RankedPaper } from "./types"

export const STAGE_LABEL_VI: Record<StageId, string> = {
  explore: "Tìm hiểu",
  review: "Tổng quan",
  design: "Thiết kế và thu thập dữ liệu",
  analyze: "Phân tích",
  write: "Viết và phản biện",
  publish: "Công bố",
}

export const TYPE_LABEL_VI: Record<LitType, string> = {
  review: "Bài tổng quan",
  empirical: "Nghiên cứu thực nghiệm",
  method: "Bài về phương pháp/thang đo",
  preprint: "Bản thảo (preprint)",
  book: "Sách/chương sách",
  other: "Khác",
}

/** Thưởng theo (giai đoạn, loại bài). Thang 0..~0.4 (cùng thang với liên quan 0..1). */
export const STAGE_TYPE_WEIGHTS: Record<StageId, Partial<Record<LitType, number>>> = {
  explore: { review: 0.25, preprint: 0.15, book: 0.05 },
  review: { review: 0.35, empirical: 0.05 },
  design: { method: 0.35, review: 0.05 },
  analyze: { method: 0.25, empirical: 0.05 },
  write: { empirical: 0.1, review: 0.05 },
  publish: { empirical: 0.08, review: 0.04 },
}

/** Từ khoá gợi ý nội dung phù hợp giai đoạn (so khớp trên tiêu đề + abstract, đã bỏ dấu). */
export const STAGE_CUES: Record<StageId, { cues: string[]; labelVi: string }> = {
  explore: { cues: ["emerging", "trend", "overview", "introduction", "new direction", "research agenda", "tong quan"], labelVi: "chủ đề mới nổi/tổng quan chung" },
  review: { cues: ["systematic review", "meta-analysis", "meta analysis", "scoping review", "literature review", "bibliometric", "state of the art", "research agenda", "tong quan"], labelVi: "tổng quan hệ thống" },
  design: { cues: ["scale development", "instrument", "questionnaire", "measurement", "validation", "sampling", "research design", "survey design", "experimental design", "thang do"], labelVi: "thiết kế nghiên cứu/thang đo" },
  analyze: { cues: ["estimation", "regression", "panel data", "robustness", "bootstrap", "hausman", "unit root", "structural equation", "pls-sem", "stata", "spss", "r package", "software", "hypothesis test", "diagnostic"], labelVi: "phương pháp/kiểm định phân tích" },
  write: { cues: ["writing", "structure", "reporting guideline", "how to write", "manuscript", "discussion section"], labelVi: "cách trình bày/cấu trúc bài" },
  publish: { cues: ["author guideline", "submission", "peer review", "publishing", "journal selection", "open access publishing", "reviewer"], labelVi: "công bố/đăng tạp chí" },
}

const EASY_CUES = ["introduction", "tutorial", "primer", "guide", "overview", "beginner", "gioi thieu", "nhap mon", "huong dan"]

// --- Văn bản ---

const STOP = new Set(
  ("a an the of and or for to in on at by with from is are was were be been this that these those as it its into over under between about via using use based " +
    "va cua cac nhung la co mot trong cho den tu voi duoc khi nay do the nhu ve theo tai tren").split(" ")
)

export function tokenize(s: string): string[] {
  return foldText(s)
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2 && !STOP.has(t))
}

function stemLite(t: string): string {
  if (t.length > 5 && t.endsWith("ies")) return t.slice(0, -3) + "y"
  if (t.length > 4 && t.endsWith("es")) return t.slice(0, -2)
  if (t.length > 3 && t.endsWith("s") && !t.endsWith("ss")) return t.slice(0, -1)
  return t
}

export function stemmedTokens(s: string): string[] {
  return tokenize(s).map(stemLite)
}

export interface Bm25Doc {
  title: string[]
  body: string[]
}

/** BM25 nhẹ: tiêu đề có trọng số 3 lần. Trả điểm thô cho từng tài liệu (cùng thứ tự). */
export function bm25Scores(queryTerms: string[], docs: Bm25Doc[], k1 = 1.2, b = 0.75): number[] {
  const terms = [...new Set(queryTerms)]
  const N = docs.length
  if (N === 0 || terms.length === 0) return docs.map(() => 0)
  const lens = docs.map((d) => d.title.length * 3 + d.body.length)
  const avg = lens.reduce((a, c) => a + c, 0) / N || 1
  const tfs = docs.map((d) => {
    const m = new Map<string, number>()
    for (const t of d.title) m.set(t, (m.get(t) ?? 0) + 3)
    for (const t of d.body) m.set(t, (m.get(t) ?? 0) + 1)
    return m
  })
  const df = new Map<string, number>()
  for (const t of terms) df.set(t, tfs.filter((m) => m.has(t)).length)
  return docs.map((_, i) => {
    let s = 0
    for (const t of terms) {
      const f = tfs[i].get(t) ?? 0
      if (!f) continue
      const n = df.get(t) ?? 0
      const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5))
      s += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + b * (lens[i] / avg))))
    }
    return s
  })
}

function includesPhrase(haystackFolded: string, phrase: string): boolean {
  return haystackFolded.includes(phrase)
}

// --- Tuỳ chọn xếp hạng ---

export interface RankOptions {
  arm: ExperimentArm
  /** Truy vấn người dùng (+ bản dịch) — dùng để tách từ khoá liên quan. */
  queries: string[]
  stage?: StageId
  personal?: PersonalContext
  /** Tạp chí mục tiêu của dự án (giai đoạn Viết/Công bố). */
  targetVenue?: string
  /** Năm hiện tại (truyền vào để kiểm thử ổn định). */
  currentYear?: number
}

export const WEIGHTS = {
  relevance: 1.0,
  recencyControl: 0.12,
  recencyPersonalized: 0.2,
  citations: 0.2,
  openAccess: 0.05,
  maxStage: 0.5,
  maxInterest: 0.3,
  maxProjectKeyword: 0.18,
  languagePrimary: 0.08,
  languageOther: 0.04,
  newcomerReview: 0.1,
  newcomerEasy: 0.06,
  expertRecency: 0.05,
  /** Bài trong kho của hệ thống thường thiếu tóm tắt và số trích dẫn: nâng nhẹ theo mức liên quan, giống nhau ở cả hai nhánh. */
  ownStore: 0.25,
} as const

export function recencyScore(year: number | undefined, currentYear: number): number {
  if (!year) return 0.3 // chưa rõ năm: trung tính thấp
  const age = Math.max(0, currentYear - year)
  return Math.exp(-age / 6)
}

export function citationScore(c: number | undefined): number {
  if (!c || c <= 0) return 0
  return Math.min(1, Math.log1p(c) / Math.log1p(2000))
}

function interestMatches(item: InterestItem, hayTokens: Set<string>): boolean {
  const toks = [...new Set(stemmedTokens(item.label || item.key))]
  if (toks.length === 0) return false
  const hit = toks.filter((t) => hayTokens.has(t)).length
  return toks.length === 1 ? hit === 1 : hit / toks.length >= 0.75
}

function keywordMatches(kw: string, hayTokens: Set<string>): boolean {
  return interestMatches({ key: kw, label: kw, weight: 1, source: "declared" }, hayTokens)
}

function isNewcomer(p?: PersonalContext): boolean {
  if (!p) return false
  // Giá trị theo danh mục hồ sơ tự khai (lib/profile/catalog.ts): research_experience = none | joined_1 | joined_2plus | led.
  const exp = (p.experience?.researchExperience ?? "").toLowerCase()
  if (exp === "none") return true
  return p.level === "undergrad" && !exp
}

function isExpert(p?: PersonalContext): boolean {
  if (!p) return false
  const lvl = p.level ?? ""
  // published_before = none | domestic | international | ranked.
  const pub = (p.experience?.publishedBefore ?? "").toLowerCase()
  return lvl === "phd" || p.role === "lecturer" || ["domestic", "international", "ranked"].includes(pub)
}

function venueMatches(venue: string | undefined, target: string | undefined): boolean {
  if (!venue || !target) return false
  const norm = (x: string) => foldText(x).replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").replace(/\bthe\b/g, " ").replace(/\s+/g, " ").trim()
  const a = norm(venue)
  const b = norm(target)
  return a.length >= 4 && b.length >= 4 && (a === b || a.includes(b) || b.includes(a))
}

// --- Xếp hạng ---

export function rankPapers(papers: LitPaper[], opt: RankOptions): RankedPaper[] {
  const year = opt.currentYear ?? new Date().getFullYear()
  const queryTerms = [...new Set(opt.queries.flatMap((q) => stemmedTokens(q)))]
  const docs: Bm25Doc[] = papers.map((p) => ({ title: stemmedTokens(p.title), body: stemmedTokens(p.abstract ?? "") }))
  const raw = bm25Scores(queryTerms, docs)
  const maxRaw = Math.max(0, ...raw)
  const personalized = opt.arm === "personalized"
  const stage = personalized ? opt.stage : undefined
  const ctx = personalized ? opt.personal : undefined

  const out: RankedPaper[] = papers.map((p, i) => {
    const reasons: string[] = []
    const rel = maxRaw > 0 ? raw[i] / maxRaw : 0
    let score = WEIGHTS.relevance * rel
    score += (personalized ? WEIGHTS.recencyPersonalized : WEIGHTS.recencyControl) * recencyScore(p.year, year)
    if (rel > 0 && p.sources.includes("store")) {
      score += WEIGHTS.ownStore * rel
      reasons.push("Có trong kho của hệ thống")
    }

    if (p.year && p.year >= year - 1) reasons.push(`Mới (${p.year})`)
    if (p.isOpenAccess) reasons.push("Truy cập mở")
    if ((p.citationCount ?? 0) >= 100) reasons.push(`Nhiều trích dẫn (${p.citationCount})`)

    if (personalized) {
      score += WEIGHTS.citations * citationScore(p.citationCount)
      if (p.isOpenAccess) score += WEIGHTS.openAccess

      const hayFold = foldText(`${p.title} ${p.abstract ?? ""}`)
      const hayTokens = new Set(stemmedTokens(`${p.title} ${p.abstract ?? ""}`))

      // Giai đoạn dự án
      if (stage) {
        let sb = STAGE_TYPE_WEIGHTS[stage][p.type] ?? 0
        const stageName = STAGE_LABEL_VI[stage]
        if (sb >= 0.1) reasons.push(`${TYPE_LABEL_VI[p.type]}${p.typeInferred ? " (suy đoán)" : ""} — phù hợp giai đoạn ${stageName}`)
        const cueHits = STAGE_CUES[stage].cues.filter((c) => includesPhrase(hayFold, c))
        if (cueHits.length) {
          sb += Math.min(0.15, 0.05 * cueHits.length)
          reasons.push(`Nội dung nhắc tới ${STAGE_CUES[stage].labelVi} (${cueHits.slice(0, 2).join(", ")})`)
        }
        if (stage === "review" && (p.citationCount ?? 0) >= 100) sb += 0.1
        if (stage === "explore" && p.year && p.year >= year - 2) sb += 0.1
        if ((stage === "write" || stage === "publish") && venueMatches(p.venue, opt.targetVenue)) {
          sb += stage === "publish" ? 0.4 : 0.3
          reasons.push(`Đăng trên tạp chí mục tiêu (${p.venue})`)
        }
        score += Math.min(WEIGHTS.maxStage, sb)
      }

      if (ctx) {
        // Sở thích
        const ints = ctx.interests ?? []
        let ib = 0
        const matched: string[] = []
        for (const it of ints) {
          if (interestMatches(it, hayTokens)) {
            ib += 0.12 * Math.max(0, Math.min(1, it.weight))
            matched.push(it.label)
          }
        }
        if (ib > 0) {
          score += Math.min(WEIGHTS.maxInterest, ib)
          reasons.push(`Khớp sở thích: ${matched.slice(0, 2).join(", ")}`)
        }
        // Từ khoá dự án
        const kws = (ctx.projectKeywords ?? []).filter((k) => keywordMatches(k, hayTokens))
        if (kws.length) {
          score += Math.min(WEIGHTS.maxProjectKeyword, 0.06 * kws.length)
          reasons.push(`Khớp từ khoá dự án: ${kws.slice(0, 2).join(", ")}`)
        }
        // Ngôn ngữ ưu tiên
        const langs = ctx.languages ?? []
        const pl = p.language
        if (langs.length && pl) {
          const idx = langs.indexOf(pl)
          if (idx === 0) {
            score += WEIGHTS.languagePrimary
            reasons.push(`Ngôn ngữ ưu tiên (${pl})`)
          } else if (idx > 0) score += WEIGHTS.languageOther
        }
        // Trình độ
        if (isNewcomer(ctx)) {
          let nb = 0
          if (p.type === "review") nb += WEIGHTS.newcomerReview
          if (EASY_CUES.some((c) => includesPhrase(hayFold, c))) nb += WEIGHTS.newcomerEasy
          if (nb > 0) {
            score += nb
            reasons.push("Dễ tiếp cận cho người mới bắt đầu")
          }
        } else if (isExpert(ctx) && p.year && p.year >= year - 2) {
          score += WEIGHTS.expertRecency
        }
      }
    }
    return { ...p, score: Math.round(score * 10000) / 10000, reasons }
  })

  out.sort((a, b) => b.score - a.score || (b.citationCount ?? 0) - (a.citationCount ?? 0) || (b.year ?? 0) - (a.year ?? 0) || a.key.localeCompare(b.key))
  return out
}
