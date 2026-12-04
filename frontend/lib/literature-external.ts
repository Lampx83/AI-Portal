// Liên kết mở sang trang tra cứu bên ngoài với cùng từ khoá. Hệ thống không lấy kết quả từ các liên kết này.
// Thuần TypeScript (không React, không import) để thử được bằng node: backend/tests/literature-external.test.ts.

export interface ExternalSearchLink {
  id: "scholar" | "s2" | "connectedpapers" | "researchrabbit"
  label: string
  url: string
}

const enc = encodeURIComponent

/**
 * `query` là truy vấn người dùng gõ; `englishQuery` là từ khoá tiếng Anh nếu hệ thống đã dịch.
 * Google Scholar tìm được tiếng Việt nên giữ nguyên truy vấn; các trang còn lại chủ yếu tiếng Anh.
 */
export function externalSearchLinks(query: string, englishQuery?: string): ExternalSearchLink[] {
  const en = englishQuery?.trim() || query
  return [
    { id: "scholar", label: "Google Scholar", url: `https://scholar.google.com/scholar?q=${enc(query)}` },
    { id: "s2", label: "Semantic Scholar", url: `https://www.semanticscholar.org/search?q=${enc(en)}` },
    { id: "connectedpapers", label: "Connected Papers", url: `https://www.connectedpapers.com/search?q=${enc(en)}` },
    // ResearchRabbit không nhận từ khoá qua liên kết: mở trang chủ.
    { id: "researchrabbit", label: "ResearchRabbit", url: "https://app.researchrabbit.ai/" },
  ]
}

/** Tìm đúng tên bài trên Google Scholar: hay ra bản toàn văn miễn phí hoặc bản thư viện có quyền truy cập. */
export const scholarTitleUrl = (title: string) => `https://scholar.google.com/scholar?q=${enc(`"${title}"`)}`
