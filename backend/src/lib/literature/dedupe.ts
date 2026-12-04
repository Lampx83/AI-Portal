/**
 * Loại trùng bài báo từ nhiều nguồn: theo DOI chuẩn hoá trước, rồi theo tiêu đề chuẩn hoá + (tác giả đầu, năm lệch ≤ 1).
 * Gộp metadata: ưu tiên bản có abstract / truy cập mở / nhiều trích dẫn; ghi danh sách nguồn.
 */
import { firstAuthorSurname, normalizeTitle } from "./normalize"
import type { LitPaper, LitSourceId } from "./types"

const MIN_TITLE_LEN = 12

class UnionFind {
  private p: number[]
  constructor(n: number) {
    this.p = Array.from({ length: n }, (_, i) => i)
  }
  find(x: number): number {
    while (this.p[x] !== x) {
      this.p[x] = this.p[this.p[x]]
      x = this.p[x]
    }
    return x
  }
  union(a: number, b: number): void {
    const ra = this.find(a)
    const rb = this.find(b)
    if (ra !== rb) this.p[Math.max(ra, rb)] = Math.min(ra, rb)
  }
}

function yearsCompatible(a?: number, b?: number): boolean {
  if (a === undefined || b === undefined) return true
  return Math.abs(a - b) <= 1
}

/** Hai bài (khác DOI hoặc thiếu DOI) có phải cùng một công trình không? */
export function sameWork(a: LitPaper, b: LitPaper): boolean {
  if (a.doi && b.doi) return a.doi === b.doi
  const ta = normalizeTitle(a.title)
  const tb = normalizeTitle(b.title)
  if (ta.length < MIN_TITLE_LEN || ta !== tb) return false
  if (!yearsCompatible(a.year, b.year)) return false
  const fa = firstAuthorSurname(a.authors)
  const fb = firstAuthorSurname(b.authors)
  if (fa && fb) return fa === fb
  // Thiếu tác giả ở một bên: chỉ coi là trùng khi tiêu đề đủ dài/đặc trưng.
  return ta.length >= 25
}

function qualityScore(p: LitPaper): number {
  return (
    (p.doi ? 3 : 0) +
    (p.abstract ? 4 : 0) +
    (p.isOpenAccess ? 2 : 0) +
    (p.authors.length ? 1 : 0) +
    (p.venue ? 1 : 0) +
    (p.type !== "preprint" ? 1 : 0) +
    Math.min(3, Math.log10(1 + (p.citationCount ?? 0)))
  )
}

/** Gộp một nhóm bản ghi trùng thành một bài. */
export function mergeGroup(group: LitPaper[]): LitPaper {
  const ordered = [...group].sort((a, b) => qualityScore(b) - qualityScore(a))
  const best = { ...ordered[0] }
  const sources: LitSourceId[] = []
  for (const p of ordered) for (const s of p.sources) if (!sources.includes(s)) sources.push(s)
  for (const p of ordered.slice(1)) {
    if (!best.doi && p.doi) {
      best.doi = p.doi
      best.key = `doi:${p.doi}`
    }
    if (!best.abstract && p.abstract) best.abstract = p.abstract
    if (!best.keywords?.length && p.keywords?.length) best.keywords = p.keywords
    if (!best.storeId && p.storeId) best.storeId = p.storeId
    if (!best.venue && p.venue) best.venue = p.venue
    if (!best.year && p.year) best.year = p.year
    if (best.authors.length === 0 && p.authors.length) best.authors = p.authors
    if (!best.url && p.url) best.url = p.url
    if (!best.oaUrl && p.oaUrl) best.oaUrl = p.oaUrl
    if (!best.language && p.language) best.language = p.language
    if (p.isOpenAccess) best.isOpenAccess = true
    if (p.citationCount !== undefined) best.citationCount = Math.max(best.citationCount ?? 0, p.citationCount)
    // Loại: giữ loại chắc chắn (không suy đoán) nếu bản tốt nhất chỉ suy đoán.
    if (best.typeInferred && !p.typeInferred && p.type !== "preprint") {
      best.type = p.type
      best.typeInferred = false
    }
  }
  // Nếu có bản không phải preprint và bản tốt nhất đang là preprint (cùng công trình đã xuất bản) → lấy loại đã xuất bản.
  if (best.type === "preprint") {
    const pub = ordered.find((p) => p.type !== "preprint")
    if (pub) {
      best.type = pub.type
      best.typeInferred = pub.typeInferred
    }
  }
  if (best.oaUrl || best.isOpenAccess) best.isOpenAccess = true
  best.sources = sources
  return best
}

/** Loại trùng; giữ thứ tự xuất hiện đầu tiên của mỗi nhóm. */
export function dedupePapers(papers: LitPaper[]): LitPaper[] {
  const n = papers.length
  const uf = new UnionFind(n)
  const byDoi = new Map<string, number>()
  const byTitle = new Map<string, number[]>()
  for (let i = 0; i < n; i++) {
    const p = papers[i]
    if (p.doi) {
      const j = byDoi.get(p.doi)
      if (j !== undefined) uf.union(i, j)
      else byDoi.set(p.doi, i)
    }
    const nt = normalizeTitle(p.title)
    if (nt.length >= MIN_TITLE_LEN) {
      const bucket = byTitle.get(nt)
      if (bucket) {
        for (const j of bucket) if (sameWork(p, papers[j])) uf.union(i, j)
        bucket.push(i)
      } else byTitle.set(nt, [i])
    }
  }
  const groups = new Map<number, LitPaper[]>()
  const order: number[] = []
  for (let i = 0; i < n; i++) {
    const r = uf.find(i)
    if (!groups.has(r)) {
      groups.set(r, [])
      order.push(r)
    }
    groups.get(r)!.push(papers[i])
  }
  return order.map((r) => mergeGroup(groups.get(r)!))
}
