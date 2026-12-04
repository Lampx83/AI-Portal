/**
 * Khối "dự án đang chọn" chèn vào lời nhắc của Trợ lý chính (routes/orchestrator.ts):
 * thông tin dự án đã lưu + hướng dẫn thao tác đúng với giao diện thật.
 * Đổi nhãn nút/tab ở frontend thì sửa PROJECT_UI_GUIDE (tests/central-project-block.test.ts đối chiếu với tệp ngôn ngữ).
 */
import { getAdviceForProject } from "./project-advisor/rules"
import { formatResearchContextForCentral, normalizeResearchContext } from "./project-context"
import { describeLifecycleForCentral } from "./project-lifecycle"

const PROJECT_UI_GUIDE = `THAO TÁC TRÊN GIAO DIỆN DỰ ÁN (khi được hỏi nhập/sửa/xem ở đâu, trả lời ngắn và chỉ theo mục này; nếu mục «Hướng dẫn (Guide)» nói khác thì theo mục này):
- Câu hỏi nghiên cứu: trên trang dự án, ở thẻ «Câu hỏi nghiên cứu» bấm «Nhập câu hỏi» (đã có thì «Sửa»); hoặc mở «Chỉnh sửa dự án» (biểu tượng bút chì) → tab «Bối cảnh nghiên cứu». Biến, loại dữ liệu, cỡ mẫu, phương pháp, dữ liệu dự kiến, từ khoá nghiên cứu cũng ở tab này.
- Ghi chú và việc cần làm của giai đoạn ở tab «Vòng đời nghiên cứu»; đó KHÔNG phải ô câu hỏi nghiên cứu.
- Các tab còn lại: «Thông tin dự án» (tên, mô tả, tag, biểu tượng), «Thành viên», «Tài liệu», «Hoạt động».
- Mọi thay đổi trong «Chỉnh sửa dự án» được TỰ ĐỘNG LƯU; KHÔNG có nút «Lưu» hay «Cập nhật», xong thì bấm «Đóng».
- Quyền: chủ dự án sửa được tất cả; quyền Biên tập sửa vòng đời, bối cảnh nghiên cứu và tải tệp; quyền Xem chỉ đọc.
- Mở dự án ở mục «Dự án của tôi» trên thanh bên trái. Dự án không phải công cụ: KHÔNG tạo liên kết cho dự án hay hộp chỉnh sửa.
- Giao diện tiếng Anh: «Edit project» → tab «Research context»; changes are saved automatically.
- Không tự đặt thêm nút, menu hay bước; không ghi nguồn hay tên tài liệu hướng dẫn cho các thao tác này. Thao tác không nêu ở đây thì nói rõ là bạn không chắc.`

/** Dự án không phải công cụ: bỏ liên kết /tools/project(s) mô hình tự bịa, giữ lại chữ. */
export function stripInventedProjectLinks(text: string, toolAliases: string[]): string {
  const real = new Set(toolAliases.map((a) => a.toLowerCase()))
  return text.replace(
    /\[([^\]]+)\]\(\s*\/(?:tools|agents|assistants)\/(projects?)(?:[/?#][^)]*)?\s*\)/gi,
    (whole, label: string, alias: string) => (real.has(alias.toLowerCase()) ? whole : label)
  )
}

export interface CentralProject {
  name: string
  description?: string | null
  lifecycle?: unknown
  research_context?: unknown
  /** Người hỏi là chủ dự án hoặc thành viên: chỉ khi đó mới đưa vòng đời và bối cảnh vào lời nhắc. */
  isMember: boolean
}

/** Tối đa 3 cảnh báo/gợi ý phương pháp (dựa luật) để Central nhắc người dùng khi phù hợp. */
function buildAdvice(researchContext: unknown, lifecycle: unknown): string {
  try {
    const items = getAdviceForProject({ research_context: researchContext, lifecycle })
      .filter((a) => a.severity !== "info")
      .slice(0, 3)
    if (!items.length) return ""
    return "Lưu ý phương pháp (luật tự động, chỉ nhắc khi liên quan câu hỏi):\n" + items.map((a) => `- ${a.titleVi}: ${a.detailVi}`).join("\n")
  } catch {
    return ""
  }
}

export function formatProjectBlockForCentral(p: CentralProject): string {
  const lifecycle = p.isMember ? p.lifecycle : null
  const researchContext = p.isMember ? p.research_context : null
  const desc = (p.description || "").trim()
  const missingQuestion =
    p.isMember && !normalizeResearchContext(researchContext).researchQuestion
      ? "- Câu hỏi nghiên cứu: chưa được lưu trong tab «Bối cảnh nghiên cứu»."
      : ""
  const lines = [
    `- Tên dự án: ${p.name}`,
    desc ? `- Mô tả: ${desc}` : "",
    describeLifecycleForCentral(lifecycle),
    formatResearchContextForCentral({ name: p.name, research_context: researchContext }),
    missingQuestion,
    buildAdvice(researchContext, lifecycle),
  ].filter(Boolean)
  return (
    `\n\n---\nDỰ ÁN NGƯỜI DÙNG ĐANG CHỌN (bối cảnh công việc hiện tại — ưu tiên gắn câu trả lời với dự án này khi phù hợp):\n` +
    `${lines.join("\n")}\n\n${PROJECT_UI_GUIDE}`
  )
}

/** Không tra được dự án trong DB, chỉ có tên do giao diện gửi lên. */
export function formatNamedProjectBlockForCentral(name: string): string {
  return `\n\n---\nDỰ ÁN NGƯỜI DÙNG ĐANG CHỌN (bối cảnh công việc hiện tại):\n- Tên dự án: ${name}\n\n${PROJECT_UI_GUIDE}`
}
