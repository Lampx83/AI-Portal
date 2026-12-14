/**
 * Loại bài lạc bối cảnh khỏi phần gợi ý lấy từ dự án. Từ khoá dự án thường quá chung («cá nhân hoá») nên khớp cả bài
 * ngành khác, còn so trùng chữ với câu hỏi nghiên cứu không tách được. Ở đây mô hình ngôn ngữ của hệ thống đọc mô tả
 * dự án và chỉ ra bài không hợp. Chỉ gửi mô tả dự án cùng tiêu đề, đoạn đầu tóm tắt của bài. Không có mô hình, lỗi hay
 * trả lời không đúng dạng thì giữ nguyên danh sách.
 */
import { matchesTopic, type Signal } from "./recommend"
import { completeWith, type CompleteFn } from "./translate"
import type { RankedPaper } from "./types"

const MAX_PAPERS = 25
const MAX_CONTEXT = 600
const MAX_ABSTRACT = 200

export const SCREEN_SYSTEM =
  "Bạn lọc bài báo gợi ý cho một dự án nghiên cứu. Đọc mô tả dự án rồi chỉ ra những bài thuộc lĩnh vực ứng dụng hoặc " +
  "bối cảnh khác hẳn với dự án, dù có chung vài từ khoá. Bài cùng bối cảnh, kể cả chỉ liên quan một phần, thì giữ. " +
  "Chỉ trả về một dòng gồm số thứ tự các bài cần bỏ, cách nhau bằng dấu phẩy. Không bài nào cần bỏ thì trả về 0. Không giải thích."

const defaultScreen = completeWith({ maxTokens: 120, timeoutMs: 12_000 })

/** null = câu trả lời không đúng dạng. */
export function offTopicNumbers(raw: string, count: number): number[] | null {
  const line = (raw || "").replace(/<think>[\s\S]*?<\/think>/gi, " ").trim().replace(/\.$/, "")
  if (!/^\d+(\s*,\s*\d+)*$/.test(line)) return null
  return line.split(",").map(Number).filter((n) => n >= 1 && n <= count)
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
