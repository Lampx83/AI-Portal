// Gói kết quả tra cứu gửi sang công cụ trắc lượng thư mục (BiblioMap). Hai bên cùng nguồn gốc trang nên trao qua sessionStorage:
// công cụ đọc gói này sau khi tải xong dữ liệu của nó rồi lập dự án mới.
// Thuần TypeScript để thử được bằng node: backend/tests/literature-export.test.ts.

export const BIBLIOMAP_TOOL_ALIAS = "bibliomap"
export const BIBLIOMAP_IMPORT_KEY = "portal:bibliomap-import"

export interface HandoffSourcePaper {
  title: string
  authors: string[]
  year?: number
  venue?: string
  doi?: string
  abstract?: string
  keywords?: string[]
  citationCount?: number
  sources: string[]
}

export interface BibliomapImportPaper {
  title: string
  authors: string[]
  year: number
  journal?: string
  doi?: string
  abstract?: string
  /** Từ khoá do cơ sở dữ liệu gán, không phải từ khoá tác giả đặt. */
  indexKeywords: string[]
  citations: number
  source: string
}

export interface BibliomapImport {
  v: 1
  name: string
  topic: string
  createdAt: string
  papers: BibliomapImportPaper[]
}

export function buildBibliomapImport(query: string, items: readonly HandoffSourcePaper[], sourceName: (id: string) => string, createdAt: string): BibliomapImport {
  const topic = query.replace(/\s+/g, " ").trim()
  const papers = items
    .filter((p) => p.title.trim())
    .map((p) => {
      const out: BibliomapImportPaper = {
        title: p.title,
        authors: p.authors,
        year: p.year ?? 0,
        indexKeywords: p.keywords ?? [],
        citations: p.citationCount ?? 0,
        source: p.sources.map(sourceName).join(", "),
      }
      if (p.venue) out.journal = p.venue
      if (p.doi) out.doi = p.doi
      if (p.abstract) out.abstract = p.abstract
      return out
    })
  return { v: 1, name: topic.slice(0, 120), topic, createdAt, papers }
}
