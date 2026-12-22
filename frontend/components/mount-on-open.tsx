"use client"

import { useRef, type ReactNode } from "react"

/**
 * Chỉ dựng hộp thoại từ lần mở đầu tiên rồi giữ lại (giữ dữ liệu đang nhập và hiệu ứng đóng).
 * Đi cùng next/dynamic: khách chỉ xem trang không phải tải mã của các hộp thoại chưa mở.
 */
export function MountOnOpen({ open, children }: { open: boolean; children: ReactNode }) {
  const opened = useRef(false)
  if (open) opened.current = true
  return opened.current ? <>{children}</> : null
}
