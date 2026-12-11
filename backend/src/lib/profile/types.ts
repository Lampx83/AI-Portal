/**
 * Kiểu dữ liệu hồ sơ nghiên cứu (mảng P).
 *  - imported: dữ liệu nhập từ nguồn ngoài (HRM cho giảng viên/viên chức, API sinh viên sau này). Người dùng chỉ đọc.
 *  - declared: người dùng tự khai theo danh mục (catalog.ts). Sửa được.
 */

export type ProfileRole = "student" | "lecturer" | "unknown"

/** Số liệu công bố gần đây suy từ báo cáo chỉ số NCKH của HRM. */
export interface ImportedPublications {
  /** Mốc thời gian của kỳ báo cáo (YYYY-MM-DD). */
  periodFrom: string
  periodTo: string
  /** Tổng số công bố trong kỳ (SoCongBoTrongKy). */
  count: number
  /** Số bài thuộc nhóm Q1–Q2 trong kỳ (SoBaiQ1Q2). */
  q1q2: number
}

/** Một công trình khoa học lấy từ dữ liệu nghiên cứu của HRM. */
export interface ImportedWork {
  kind: "article" | "conference" | "project" | "book"
  title: string
  venue?: string
  year?: number
}

/** Bằng chứng nghiên cứu dạng số đếm (từ toàn bộ dữ liệu nhân sự), dùng để tự điền hồ sơ. */
export interface ResearchRecord {
  /** Số đề tài đã tham gia (kể cả chủ trì). */
  projects: number
  projectsLed: number
  /** Số bài trên tạp chí thuộc Scopus/WoS. */
  indexed: number
  /** Số bài (tạp chí, hội thảo) quốc tế. */
  international: number
  domestic: number
  /** Năm của công trình đầu tiên được ghi nhận. */
  firstYear?: number
}

/** Lý do một mục được hệ thống tự điền. */
export interface AutoBasis {
  vi: string
  en: string
}

/**
 * Dữ liệu nhập chuẩn hoá (cột user_research_profiles.imported). Mọi trường đều tuỳ chọn.
 * Nguyên tắc tối thiểu: chỉ thêm trường mà việc cá nhân hoá thật sự dùng. KHÔNG lưu mã số, chức vụ, ngạch/hạng,
 * tình trạng làm việc/học tập, điểm, hay thông tin cá nhân (ngày sinh, giấy tờ, liên lạc, địa chỉ, lương).
 */
export interface ImportedProfile {
  role: ProfileRole
  /** Nguồn: hrm | student_api. */
  source: string
  /** Có chức danh giảng dạy (chỉ cờ đúng/sai, dùng để điền hồ sơ cơ bản khi đang trống). */
  teaching?: boolean
  /** Đơn vị công tác / khoa (tên hiển thị). */
  unit?: string
  /** Học hàm (GS/PGS…) — giá trị nguyên văn từ HRM. */
  academicRank?: string
  /** Học vị (Tiến sĩ/Thạc sĩ…) — giá trị nguyên văn từ HRM. */
  academicDegree?: string
  publications?: ImportedPublications
  /** Công trình mới nhất (tối đa 12). */
  works?: ImportedWork[]
  /** Tổng số công trình tìm được trong khoảng thời gian đã nạp. */
  worksTotal?: number
  record?: ResearchRecord
  /** Người học: major, program, cohort, secondProgram. */
  student?: Record<string, string>
}

/** Giá trị tự khai: id trường → chuỗi | mảng chuỗi | số. */
export type DeclaredValue = string | string[] | number
export type DeclaredProfile = Record<string, DeclaredValue>

export interface Completeness {
  /** 0..100, làm tròn. */
  percent: number
  filled: number
  total: number
  /** id các trường áp dụng nhưng còn trống (theo thứ tự danh mục). */
  missing: string[]
  /** Trong số đó, trường đánh dấu bắt buộc. */
  missingRequired: string[]
}

export interface ResearchProfile {
  userId: string
  role: ProfileRole
  imported: ImportedProfile | null
  importedSource: string | null
  importedAt: string | null
  /** Hồ sơ đang dùng: người dùng khai, cộng các mục hệ thống tự điền mà người dùng chưa sửa hay xoá. */
  declared: DeclaredProfile
  declaredUpdatedAt: string | null
  /** Id các mục trong declared do hệ thống tự điền. */
  autoFields?: string[]
  autoBasis?: Record<string, AutoBasis>
  completeness: Completeness
  /** Từ bảng users: tên đơn vị (departments), chức danh người dùng đã tự đặt — dùng làm dự phòng khi chưa có dữ liệu nhập. */
  userUnit?: string
  userPosition?: string
}
