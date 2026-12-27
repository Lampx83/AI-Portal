/**
 * Khớp theo nghĩa cho phần gợi ý: xếp lại bài của mỗi nguồn theo độ gần nghĩa và cho bài dùng từ khác nhưng rất gần
 * nghĩa được vào. So với câu hỏi nghiên cứu thì xếp thuần theo nghĩa; chỉ có cụm từ ngắn thì gộp thêm thứ hạng của máy
 * tìm, vì cụm ngắn dễ kéo bài tên chung chung lên đầu. Điểm lấy từ dịch vụ riêng (POST {AI_SERVICE_URL}/similar), chỉ gửi
 * mô tả chủ đề cùng tiêu đề, đoạn đầu tóm tắt của bài. Chưa cấu hình, lỗi hay quá lâu thì giữ nguyên danh sách.
 */
import { getSetting } from "../settings"
import { isGenericTopic, matchesTopic, type Signal } from "./recommend"
import type { RankedPaper } from "./types"

const MAX_QUERY = 1000
const MAX_ABSTRACT = 500
const MAX_DOCS = 100
/** Cần chừng này bài khớp chữ mới đủ để lấy mốc cho bài khác chữ. */
const MIN_ANCHORS = 4
/** Bài khác chữ phải gần nghĩa hơn ba phần tư số bài khớp chữ cùng nguồn. So tương đối nên đổi mô hình không phải chỉnh. */
const NEAR_QUANTILE = 0.75
/** Hằng số gộp thứ hạng (reciprocal rank fusion): càng lớn thì hạng đầu càng ít trội. */
const RANK_K = 10
/** Lần đầu dịch vụ phải mã hoá vài chục bài trên CPU; các lượt gọi còn xếp hàng chờ nhau. */
const TIMEOUT_MS = 20_000

/** null = không chấm được. */
export type ScoreFn = (query: string, documents: string[]) => Promise<number[] | null>

export function serviceScorer(url: string, deps: { fetch?: typeof fetch; timeoutMs?: number } = {}): ScoreFn | null {
  const base = url.trim().replace(/\/+$/, "")
  if (!base || base === "off") return null
  return async (query, documents) => {
    const res = await (deps.fetch ?? fetch)(`${base}/similar`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ query, documents }),
      signal: AbortSignal.timeout(deps.timeoutMs ?? TIMEOUT_MS),
    })
    if (!res.ok) return null
    const scores = ((await res.json()) as { scores?: unknown }).scores
    return Array.isArray(scores) ? (scores as number[]) : null
  }
}

type Result = { signal: Signal; translated?: string; items: RankedPaper[] }

async function rankOne<T extends Result>(r: T, profile: string, byQuestion: boolean, score: ScoreFn): Promise<T> {
  const items = r.items.slice(0, MAX_DOCS)
  if (!items.length) return r
  const docs = items.map((p) => (p.abstract ? `${p.title}. ${p.abstract.replace(/\s+/g, " ").slice(0, MAX_ABSTRACT)}` : p.title))
  let scores: number[] | null
  try {
    scores = await score(profile.replace(/\s+/g, " ").slice(0, MAX_QUERY), docs)
  } catch (e) {
    console.warn("[literature] so gần nghĩa lỗi:", (e as Error)?.message || e)
    return r
  }
  if (!scores || scores.length !== docs.length || !scores.every(Number.isFinite)) return r
  const words = items.map((p) => !!r.signal.parts || matchesTopic(p, r.signal.text) || (!!r.translated && matchesTopic(p, r.translated)))
  const anchors = scores.filter((_, i) => words[i]).sort((a, b) => a - b)
  const bar = anchors.length >= MIN_ANCHORS ? anchors[Math.floor(NEAR_QUANTILE * (anchors.length - 1))] : Infinity
  const near = scores.map((s, i) => !words[i] && s > bar)
  // Thứ hạng chỉ tính trong số bài được phép gợi ý; bài lạc đề điểm máy tìm cao không được chiếm chỗ.
  const eligible = items.map((_, i) => i).filter((i) => words[i] || near[i])
  const rankBy = (value: (i: number) => number) => new Map([...eligible].sort((a, b) => value(b) - value(a)).map((i, n) => [i, n + 1]))
  const bySense = rankBy((i) => scores![i])
  const byEngine = rankBy((i) => items[i].score)
  const order = (i: number) => (byQuestion ? scores![i] : 1 / (RANK_K + bySense.get(i)!) + 1 / (RANK_K + byEngine.get(i)!))
  const ranked = items
    .map((p, i) => ({ ...p, similarity: scores![i], ...(near[i] ? { nearMeaning: true } : {}), ...(bySense.has(i) ? { meaningOrder: order(i) } : {}) }))
    .sort((a, b) => (b.meaningOrder ?? -1) - (a.meaningOrder ?? -1))
  return { ...r, items: ranked }
}

export async function rankByMeaning<T extends Result>(results: T[], deps: { score?: ScoreFn | null } = {}): Promise<T[]> {
  const score = deps.score !== undefined ? deps.score : serviceScorer(getSetting("AI_SERVICE_URL"))
  if (!score) return results
  const research = results.find((r) => r.signal.context)?.signal.context
  return Promise.all(
    results.map((r) => {
      const { text, context } = r.signal
      // Câu chung chung («data driven») không nói được người dùng cần gì: so với câu hỏi nghiên cứu nếu có.
      const topic = r.translated ? `${text}. ${r.translated}` : text
      const question = context ?? (isGenericTopic(text) ? research : undefined)
      return rankOne(r, question ?? topic, !!question, score)
    })
  )
}
