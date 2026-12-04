/**
 * Khi một tên miền có nhiều địa chỉ, Node chỉ chờ mỗi địa chỉ 250 ms rồi chuyển sang địa chỉ khác.
 * Máy chủ không có IPv6 và đường truyền quốc tế chậm (kết nối mất 1–2 giây) thì mọi địa chỉ đều «hết giờ»,
 * lời gọi ra ngoài hỏng ngẫu nhiên dù dịch vụ vẫn chạy. Cho mỗi địa chỉ thêm thời gian.
 */
import net from "net"

export const CONNECT_ATTEMPT_MS = 3_000

export function relaxConnectAttempts(): void {
  if (net.getDefaultAutoSelectFamilyAttemptTimeout() < CONNECT_ATTEMPT_MS) net.setDefaultAutoSelectFamilyAttemptTimeout(CONNECT_ATTEMPT_MS)
}
