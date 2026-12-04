/**
 * Nguồn quản trị viên tạm tắt (đang chậm hoặc bị từ chối): không tìm ở đó và không hiện trên giao diện.
 * LITERATURE_DISABLED_SOURCES = các mã nguồn cách nhau bằng dấu phẩy, ví dụ "europepmc,semanticscholar"; "none" = không tắt gì.
 */
import { getSetting } from "../settings"
import { isLitSourceId, type LitSourceId } from "./types"

export function disabledSourceIds(): Set<LitSourceId> {
  return new Set(getSetting("LITERATURE_DISABLED_SOURCES").toLowerCase().split(/[\s,;]+/).filter(isLitSourceId))
}

export function enabledSources<T extends { id: LitSourceId }>(sources: T[]): T[] {
  const off = disabledSourceIds()
  return sources.filter((s) => !off.has(s.id))
}
