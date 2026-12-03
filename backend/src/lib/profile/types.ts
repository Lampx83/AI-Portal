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

/** Dữ liệu nhập chuẩn hoá (cột user_research_profiles.imported). Mọi trường đều tuỳ chọn. */
export interface ImportedProfile {
  role: ProfileRole
  /** Nguồn: hrm | student_api. */
  source: string
  /** Đơn vị công tác / khoa (tên hiển thị). */
  unit?: string
  /** Đơn vị trực thuộc của `unit` (nếu danh mục đơn vị cho biết). */
  parentUnit?: string
  /** Chức danh nghề nghiệp (vd giảng viên chính). */
  title?: string
  /** Chức vụ. */
  position?: string
  /** Học hàm (GS/PGS…) — giá trị nguyên văn từ HRM. */
  academicRank?: string
  /** Học vị (Tiến sĩ/Thạc sĩ…) — giá trị nguyên văn từ HRM. */
  academicDegree?: string
  /** Mã viên chức (MaQuanLy) hoặc mã sinh viên. */
  employeeCode?: string
  /** Tình trạng làm việc nguyên văn từ HRM (TinhTrang). */
  employmentStatus?: string
  publications?: ImportedPublications
  /** Công trình mới nhất (tối đa 12). */
  works?: ImportedWork[]
  /** Tổng số công trình tìm được trong khoảng thời gian đã nạp. */
  worksTotal?: number
  /** Trường mở rộng của sinh viên (khoa, ngành, khoá, hệ…) khi API sinh viên được nối. */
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
  declared: DeclaredProfile
  declaredUpdatedAt: string | null
  completeness: Completeness
  /** Từ bảng users: tên đơn vị (departments), chức danh người dùng đã tự đặt — dùng làm dự phòng khi chưa có dữ liệu nhập. */
  userUnit?: string
  userPosition?: string
}
