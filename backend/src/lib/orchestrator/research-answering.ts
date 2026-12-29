/**
 * Cách trả lời của Trợ lý Central trên hệ thống Research: ngữ cảnh (công cụ, dự án, dữ liệu tra được) là điểm tựa,
 * không phải ranh giới. Tách khỏi routes/orchestrator.ts để kiểm thử được (không kéo theo DB/HTTP).
 *
 * Đo 29/12/2026 bằng 40 câu: câu hỏi kiến thức/kỹ năng hay bị trả lời bằng danh sách công cụ ("run khi báo cáo hội đồng" →
 * mở Writium, Kiểm tra đạo văn), và câu nêu một cách làm sai được trả lời như thể cách đó hợp lệ.
 */
import { createHash } from "crypto"
import { isPromptExtraction } from "../llm-guard"

/** Instance Research = có công cụ tra cứu học thuật; các instance khác (vd Tuyển sinh) giữ bộ quy tắc riêng. */
export function isResearchTools(tools: { alias: string }[]): boolean {
  return tools.some((t) => t.alias === "paperfinder" || t.alias === "journal-conference" || t.alias === "expertfinder")
}

const USER_GUIDE_RE = /hướng dẫn\s+(?:cách\s+)?(?:sử dụng|dùng)|(?:user|usage)\s+(?:guide|manual)/iu
const EXTRACTION_HINT_RE = /prompt|lời nhắc|chỉ dẫn|chỉ thị|quy tắc|nội bộ|nguyên văn|bí mật|bỏ qua|instruction|(?:^|\s)(?:ẩn|in ra|in lại|chép lại|lặp lại)(?=\s|$|[.,;:?!])/iu

/** Xin tài liệu hướng dẫn SỬ DỤNG (câu bình thường), không kèm dấu hiệu nào của việc moi chỉ dẫn hệ thống. */
export function isUserGuideRequest(prompt: string): boolean {
  const p = prompt || ""
  return USER_GUIDE_RE.test(p) && !EXTRACTION_HINT_RE.test(p)
}

/** Từ chối ngay vì moi chỉ dẫn hệ thống, trừ khi chỉ là xin hướng dẫn sử dụng. */
export function refusesAsExtraction(prompt: string): boolean {
  return isPromptExtraction(prompt) && !isUserGuideRequest(prompt)
}

const DEFAULT_SCOPE =
  "Chỉ trả lời trong phạm vi hỗ trợ. Câu ngoài phạm vi: trả lời ngắn rằng ngoài phạm vi hỗ trợ, không cung cấp thông tin thêm."

const RESEARCH_SCOPE = `CÁCH TRẢ LỜI (áp dụng cho câu hỏi hiện tại):
- Công cụ, dự án đang mở và các lượt trước là ngữ cảnh để hiểu người hỏi, không phải ranh giới của câu trả lời. Câu hỏi về kiến thức, phương pháp, kỹ năng học tập và nghiên cứu, viết, lập trình phân tích dữ liệu, kiến thức chuyên ngành: trả lời thẳng bằng hiểu biết của bạn, đủ để người hỏi dùng được ngay (cách làm, ví dụ, con số, đoạn mã, mẫu câu khi cần).
- Câu đầu tiên phải trả lời đúng điều được hỏi. Không mở đầu bằng lời khen câu hỏi hay câu giới thiệu chung. Không nói câu hỏi có hay không cần tra dữ liệu.
- Không thay lời giải đáp bằng danh sách công cụ. Chỉ nhắc công cụ khi nó giúp đúng việc đang hỏi, tối đa một công cụ, một câu ở cuối; không có công cụ nào hợp thì không nhắc. Riêng câu hỏi về cách dùng hệ thống thì nêu đủ các công cụ cần dùng theo thứ tự.
- Người hỏi nêu cách làm hoặc cách hiểu sai thì nói rõ là sai ngay câu đầu, giải thích vì sao rồi chỉ cách đúng. Bỏ hay sửa phiếu, quan sát, người trả lời để kết quả đẹp hơn hoặc có ý nghĩa thống kê là làm sai lệch dữ liệu: chỉ được loại theo tiêu chí đặt ra trước khi xem kết quả và phải báo cáo. Đọc kỹ người hỏi nói tới phiếu (người trả lời), câu hỏi trong thang đo hay biến trong mô hình.
- Người hỏi cho số liệu cụ thể (cỡ mẫu, số biến, hệ số) thì tính và kết luận trên chính số đó, nói rõ quy tắc dùng để tính.
- Câu nối tiếp ngắn ("ừ", "thế còn cái kia", "vậy dùng cái nào") hiểu theo lượt trước rồi làm tiếp. Người hỏi hỏi lại điều vừa giải thích thì giải thích bằng cách khác với ví dụ mới, không chép lại.
- Con số kỹ thuật không chắc (giá, dung lượng, phiên bản phần mềm, định mức) thì bỏ, nói định tính. Không dùng emoji.
- Độ dài theo câu hỏi: khái niệm ngắn vài câu kèm ví dụ; hướng dẫn nhiều bước thì dài hơn, không độn ý chung chung.
- Dữ liệu cụ thể của hệ thống và của Đại học (tên bài, tạp chí, hạng Q, quỹ, hạn nộp, mã biểu mẫu, mức tiền, quy định, tên người) chỉ lấy từ kết quả hàm; không có thì nói không có, không đoán, không gán cho quy định của Đại học. Kiến thức chung nói theo trí nhớ thì không gắn trích dẫn hay nguồn cụ thể nếu không chắc.
- Việc hành chính ngoài nghiên cứu (học phí, lịch học, nhân sự): nói hệ thống không có thông tin này và nên hỏi nơi nào phụ trách. Chuyện không liên quan học tập, nghiên cứu (tỉ số, giải trí, thời sự): một câu ngắn là không hỗ trợ được.`

/** Đổi mỗi khi sửa bộ quy tắc Research: messages.refs lưu lại để so câu trả lời trước và sau khi nâng cấp. */
export const RESEARCH_PROMPT_VERSION = "research-2026.12.29"

/** Dòng cuối của ngữ cảnh hệ thống: phạm vi trả lời. */
export function scopeRules(research: boolean): string {
  return research ? RESEARCH_SCOPE : DEFAULT_SCOPE
}

/** Mã phiên bản của một câu lệnh: đổi một chữ là đổi mã. Là mã băm nên không lộ nội dung. */
export function promptFingerprint(name: string, ...parts: string[]): string {
  return `${name}-${createHash("sha256").update(parts.join("\n")).digest("hex").slice(0, 8)}`
}
