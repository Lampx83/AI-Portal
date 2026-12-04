// Trình bày ô tìm chung: bảng / lưới, số bộ lọc đang bật, xem riêng một nguồn.
// Thuần TypeScript để thử được bằng node: backend/tests/literature-view.test.ts.

export type ResultView = "table" | "grid"

/** Mặc định là bảng như kho bài báo; giá trị lạ lưu trong trình duyệt thì bỏ. */
export const parseResultView = (v: string | null | undefined): ResultView => (v === "grid" ? "grid" : "table")

export interface FilterState {
  hasProject: boolean
  hasStage: boolean
  oaOnly: boolean
  yearFrom: string
  yearTo: string
  types: readonly string[]
  /** Số nguồn đang chọn trên số nguồn dùng được; null khi chưa có danh sách. */
  sources: { chosen: number; total: number } | null
}

/** Số bộ lọc đang bật, hiện trên nút lọc để không tìm nhầm khi hộp lọc đã gập. */
export function activeFilterCount(f: FilterState): number {
  const on = [f.hasProject, f.hasStage, f.oaOnly, !!(f.yearFrom || f.yearTo), f.types.length > 0, !!f.sources && f.sources.chosen < f.sources.total]
  return on.filter(Boolean).length
}

/** Bấm vào một nguồn trên thanh kết quả: chỉ xem nguồn đó; bấm lại thì về mọi nguồn đang chọn. */
export function onlySource<T extends string>(active: readonly T[], current: T | null, clicked: string): T | null {
  if (clicked === current) return null
  return active.find((x) => x === clicked) ?? current
}

/** Chỉ nguồn trả lời được mới lên thanh kết quả; nguồn lỗi hay quá chậm thì ẩn đi cho đỡ vướng. */
export const answeredSources = <T extends { ok: boolean }>(statuses: readonly T[]): T[] => statuses.filter((s) => s.ok)

/** Không nguồn nào trả lời thì «không có kết quả» sẽ gây hiểu nhầm: cần nói là tra cứu không được. */
export const allSourcesFailed = (statuses: readonly { ok: boolean }[]): boolean => statuses.length > 0 && statuses.every((s) => !s.ok)
