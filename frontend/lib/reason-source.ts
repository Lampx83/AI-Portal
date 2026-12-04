/**
 * Lý do xếp hạng một bài (chuỗi do máy chủ trả, xem backend/src/lib/literature/rank.ts) bắt nguồn từ đâu,
 * để bấm vào là tới đúng chỗ sửa. null = đặc điểm của chính bài (mới, truy cập mở, trích dẫn), không có gì để sửa.
 * Kiểm thử backend/tests/recommend-sources.test.ts đối chiếu với chuỗi thật.
 */
export type ReasonSource = "interest" | "projectContext" | "lifecycle" | "profile"

export function reasonSource(reason: string): ReasonSource | null {
  if (reason.startsWith("Khớp sở thích")) return "interest"
  if (reason.startsWith("Khớp từ khoá dự án") || reason.startsWith("Đăng trên tạp chí mục tiêu")) return "projectContext"
  if (reason.includes("phù hợp giai đoạn") || reason.startsWith("Nội dung nhắc tới")) return "lifecycle"
  if (reason.startsWith("Ngôn ngữ ưu tiên") || reason.startsWith("Dễ tiếp cận cho người mới")) return "profile"
  return null
}
