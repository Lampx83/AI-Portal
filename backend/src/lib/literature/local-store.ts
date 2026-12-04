/**
 * Địa chỉ kho bài báo chạy ngay trong hệ thống (công cụ bài báo được gắn vào cùng máy chủ).
 * lib/mounted-apps báo cho nguồn «store» biết khi công cụ được gắn/gỡ; tách riêng để lib/literature không phụ thuộc phần gắn app.
 */
export const PAPER_STORE_APP_ALIAS = "paperfinder"

let localUrl = ""

export function setLocalPaperStore(url: string): void {
  localUrl = url
}

export function getLocalPaperStore(): string {
  return localUrl
}

/** Gọi mỗi khi một app nhúng được gắn (`mounted = true`) hoặc gỡ. */
export function notePaperStoreApp(alias: string, mounted: boolean, port: string): void {
  if (alias.trim().toLowerCase() !== PAPER_STORE_APP_ALIAS) return
  setLocalPaperStore(mounted ? `http://127.0.0.1:${port}/api/apps/${PAPER_STORE_APP_ALIAS}/api/papers` : "")
}
