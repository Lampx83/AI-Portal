import type { ReactNode } from "react"

/** Khung trang trong ẩn phần tràn, nên trang nội dung dài phải tự có vùng cuộn: bọc nội dung trang bằng thành phần này. */
export function ScrollPage({ children }: { children: ReactNode }) {
  return (
    <div data-testid="scroll-page" className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
      {children}
    </div>
  )
}
