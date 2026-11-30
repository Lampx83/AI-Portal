/**
 * KHUNG cho API sinh viên của Đại học — TODO: CHỜ TÀI LIỆU API từ chủ dự án.
 *
 * Hiện CHƯA BIẾT: địa chỉ endpoint, cách truy vấn (theo email? theo mã sinh viên?), định dạng phản hồi, tên trường.
 * Vì vậy file này CHỈ cung cấp:
 *   - giao diện `StudentSource` để cắm nguồn thật sau này;
 *   - các khoá cấu hình (getSetting): STUDENT_API_BASE_URL, STUDENT_API_KEY,
 *     STUDENT_API_AUTH_HEADER (mặc định `apikey`), STUDENT_FIELD_MAP (JSON);
 *   - hàm thuần ánh xạ bản ghi nguồn → trường chuẩn của mình theo bảng ánh xạ cấu hình được (STUDENT_FIELD_MAP),
 *     KHÔNG có tên trường nào được đoán sẵn — chưa cấu hình ánh xạ thì không ánh xạ gì.
 *
 * Bảng ánh xạ: { "<trường chuẩn>": "<đường dẫn trong bản ghi nguồn>" }, đường dẫn chấm được (vd "thongTin.maSV").
 * Trường chuẩn hỗ trợ: studentCode, fullName, email, faculty, major, program, cohort, level, status, classCode.
 *
 * Chưa có triển khai thật: `getStudentSource()` trả một nguồn mà `fetchByEmail` ném StudentApiPendingError;
 * khi có tài liệu, viết lớp triển khai StudentSource và gọi `registerStudentSource(impl)` (hoặc thay thân `createStudentSource`).
 */
import { getSetting } from "../settings"
import type { ImportedProfile } from "./types"

export const STUDENT_CANONICAL_FIELDS = [
  "studentCode",
  "fullName",
  "email",
  "faculty",
  "major",
  "program",
  "cohort",
  "level",
  "status",
  "classCode",
] as const
export type StudentCanonicalField = (typeof STUDENT_CANONICAL_FIELDS)[number]

export type StudentFieldMap = Partial<Record<StudentCanonicalField, string>>

/** Bản ghi sinh viên sau ánh xạ (mọi trường tuỳ chọn). */
export type StudentFields = Partial<Record<StudentCanonicalField, string>>

export interface StudentSourceConfig {
  baseUrl: string
  apiKey: string
  /** Tên header chứa khoá (mặc định `apikey`). */
  authHeader: string
  fieldMap: StudentFieldMap
}

/** Giao diện nguồn dữ liệu sinh viên. */
export interface StudentSource {
  readonly name: string
  /** Tra theo email (đã chuẩn hoá). Không có → null. */
  fetchByEmail(email: string): Promise<StudentFields | null>
}

export class StudentApiPendingError extends Error {
  constructor() {
    super("API sinh viên chưa được tích hợp (chờ tài liệu API từ chủ dự án)")
    this.name = "StudentApiPendingError"
  }
}

const HEADER_NAME_RE = /^[A-Za-z0-9-]{1,64}$/

/** Phân tích STUDENT_FIELD_MAP (JSON). Bỏ qua khoá lạ và giá trị không phải chuỗi; JSON hỏng → {}. */
export function parseFieldMap(raw: string | undefined | null): StudentFieldMap {
  if (!raw || !raw.trim()) return {}
  let obj: unknown
  try {
    obj = JSON.parse(raw)
  } catch {
    return {}
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return {}
  const out: StudentFieldMap = {}
  for (const f of STUDENT_CANONICAL_FIELDS) {
    const v = (obj as Record<string, unknown>)[f]
    if (typeof v === "string" && /^[\w.\-\[\]]{1,120}$/.test(v.trim())) out[f] = v.trim()
  }
  return out
}

/** Đọc cấu hình; null nếu thiếu base URL hoặc khoá. */
export function getStudentSourceConfig(): StudentSourceConfig | null {
  const baseUrl = getSetting("STUDENT_API_BASE_URL").trim().replace(/\/+$/, "")
  const apiKey = getSetting("STUDENT_API_KEY").trim()
  if (!baseUrl || !apiKey || !/^https?:\/\/[^\s]+$/i.test(baseUrl)) return null
  const h = getSetting("STUDENT_API_AUTH_HEADER", "apikey").trim()
  return {
    baseUrl,
    apiKey,
    authHeader: HEADER_NAME_RE.test(h) ? h : "apikey",
    fieldMap: parseFieldMap(getSetting("STUDENT_FIELD_MAP")),
  }
}

function pick(obj: unknown, path: string): unknown {
  let cur: unknown = obj
  for (const seg of path.replace(/\[(\d+)\]/g, ".$1").split(".")) {
    if (!seg) continue
    if (cur === null || typeof cur !== "object") return undefined
    if (seg === "__proto__" || seg === "constructor" || seg === "prototype") return undefined
    cur = (cur as Record<string, unknown>)[seg]
  }
  return cur
}

/** Ánh xạ thuần: bản ghi nguồn + bảng ánh xạ → trường chuẩn (chuỗi gọn, ≤200 ký tự). */
export function mapStudentRecord(raw: unknown, map: StudentFieldMap): StudentFields {
  const out: StudentFields = {}
  if (!raw || typeof raw !== "object") return out
  for (const f of STUDENT_CANONICAL_FIELDS) {
    const path = map[f]
    if (!path) continue
    const v = pick(raw, path)
    let s: string | undefined
    if (typeof v === "string") s = v
    else if (typeof v === "number" && Number.isFinite(v)) s = String(v)
    if (s === undefined) continue
    // eslint-disable-next-line no-control-regex
    s = s.replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim().slice(0, 200)
    if (s) out[f] = s
  }
  return out
}

/** Chuyển trường sinh viên đã ánh xạ thành hồ sơ nhập chuẩn (role = student). */
export function studentFieldsToImported(f: StudentFields): ImportedProfile {
  const imp: ImportedProfile = { role: "student", source: "student_api" }
  if (f.faculty) imp.unit = f.faculty
  if (f.studentCode) imp.employeeCode = f.studentCode
  if (f.status) imp.employmentStatus = f.status
  const extra: Record<string, string> = {}
  for (const k of ["major", "program", "cohort", "level", "classCode"] as const) if (f[k]) extra[k] = f[k]!
  if (Object.keys(extra).length) imp.student = extra
  return imp
}

let registered: StudentSource | null = null

/** Cắm nguồn thật (khi đã có tài liệu API). */
export function registerStudentSource(src: StudentSource | null): void {
  registered = src
}

/**
 * Nguồn sinh viên hiện hành, hoặc null khi chưa cấu hình.
 * Khi đã cấu hình nhưng chưa có triển khai: trả nguồn "chờ tài liệu" (fetchByEmail ném StudentApiPendingError).
 */
export function getStudentSource(): StudentSource | null {
  if (registered) return registered
  const cfg = getStudentSourceConfig()
  if (!cfg) return null
  return {
    name: "student_api",
    async fetchByEmail(): Promise<StudentFields | null> {
      // TODO(chờ tài liệu API sinh viên): gọi cfg.baseUrl bằng header cfg.authHeader = cfg.apiKey,
      // rồi mapStudentRecord(phanHoi, cfg.fieldMap). Chưa biết định dạng nên KHÔNG đoán.
      throw new StudentApiPendingError()
    },
  }
}
