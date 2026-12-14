/**
 * Kiểu dữ liệu cho tra cứu bài báo nhiều nguồn (lib/literature).
 */
import type { ExperimentArm, PersonalContext, StageId } from "../personalization/types"

export type LitType = "review" | "empirical" | "method" | "preprint" | "book" | "other"
export const LIT_TYPES: readonly LitType[] = ["review", "empirical", "method", "preprint", "book", "other"]

export type LitSourceId = "store" | "semanticscholar" | "openalex" | "crossref" | "arxiv" | "core" | "europepmc" | "library"
export const LIT_SOURCE_IDS: readonly LitSourceId[] = ["store", "openalex", "crossref", "europepmc", "arxiv", "semanticscholar", "core", "library"]

export function isLitSourceId(v: unknown): v is LitSourceId {
  return typeof v === "string" && (LIT_SOURCE_IDS as readonly string[]).includes(v)
}
export function isLitType(v: unknown): v is LitType {
  return typeof v === "string" && (LIT_TYPES as readonly string[]).includes(v)
}

export interface LitPaper {
  /** "doi:<doi chuẩn hoá>" nếu có DOI, ngược lại "<nguồn>:<id>". */
  key: string
  doi?: string
  title: string
  authors: string[]
  year?: number
  venue?: string
  abstract?: string
  /** Từ khoá chỉ mục do nguồn gán (nếu có), dùng cho phân tích trắc lượng. */
  keywords?: string[]
  citationCount?: number
  /** "Miễn phí công khai" theo cờ truy cập mở của nguồn (khác với "miễn phí nhờ thư viện mua"). */
  isOpenAccess: boolean
  oaUrl?: string
  url?: string
  type: LitType
  /** true nếu `type` do quy tắc từ khoá suy đoán (nguồn không cho sẵn). */
  typeInferred?: boolean
  /** Mã ngôn ngữ ISO ngắn ("en", "vi"…) nếu biết. */
  language?: string
  sources: LitSourceId[]
  /** Số thứ tự trong kho bài báo của hệ thống, để mở chi tiết ngay trong kho. */
  storeId?: string
}

export interface SourceSearchOptions {
  /** Số kết quả tối đa lấy từ nguồn. */
  limit: number
  yearFrom?: number
  yearTo?: number
  oaOnly?: boolean
  /** Bản dịch của câu tìm, cho nguồn tìm bằng câu gốc nhưng cần cả hai ngôn ngữ. */
  altQuery?: string
}

export type SourceErrorCode = "needs_key" | "rate_limited" | "timeout" | "disabled" | "circuit_open" | "http" | "parse" | "network"

export interface LitSource {
  id: LitSourceId
  label: string
  /** true: không có khoá thì KHÔNG gọi (nguồn trả 429 nếu không khoá). */
  requiresKey: boolean
  /** Có khoá/URL cấu hình chưa (không lộ giá trị). */
  isConfigured(): boolean
  /** Gợi ý khi chưa cấu hình (tên khoá ở Admin → Settings). */
  settingKeys: string[]
  /** Số kết quả lấy tối đa nếu khác mức chung. */
  limit?: number
  /** true: dữ liệu ở ngay trong hệ thống, không lưu đệm. */
  live?: boolean
  search(query: string, opts: SourceSearchOptions): Promise<LitPaper[]>
}

export interface SourceStatus {
  source: LitSourceId
  label: string
  ok: boolean
  count: number
  /** Thông báo ngắn thân thiện, không chứa khoá. */
  error?: string
  code?: SourceErrorCode
  cached?: boolean
  ms?: number
}

export type SourceStatusLite = Pick<SourceStatus, "source" | "label" | "ok" | "count" | "error" | "code" | "cached" | "ms">

export interface SearchFilters {
  oaOnly?: boolean
  yearFrom?: number
  yearTo?: number
  types?: LitType[]
}

export interface RankedPaper extends LitPaper {
  score: number
  reasons: string[]
  /** Chỉ ở phần gợi ý khi bật so gần nghĩa (semantic.ts). */
  similarity?: number
  /** Không trùng chữ với chủ đề nhưng rất gần nghĩa. */
  nearMeaning?: boolean
  /** Thứ tự trong nguồn khi bật so gần nghĩa: số lớn đứng trước. */
  meaningOrder?: number
}

export interface SearchRequest {
  query: string
  filters: SearchFilters
  sources?: LitSourceId[]
  page: number
  pageSize: number
  /** true: trả trọn tập đã gộp (tối đa EXPORT_LIMIT) để chuyển sang công cụ phân tích, bỏ qua phân trang. */
  everything?: boolean
  arm: ExperimentArm
  stage?: StageId
  personal?: PersonalContext
  /** Tạp chí mục tiêu của dự án (nếu có) — dùng ở giai đoạn Viết/Công bố. */
  targetVenue?: string
}

export interface SearchResponse {
  items: RankedPaper[]
  total: number
  page: number
  pageSize: number
  arm: ExperimentArm
  sourceStatus: SourceStatus[]
  translatedQuery?: string
}
