/**
 * Nguồn dữ liệu sinh viên của Đại học (CHỈ ĐỌC, chỉ gọi từ máy chủ — khoá không bao giờ ra trình duyệt).
 *
 * Cấu hình (Admin → Settings, đọc qua getSetting):
 *   STUDENT_API_BASE_URL     địa chỉ tra cứu theo mã sinh viên, chứa chỗ giữ chỗ {studentId}
 *   STUDENT_API_KEY          khoá API (nguyên văn giá trị header)
 *   STUDENT_API_AUTH_HEADER  tên header chứa khoá (mặc định `apikey`)
 *   STUDENT_EMAIL_DOMAIN     tên miền email sinh viên; mã sinh viên = phần trước @ (toàn chữ số)
 *   STUDENT_FIELD_MAP        JSON ánh xạ { "<trường chuẩn>": "<đường dẫn trong bản ghi>" };
 *                            bỏ trống → { "program": "StudyProgramName" }
 * Phản hồi: một bản ghi hoặc mảng bản ghi chương trình đào tạo (chương trình chính có CTDT nhỏ nhất).
 * Thiếu {studentId} hoặc STUDENT_EMAIL_DOMAIN → nguồn ở trạng thái "chờ tài liệu" (fetchByEmail ném StudentApiPendingError).
 *
 * Tên miền email là bắt buộc: không có nó thì một email lạ có phần đầu toàn số sẽ lấy được dữ liệu của sinh viên khác.
 * Nơi gọi còn phải kiểm tra tài khoản đã đăng nhập qua SSO.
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
  "secondProgram",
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
  /** Tên miền email sinh viên (chữ thường, không có @). */
  emailDomain: string
}

/** Giao diện nguồn dữ liệu sinh viên. */
export interface StudentSource {
  readonly name: string
  /** Tra theo email (đã chuẩn hoá). Không có → null. */
  fetchByEmail(email: string): Promise<StudentFields | null>
}

/** Lỗi gọi API sinh viên. Thông báo không chứa URL, khoá hay mã sinh viên. */
export class StudentApiError extends Error {
  constructor(readonly code: "auth" | "network" | "http" | "bad_response", message: string) {
    super(message)
    this.name = "StudentApiError"
  }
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
    emailDomain: getSetting("STUDENT_EMAIL_DOMAIN").trim().toLowerCase().replace(/^@/, ""),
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
  for (const k of ["major", "program", "cohort", "level", "classCode", "secondProgram"] as const) if (f[k]) extra[k] = f[k]!
  if (Object.keys(extra).length) imp.student = extra
  return imp
}

let registered: StudentSource | null = null

/** Cắm nguồn thật (khi đã có tài liệu API). */
export function registerStudentSource(src: StudentSource | null): void {
  registered = src
}

/** Mã sinh viên suy từ email: đúng tên miền đã cấu hình và phần trước @ gồm 6–12 chữ số. */
export function studentIdFromEmail(email: string, domain: string): string | null {
  const [local, host, extra] = String(email ?? "").trim().toLowerCase().split("@")
  if (!domain || extra !== undefined || host !== domain.toLowerCase()) return null
  return /^\d{6,12}$/.test(local) ? local : null
}

const DEFAULT_FIELD_MAP: StudentFieldMap = { program: "StudyProgramName" }
const TIMEOUT_MS = 10_000
const MAX_BYTES = 200 * 1024

/** Phản hồi (một bản ghi hoặc mảng chương trình) → trường chuẩn. Thuần. */
export function mapStudentResponse(json: unknown, studentId: string, fieldMap: StudentFieldMap): StudentFields | null {
  const rows = (Array.isArray(json) ? json : [json]).filter((x): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x))
  if (!rows.length) return null
  const order = (r: Record<string, unknown>) => (Number.isFinite(Number(r.CTDT)) ? Number(r.CTDT) : Number.MAX_SAFE_INTEGER)
  rows.sort((a, b) => order(a) - order(b))
  const map = Object.keys(fieldMap).length ? fieldMap : DEFAULT_FIELD_MAP
  const all = rows.map((r) => mapStudentRecord(r, map))
  const f: StudentFields = { ...all[0] }
  if (!Object.keys(f).length) return null
  f.studentCode = studentId
  // tên chương trình thường kết thúc bằng số khoá (vd "... 64E")
  const m = f.program?.match(/^(.*\S)\s+(\d{2})[A-Z]?$/)
  if (m) {
    f.major ||= m[1]
    f.cohort ||= `K${m[2]}`
  }
  const others = [...new Set(all.slice(1).map((x) => x.program).filter((x): x is string => !!x && x !== f.program))]
  if (others.length) f.secondProgram = others.join("; ").slice(0, 200)
  return f
}

export interface StudentDeps {
  fetchImpl?: typeof fetch
}

function httpSource(cfg: StudentSourceConfig, deps: StudentDeps): StudentSource {
  const doFetch = deps.fetchImpl ?? fetch
  return {
    name: "student_api",
    async fetchByEmail(email: string): Promise<StudentFields | null> {
      const id = studentIdFromEmail(email, cfg.emailDomain)
      if (!id) return null
      let res: Response
      let text: string
      try {
        res = await doFetch(cfg.baseUrl.split("{studentId}").join(encodeURIComponent(id)), {
          headers: { [cfg.authHeader]: cfg.apiKey, Accept: "application/json" },
          signal: AbortSignal.timeout(TIMEOUT_MS),
          redirect: "error",
        })
        text = await res.text()
      } catch {
        throw new StudentApiError("network", "Không kết nối được API sinh viên")
      }
      if (res.status === 401 || res.status === 403) throw new StudentApiError("auth", `API sinh viên từ chối khoá (HTTP ${res.status})`)
      // nguồn trả 500 cho mã không tồn tại, nên 400/404/500 đều coi là "không có"
      if (res.status === 400 || res.status === 404 || res.status === 500) return null
      if (!res.ok) throw new StudentApiError("http", `API sinh viên trả HTTP ${res.status}`)
      if (text.length > MAX_BYTES) throw new StudentApiError("bad_response", "Phản hồi API sinh viên quá lớn")
      let json: unknown
      try {
        json = JSON.parse(text)
      } catch {
        throw new StudentApiError("bad_response", "API sinh viên trả dữ liệu không phải JSON")
      }
      return mapStudentResponse(json, id, cfg.fieldMap)
    },
  }
}

export type StudentApiState = "not_configured" | "pending_docs" | "ready"

const isReady = (cfg: StudentSourceConfig) => cfg.baseUrl.includes("{studentId}") && !!cfg.emailDomain && /^https?:\/\//i.test(cfg.baseUrl)

export function getStudentApiState(): StudentApiState {
  if (registered) return "ready"
  const cfg = getStudentSourceConfig()
  if (!cfg) return "not_configured"
  return isReady(cfg) ? "ready" : "pending_docs"
}

/**
 * Nguồn sinh viên hiện hành, hoặc null khi chưa cấu hình.
 * Cấu hình chưa đủ (thiếu {studentId} hoặc tên miền email): trả nguồn "chờ tài liệu".
 */
export function getStudentSource(deps: StudentDeps = {}): StudentSource | null {
  if (registered) return registered
  const cfg = getStudentSourceConfig()
  if (!cfg) return null
  if (isReady(cfg)) return httpSource(cfg, deps)
  return {
    name: "student_api",
    async fetchByEmail(): Promise<StudentFields | null> {
      throw new StudentApiPendingError()
    },
  }
}
