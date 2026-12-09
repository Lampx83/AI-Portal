/**
 * Nhận diện câu hỏi THUỘC MIỀN DỮ LIỆU để ép Trợ lý chính gọi hàm tra cứu (tool_choice) thay vì để mô hình tự quyết.
 * Tách khỏi routes/orchestrator.ts để kiểm thử được (không kéo theo DB/HTTP).
 */

/**
 * Câu hỏi THUỘC MIỀN DỮ LIỆU có hàm tra cứu → ép model gọi hàm (tool_choice) thay vì để nó tự quyết.
 * Đo trên Research (10/2026): Qwen3.5 trả lời "từ trí nhớ" câu "hội thảo AI sắp diễn ra" (bịa danh sách 2023-2025)
 * dù đã có TOOL_USE_RULE; chỉnh prompt không ổn định. Ép bằng tool_choice là cách tất định: model vẫn tự điền tham số
 * (dịch từ khoá sang tiếng Anh), nhưng buộc phải gọi hàm → trả lời bằng dữ liệu thật.
 */
export const DATA_INTENTS: { spec: string; re: RegExp }[] = [
  { spec: "search_conferences", re: /hội thảo|hội nghị|conference|symposium|workshop|\bcfp\b|call for papers?/i },
  { spec: "search_journals", re: /tạp chí|\bjournals?\b|scopus|\bisi\b|\bwos\b|web of science|\bsjr\b|quartile|\bq[1-4]\b|nơi công bố|công bố ở đâu/i },
  { spec: "search_funds", re: /quỹ|tài trợ|kinh phí nghiên cứu|\bfunds?\b|\bfunding\b|\bgrants?\b/i },
  { spec: "list_regulations", re: /quy trình|biểu mẫu|mẫu (?:đơn|biểu|số|thuyết minh)|thủ tục|quy định|quy chế|thuyết minh đề tài|nghiệm thu|thanh toán đề tài|đề tài cấp (?:cơ sở|bộ|nhà nước|trường)|đtcs|gia hạn|điều chỉnh (?:đề tài|thuyết minh|nội dung)|hồ sơ (?:đề tài|nghiệm thu|thanh toán|gia hạn)|văn bản (?:nào|hướng dẫn|quy định)|(?:nghiên cứu khoa học|nckh) sinh viên|sinh viên[^?.!]{0,30}(?:nghiên cứu khoa học|nckh)/i },
  { spec: "search_papers", re: /tìm (?:các |những )?(?:bài báo|nghiên cứu|công bố|công trình)|bài báo (?:về|nào|liên quan|của (?:neu|tác giả|giảng viên|trường|đại học))|công trình (?:của|về)|công bố nào|nghiên cứu nào (?:về|của)|kỷ yếu|\bpapers? (?:about|on|by)\b/i },
]
/** Không ép gọi hàm khi người dùng hỏi khái niệm/điều hướng thay vì tra dữ liệu. */
export const DATA_INTENT_SKIP =
  /(?:là gì|nghĩa là gì|khác nhau|khác gì|định nghĩa|giải thích|what is|what are|difference between|công cụ nào|(?:công cụ|tính năng|nút|trang|mục|menu)[^?.!]{0,30}ở đâu|mở công cụ|đường dẫn|link tới|hướng dẫn sử dụng)/i

/** "required" = bắt buộc gọi ít nhất một hàm; object = bắt buộc gọi đúng hàm đó; undefined = để model tự quyết. */
export function detectForcedToolChoice(
  promptText: string,
  registry: Map<string, { spec: { name: string } }>,
  hasAttachments: boolean
): "required" | { type: "function"; function: { name: string } } | undefined {
  const text = promptText.trim()
  if (!text || hasAttachments || text.length > 600) return undefined
  if (DATA_INTENT_SKIP.test(text)) return undefined
  const hits: string[] = []
  for (const it of DATA_INTENTS) {
    if (!it.re.test(text)) continue
    for (const [key, e] of registry) {
      if (e.spec.name === it.spec) {
        hits.push(key)
        break
      }
    }
  }
  if (hits.length === 1) return { type: "function", function: { name: hits[0] } }
  if (hits.length > 1) return "required"
  return undefined
}
