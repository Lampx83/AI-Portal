/**
 * Trang trí ngày lễ: public/le-hoi.js tự bật và tự tắt theo ngày, người dùng tắt được trên thiệp.
 * Mỗi nơi triển khai chọn bộ hình riêng bằng PORTAL_HOLIDAY_SET (tên tệp trong public/le-hoi-rieng/, không có đuôi).
 * Để trống thì dùng bộ hình mặc định; "off" là tắt hẳn.
 */

/** Không trang trí trang quản trị, cài đặt, trang nhúng và công cụ cần tập trung (học bài, trắc nghiệm, nhập điểm). */
export const HOLIDAY_SKIP = "(^|/)(admin|setup|embed|assistant-embed|widget-embed|tools/hoclieu|tools/mbti-career-neu|tools/quy-doi)(/|$)"

export function holidayScripts(set: string | undefined = process.env.PORTAL_HOLIDAY_SET): string[] {
  const name = (set || "").trim().toLowerCase()
  if (name === "off") return []
  return /^[a-z0-9-]+$/.test(name) ? [`/le-hoi-rieng/${name}.js`, "/le-hoi.js"] : ["/le-hoi.js"]
}
