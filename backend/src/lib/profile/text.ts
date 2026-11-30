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
