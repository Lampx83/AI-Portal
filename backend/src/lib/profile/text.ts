/** Tiện ích văn bản dùng chung cho hồ sơ (thuần, không phụ thuộc DB). */

/** Bỏ dấu tiếng Việt, chữ thường, gọn khoảng trắng/dấu câu — dùng để so khớp văn bản và tạo khoá (KHÔNG dùng để ghép người dùng). */
export function foldText(v: unknown): string {
  const s = typeof v === "string" ? v : typeof v === "number" ? String(v) : ""
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
}

/** Bỏ ký tự điều khiển, gộp khoảng trắng, cắt hai đầu. */
export function cleanText(v: string): string {
  // eslint-disable-next-line no-control-regex
  return v.replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim()
}

/**
 * Tên ngành lấy từ hệ thống đào tạo thường kèm loại chương trình, mã chương trình và chữ viết tắt
 * («QT Kinh doanh quốc tế TT», «Marketing - EP19», «… CLC»). Những phần đó làm lệch tra cứu theo ngành.
 */
export function cleanMajorName(raw: string): string {
  const original = cleanText(raw)
  const s = original
    .replace(/\s+(?:đào tạo bằng tiếng Anh|[Tt]ích hợp (?:chứng chỉ|[A-Z]{3,}))(?!\p{L}).*$/u, "")
    .replace(/\s*\([A-Za-z0-9 -]{2,12}\)/g, "")
    .replace(/^EP\d+(?:-\d+)*-\s*/, "")
    .replace(/(?:\s*-)?\s*\bEP(?:\d+|MP)\b/g, "")
    .replace(/^POHE\s+/, "")
    .replace(/\s*-\s*Khóa$/, "")
    .replace(/(?:\s+(?:CLC|TT))+$/, "")
    .replace(/\bQTKD\b/g, "Quản trị kinh doanh")
    .replace(/\bQT\b/g, "Quản trị")
    .replace(/\bDN\b/g, "doanh nghiệp")
    .replace(/\bKD\b/g, "kinh doanh")
    .trim()
  return s || original
}
