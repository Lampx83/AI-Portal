/**
 * Loại bài lạc bối cảnh khỏi phần gợi ý lấy từ dự án. Từ khoá dự án thường quá chung («cá nhân hoá») nên khớp cả bài
 * ngành khác, còn so trùng chữ với câu hỏi nghiên cứu không tách được. Ở đây mô hình ngôn ngữ của hệ thống đọc mô tả
 * dự án, nêu bối cảnh từng bài rồi chỉ ra bài không hợp. Chỉ gửi mô tả dự án cùng tiêu đề, đoạn đầu tóm tắt của bài. Không có mô hình, lỗi hay
 * trả lời không đúng dạng thì giữ nguyên danh sách.
 */
import { matchesTopic, type Signal } from "./recommend"
import { completeWith, type CompleteFn } from "./translate"
import type { RankedPaper } from "./types"

const MAX_PAPERS = 25
const MAX_CONTEXT = 600
const MAX_ABSTRACT = 200

// Bắt nêu bối cảnh từng bài rồi mới kết luận: hỏi thẳng danh sách số thì cùng một danh sách bài mỗi lần trả lời một khác.
export const SCREEN_SYSTEM =
  "Bạn phân loại bài báo gợi ý cho một dự án nghiên cứu. Với từng bài, xét bối cảnh ứng dụng của bài (giáo dục, nghiên cứu, " +
  "thương mại điện tử, y tế, du lịch, tiếp thị...) rồi so với bối cảnh của dự án. Mỗi bài một dòng theo dạng: " +
  "số|bối cảnh của bài trong 1 đến 4 chữ|GIU hoặc BO. Ghi BO khi bối cảnh ứng dụng khác dự án, dù có chung từ khoá. " +
  "Ghi GIU khi cùng bối cảnh, hoặc bài nói về phương pháp chung dùng được cho dự án. Không giải thích thêm."

const defaultScreen = completeWith({ maxTokens: 700, timeoutMs: 15_000 })

/** null = câu trả lời không đúng dạng hoặc bỏ sót bài. */
export function offTopicNumbers(raw: string, count: number): number[] | null {
  const verdicts = new Map<number, boolean>()
  for (const line of (raw || "").replace(/<think>[\s\S]*?<\/think>/gi, " ").split("\n")) {
    const m = line.trim().match(/^(\d+)\.?\s*\|.*\|\s*(GI[UỮ]|B[OỎ])\W*$/i)
    if (m && +m[1] >= 1 && +m[1] <= count) verdicts.set(+m[1], /^B/i.test(m[2]))
  }
  return count > 0 && verdicts.size === count ? [...verdicts].filter(([, drop]) => drop).map(([n]) => n) : null
}

async function offTopicKeys(context: string, papers: RankedPaper[], complete: CompleteFn): Promise<Set<string>> {
  const list = papers
    .map((p, i) => `${i + 1}. ${p.title}${p.abstract ? ` (${p.abstract.replace(/\s+/g, " ").slice(0, MAX_ABSTRACT)})` : ""}`)
    .join("\n")
  try {
    const raw = await complete(SCREEN_SYSTEM, `Dự án: ${context.replace(/\s+/g, " ").slice(0, MAX_CONTEXT)}\n\nCác bài:\n${list}`)
    const drop = raw === null ? null : offTopicNumbers(raw, papers.length)
    return new Set((drop ?? []).map((n) => papers[n - 1].key))
  } catch {
    return new Set()
  }
}

export async function screenProjectResults<T extends { signal: Signal; translated?: string; items: RankedPaper[] }>(results: T[], deps: { complete?: CompleteFn } = {}): Promise<T[]> {
  return Promise.all(
    results.map(async (r) => {
      if (!r.signal.context) return r
      const candidates = r.items.filter((p) => p.nearMeaning || matchesTopic(p, r.signal.text) || (!!r.translated && matchesTopic(p, r.translated))).slice(0, MAX_PAPERS)
      if (!candidates.length) return r
      const drop = await offTopicKeys(r.signal.context, candidates, deps.complete ?? defaultScreen)
      // Bài ngoài danh sách đã đánh giá thì không đưa vào, để không lọt bài chưa được xem.
      return { ...r, items: candidates.filter((p) => !drop.has(p.key)) }
    })
  )
}
