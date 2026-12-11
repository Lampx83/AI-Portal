/**
 * Client + ánh xạ dữ liệu API nhân sự HRM của Đại học (CHỈ ĐỌC, chỉ gọi từ máy chủ — khoá không bao giờ ra trình duyệt).
 *
 * Cấu hình (Admin → Settings, đọc qua getSetting):
 *   HRM_API_BASE_URL  địa chỉ gốc dịch vụ HRM (http/https)
 *   HRM_API_KEY       khoá API, gửi qua header `apikey` (KHÔNG dùng Bearer — xem docs của HRM)
 * Chưa cấu hình → getHrmConfig() trả null, các hàm gọi ngoài ném HrmError("not_configured") để nơi gọi xử lý gọn.
 *
 * Định dạng (theo tài liệu dev HRM, khảo sát 08–09/2026): mọi endpoint trả { success, message, items[] }.
 *   POST /api/HRMApi/Get_DanhSachVienChuc   body {"email":""}   (email rỗng = toàn bộ)
 *   GET  /api/HRMApi/Get_DanhSachTrinhDoChucDanh
 *   GET  /api/HRMApi/Get_DanhSachDonVi
 *   POST /api/NCKHApi/Get_BaoCaoChiSoNCKH  body {ngayBatDau, ngayKetThuc}
 *
 * CHƯA XÁC MINH (không có dữ liệu thật để đối chiếu):
 *   - Khoá ghép báo cáo NCKH: SoHieuCongChuc ↔ MaQuanLy. Mã chỉ coi là khớp khi họ tên (bỏ dấu, không phân biệt hoa/thường)
 *     cũng trùng; lệch tên thì KHÔNG gắn số liệu công bố.
 *   - DonViCongTac là tên hay mã đơn vị: hàm ánh xạ thử cả hai với danh mục đơn vị.
 *   - Giá trị cụ thể của HocHam/HocVi/TinhTrang: giữ nguyên văn, không chuẩn hoá.
 *
 * Quyền riêng tư: không log email/họ tên/khoá; thông báo lỗi không chứa URL.
 */
import { getSetting } from "../settings"
import type { ImportedProfile, ImportedWork, ResearchRecord } from "./types"
import { foldText } from "./text"

// ───────────────────────── cấu hình + client ─────────────────────────

export interface HrmConfig {
  baseUrl: string
  apiKey: string
}

/** Trả null nếu thiếu cấu hình hoặc địa chỉ không phải http(s). */
export function getHrmConfig(): HrmConfig | null {
  const baseUrl = getSetting("HRM_API_BASE_URL").trim().replace(/\/+$/, "")
  const apiKey = getSetting("HRM_API_KEY").trim()
  if (!baseUrl || !apiKey || !/^https?:\/\/[^\s]+$/i.test(baseUrl)) return null
  return { baseUrl, apiKey }
}

export type HrmErrorCode = "not_configured" | "timeout" | "network" | "http" | "too_large" | "bad_response"

export class HrmError extends Error {
  readonly code: HrmErrorCode
  readonly status?: number
  constructor(code: HrmErrorCode, message: string, status?: number) {
    super(message)
    this.name = "HrmError"
    this.code = code
    this.status = status
  }
}

/** Tóm tắt lỗi để trả cho admin: không chứa URL/khoá. */
export function describeHrmError(e: unknown): { code: string; status?: number; message: string } {
  if (e instanceof HrmError) {
    if (e.code === "http" && (e.status === 401 || e.status === 403)) {
      return { code: e.code, status: e.status, message: "HRM từ chối khoá API (HTTP " + e.status + "). Kiểm tra HRM_API_KEY; HRM dùng header apikey, không dùng Bearer." }
    }
    return { code: e.code, status: e.status, message: e.message }
  }
  return { code: "network", message: "Không gọi được HRM" }
}

export interface HrmRequestOptions {
  method?: "GET" | "POST"
  body?: unknown
  timeoutMs?: number
  /** Giới hạn kích thước phản hồi (byte). */
  maxBytes?: number
  /** Số lần thử lại thêm (mặc định 2 → tối đa 3 lần gọi). */
  retries?: number
}

export interface HrmDeps {
  fetchImpl?: typeof fetch
  sleep?: (ms: number) => Promise<void>
}

export const HRM_DEFAULT_TIMEOUT_MS = 20_000
export const HRM_DEFAULT_MAX_BYTES = 25 * 1024 * 1024
const RETRY_BASE_MS = 400

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

async function readLimited(res: Response, maxBytes: number): Promise<string> {
  const declared = Number(res.headers.get("content-length") || 0)
  if (declared > maxBytes) throw new HrmError("too_large", "Phản hồi HRM quá lớn")
  if (!res.body) {
    const t = await res.text()
    if (Buffer.byteLength(t, "utf8") > maxBytes) throw new HrmError("too_large", "Phản hồi HRM quá lớn")
    return t
  }
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel().catch(() => {})
      throw new HrmError("too_large", "Phản hồi HRM quá lớn")
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString("utf8")
}

/** Rút mảng items từ phản hồi { success, message, items[] }; ném bad_response nếu sai dạng. */
export function parseHrmItems(json: unknown): Record<string, unknown>[] {
  if (!json || typeof json !== "object") throw new HrmError("bad_response", "HRM trả dữ liệu không đúng dạng")
  const o = json as { success?: unknown; items?: unknown }
  if (o.success === false) throw new HrmError("bad_response", "HRM báo không thành công")
  if (!Array.isArray(o.items)) throw new HrmError("bad_response", "HRM trả dữ liệu không đúng dạng")
  return o.items.filter((x): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x))
}

/** Gọi một endpoint HRM, trả về mảng items. Thử lại khi lỗi mạng/timeout/5xx/429. */
export async function hrmRequest(
  cfg: HrmConfig,
  path: string,
  opts: HrmRequestOptions = {},
  deps: HrmDeps = {}
): Promise<Record<string, unknown>[]> {
  const doFetch = deps.fetchImpl ?? fetch
  const sleep = deps.sleep ?? defaultSleep
  const timeoutMs = opts.timeoutMs ?? HRM_DEFAULT_TIMEOUT_MS
  const maxBytes = opts.maxBytes ?? HRM_DEFAULT_MAX_BYTES
  const retries = Math.max(0, Math.min(2, opts.retries ?? 2))
  const method = opts.method ?? "GET"
  const url = `${cfg.baseUrl}${path.startsWith("/") ? "" : "/"}${path}`

  let last: HrmError = new HrmError("network", "Không gọi được HRM")
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt > 0) await sleep(RETRY_BASE_MS * attempt)
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), timeoutMs)
    try {
      const headers: Record<string, string> = { apikey: cfg.apiKey, Accept: "application/json" }
      if (method === "POST") headers["Content-Type"] = "application/json"
      const res = await doFetch(url, {
        method,
        headers,
        body: method === "POST" ? JSON.stringify(opts.body ?? {}) : undefined,
        signal: ctl.signal,
        redirect: "error",
      })
      if (!res.ok) {
        const err = new HrmError("http", `HRM trả HTTP ${res.status}`, res.status)
        if (res.status >= 500 || res.status === 429) {
          last = err
          await res.body?.cancel().catch(() => {})
          continue
        }
        await res.body?.cancel().catch(() => {})
        throw err // 4xx khác: không thử lại
      }
      const text = await readLimited(res, maxBytes)
      let json: unknown
      try {
        json = JSON.parse(text)
      } catch {
        throw new HrmError("bad_response", "HRM trả dữ liệu không phải JSON")
      }
      return parseHrmItems(json)
    } catch (e) {
      if (e instanceof HrmError) {
        if (e.code === "http" || e.code === "too_large" || e.code === "bad_response") throw e
        last = e
      } else if ((e as { name?: string })?.name === "AbortError") {
        last = new HrmError("timeout", "HRM không phản hồi kịp thời gian")
      } else {
        last = new HrmError("network", "Không kết nối được HRM")
      }
    } finally {
      clearTimeout(timer)
    }
  }
  throw last
}

export const HRM_PATHS = {
  vienChuc: "/api/HRMApi/Get_DanhSachVienChuc",
  trinhDo: "/api/HRMApi/Get_DanhSachTrinhDoChucDanh",
  donVi: "/api/HRMApi/Get_DanhSachDonVi",
  nckh: "/api/NCKHApi/Get_BaoCaoChiSoNCKH",
  baiBao: "/api/NCKHApi/Get_BaiBao",
  hoiThao: "/api/NCKHApi/Get_BaiVietHoiThao",
  deTai: "/api/NCKHApi/Get_DeTai",
  sach: "/api/NCKHApi/Get_GiaoTrinhSach",
} as const

export type HrmRow = Record<string, unknown>

export const fetchVienChuc = (cfg: HrmConfig, deps?: HrmDeps) =>
  hrmRequest(cfg, HRM_PATHS.vienChuc, { method: "POST", body: { email: "" } }, deps)
export const fetchTrinhDo = (cfg: HrmConfig, deps?: HrmDeps) => hrmRequest(cfg, HRM_PATHS.trinhDo, {}, deps)
export const fetchDonVi = (cfg: HrmConfig, deps?: HrmDeps) => hrmRequest(cfg, HRM_PATHS.donVi, {}, deps)
export const fetchNckh = (cfg: HrmConfig, period: { from: string; to: string }, deps?: HrmDeps) =>
  hrmRequest(
    cfg,
    HRM_PATHS.nckh,
    { method: "POST", body: { ngayBatDau: `${period.from}T00:00:00`, ngayKetThuc: `${period.to}T23:59:59` } },
    deps
  )

export interface WorksInput {
  baiBao?: HrmRow[]
  hoiThao?: HrmRow[]
  deTai?: HrmRow[]
  sach?: HrmRow[]
}

/** Nạp bốn danh sách công trình; danh sách nào lỗi thì bỏ qua (dữ liệu phụ). */
export async function fetchWorks(cfg: HrmConfig, period: { from: string; to: string }, deps?: HrmDeps): Promise<WorksInput> {
  const body = { ngayBatDau: `${period.from}T00:00:00`, ngayKetThuc: `${period.to}T23:59:59` }
  const out: WorksInput = {}
  for (const k of ["baiBao", "hoiThao", "deTai", "sach"] as const) {
    try {
      out[k] = await hrmRequest(cfg, HRM_PATHS[k], { method: "POST", body }, deps)
    } catch {
      /* bỏ qua danh sách này */
    }
  }
  return out
}

// ───────────────────────── hàm thuần: chuẩn hoá + ánh xạ ─────────────────────────

/** Chuỗi gọn: cắt khoảng trắng, nhận cả số; rỗng → undefined; giới hạn độ dài. */
export function str(v: unknown, max = 200): string | undefined {
  if (typeof v === "number" && Number.isFinite(v)) return String(v)
  if (typeof v !== "string") return undefined
  // eslint-disable-next-line no-control-regex
  const s = v.replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim()
  return s ? s.slice(0, max) : undefined
}

/** Email chuẩn hoá để ghép (cắt khoảng trắng, chữ thường). Không có "@" → "". */
export function normEmail(v: unknown): string {
  if (typeof v !== "string") return ""
  const s = v.trim().toLowerCase()
  return s.includes("@") && !/\s/.test(s) ? s : ""
}

export function normCode(v: unknown): string {
  const s = str(v, 60)
  return s ? s.replace(/\s+/g, "").toUpperCase() : ""
}

export { foldText }

function num(v: unknown): number | undefined {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN
  return Number.isFinite(n) && n >= 0 && n < 1e6 ? Math.round(n) : undefined
}

/** Chức danh có chứa "giảng viên" (kể cả "giảng viên chính/cao cấp"). */
export function isLecturerTitle(title: string | undefined): boolean {
  return !!title && foldText(title).includes("giang vien")
}

export const MAX_WORKS = 12

/** Tên bỏ dấu theo mã viên chức. */
function staffNames(vienChuc: HrmRow[]): Map<string, string> {
  const names = new Map<string, string>()
  for (const r of vienChuc) {
    const c = normCode(r.MaQuanLy)
    if (c) names.set(c, foldText(r.HoTen))
  }
  return names
}

/**
 * Các viên chức có mặt trong chuỗi thành viên "Họ tên (mã) - vai trò, …". Chỉ nhận khi KHỚP CẢ mã và họ tên
 * (tên trong danh sách thành viên có thể kèm học vị phía trước).
 */
function staffInMembers(v: unknown, names: Map<string, string>): { code: string; role: string }[] {
  if (typeof v !== "string") return []
  const out: { code: string; role: string }[] = []
  for (const m of v.matchAll(/(?:^|,)\s*([^,()]+?)\s*\(([^()]{1,20})\)(?:\s*-\s*([^,()]+))?/g)) {
    const code = normCode(m[2].trim())
    const full = names.get(code)
    const n = foldText(m[1].trim())
    if (full && (n === full || n.endsWith(` ${full}`))) out.push({ code, role: foldText(m[3]) })
  }
  return out
}

/** Bài thuộc danh mục Scopus/WoS. Lưu ý loại «Tạp chí quốc tế ngoài ISI…» KHÔNG tính. */
const INDEXED_RE = /^\s*danh muc\s+(scopus|ssci|scie)|trong danh muc\s+(isi|scopus)/

/** Số đếm bằng chứng nghiên cứu theo mã viên chức, tính trên toàn bộ dữ liệu đã nạp. */
export function buildRecordByCode(input: WorksInput, vienChuc: HrmRow[]): Map<string, ResearchRecord> {
  const names = staffNames(vienChuc)
  const out = new Map<string, ResearchRecord>()
  const seen = new Set<string>()
  for (const src of WORK_SOURCES) {
    for (const row of input[src.key] ?? []) {
      const title = str(row[src.title], 200)
      if (!title) continue
      const year = workDate(row[src.date]).year
      for (const mem of staffInMembers(row.ThanhVien, names)) {
        const key = `${mem.code}|${src.kind}|${foldText(title)}`
        if (seen.has(key)) continue
        seen.add(key)
        const r = out.get(mem.code) ?? { projects: 0, projectsLed: 0, indexed: 0, international: 0, domestic: 0 }
        if (src.kind === "project") {
          r.projects++
          if (mem.role.startsWith("chu tri")) r.projectsLed++
        } else if (src.kind === "article" || src.kind === "conference") {
          const scope = foldText(row.PhamVi)
          if (scope === "quoc te") r.international++
          else if (scope === "trong nuoc") r.domestic++
          if (src.kind === "article" && INDEXED_RE.test(foldText(row.Loai))) r.indexed++
        }
        if (year && (!r.firstYear || year < r.firstYear)) r.firstYear = year
        out.set(mem.code, r)
      }
    }
  }
  return out
}

/** Chuỗi "Họ tên (mã) - vai trò, …" → các thành viên có mã. */
export function parseMembers(v: unknown): { name: string; code: string }[] {
  if (typeof v !== "string") return []
  return [...v.matchAll(/(?:^|,)\s*([^,()]+?)\s*\(([^()]{1,20})\)/g)].map((m) => ({ name: m[1].trim(), code: m[2].trim() }))
}

const WORK_SOURCES = [
  { key: "baiBao", kind: "article", title: "TenBaiBao", venue: "TenTapChi", date: "NgayCongBo" },
  { key: "hoiThao", kind: "conference", title: "TenBaiViet", venue: "TenHoiThao", date: "NgayCongBo" },
  { key: "deTai", kind: "project", title: "TenDeTai", venue: "", date: "NgayBatDau" },
  { key: "sach", kind: "book", title: "TenSach", venue: "", date: "ThoiGianXuatBan" },
] as const

/** "dd/mm/yyyy" hoặc "mm/yyyy" → { year, order }. */
function workDate(v: unknown): { year?: number; order: number } {
  const m = typeof v === "string" ? v.match(/(?:(\d{1,2})\/)?(?:(\d{1,2})\/)?((?:19|20)\d\d)/) : null
  if (!m) return { order: 0 }
  const day = m[2] ? Number(m[1]) : 1
  const month = Number(m[2] ?? m[1] ?? 1)
  return { year: Number(m[3]), order: Number(m[3]) * 10000 + month * 100 + day }
}

/**
 * Công trình theo mã viên chức (xem staffInMembers về cách ghép). `since`: bỏ công trình trước năm này.
 */
export function buildWorksByCode(input: WorksInput, vienChuc: HrmRow[], since?: number): Map<string, { items: ImportedWork[]; total: number }> {
  const names = staffNames(vienChuc)
  const acc = new Map<string, Map<string, ImportedWork & { order: number }>>()
  for (const src of WORK_SOURCES) {
    for (const row of input[src.key] ?? []) {
      const title = str(row[src.title], 200)
      if (!title) continue
      const d = workDate(row[src.date])
      if (since && d.year && d.year < since) continue
      const venue = src.venue ? str(row[src.venue], 150) : undefined
      for (const { code } of staffInMembers(row.ThanhVien, names)) {
        const mine = acc.get(code) ?? new Map<string, ImportedWork & { order: number }>()
        const key = `${src.kind}:${foldText(title)}`
        if (!mine.has(key)) mine.set(key, { kind: src.kind, title, ...(venue ? { venue } : {}), ...(d.year ? { year: d.year } : {}), order: d.order })
        acc.set(code, mine)
      }
    }
  }
  const out = new Map<string, { items: ImportedWork[]; total: number }>()
  for (const [code, m] of acc) {
    const sorted = [...m.values()].sort((a, b) => b.order - a.order)
    out.set(code, { total: sorted.length, items: sorted.slice(0, MAX_WORKS).map(({ order: _order, ...w }) => w) })
  }
  return out
}

export interface HrmInput {
  works?: WorksInput
  /** Danh sách tên công trình chỉ lấy từ năm này (số đếm bằng chứng vẫn tính trên toàn bộ). */
  worksSince?: number
  vienChuc: HrmRow[]
  trinhDo?: HrmRow[]
  donVi?: HrmRow[]
  nckh?: HrmRow[]
  /** Kỳ của báo cáo NCKH (để ghi vào imported.publications). */
  period?: { from: string; to: string }
}

export interface HrmDirectoryStats {
  staff: number
  withEmail: number
  /** Số email xuất hiện ở ≥2 người khác nhau (bị bỏ qua vì không ghép chắc chắn được). */
  ambiguousEmails: number
  trinhDoMatched: number
  nckhMatched: number
  /** Số bản ghi NCKH trùng mã nhưng lệch họ tên → không gắn. */
  nckhNameMismatch: number
  /** Số người được gắn ít nhất một công trình. */
  withWorks: number
}

export interface HrmDirectory {
  byEmail: Map<string, ImportedProfile>
  stats: HrmDirectoryStats
}

/** Kỳ "gần đây" cho báo cáo NCKH: từ 1/1 của (năm hiện tại − 2) đến hôm nay (giờ UTC). */
export function defaultNckhPeriod(now: Date = new Date()): { from: string; to: string } {
  const y = now.getUTCFullYear()
  return { from: `${y - 2}-01-01`, to: now.toISOString().slice(0, 10) }
}

function personKey(r: HrmRow): string {
  return str(r.ID_NhanVien, 60) || normCode(r.MaQuanLy) || ""
}

/**
 * Dựng danh bạ email → hồ sơ nhập chuẩn từ ba/bốn danh sách HRM (một lần, ghép trong bộ nhớ).
 * Ghép theo EMAIL chính xác (không phân biệt hoa/thường, cắt khoảng trắng); không ghép theo tên.
 */
export function buildHrmDirectory(input: HrmInput): HrmDirectory {
  const stats: HrmDirectoryStats = { staff: input.vienChuc.length, withEmail: 0, ambiguousEmails: 0, trinhDoMatched: 0, nckhMatched: 0, nckhNameMismatch: 0, withWorks: 0 }

  // đơn vị: tra theo tên (bỏ dấu) và theo mã
  const unitByName = new Map<string, HrmRow>()
  const unitByCode = new Map<string, HrmRow>()
  for (const u of input.donVi ?? []) {
    const n = foldText(u.TenDonVi)
    if (n && !unitByName.has(n)) unitByName.set(n, u)
    const c = normCode(u.MaQuanLy)
    if (c && !unitByCode.has(c)) unitByCode.set(c, u)
  }

  // trình độ/chức danh: nhiều dòng/người → gộp giá trị không rỗng đầu tiên
  const trinhByPerson = new Map<string, { hocHam?: string; hocVi?: string; chucDanhNN?: string }>()
  const trinhByCode = new Map<string, { hocHam?: string; hocVi?: string; chucDanhNN?: string }>()
  for (const r of input.trinhDo ?? []) {
    const add = (m: Map<string, { hocHam?: string; hocVi?: string; chucDanhNN?: string }>, k: string) => {
      if (!k) return
      const cur = m.get(k) ?? {}
      cur.hocHam ||= str(r.HocHam, 100)
      cur.hocVi ||= str(r.HocVi, 100)
      cur.chucDanhNN ||= str(r.ChucDanhNgheNghiep, 150)
      m.set(k, cur)
    }
    add(trinhByPerson, str(r.ID_NhanVien, 60) || "")
    add(trinhByCode, normCode(r.MaQuanLy))
  }

  // báo cáo NCKH: theo mã công chức; trùng mã → mơ hồ
  const nckhByCode = new Map<string, HrmRow | "ambiguous">()
  for (const r of input.nckh ?? []) {
    const c = normCode(r.SoHieuCongChuc)
    if (!c) continue
    nckhByCode.set(c, nckhByCode.has(c) ? "ambiguous" : r)
  }

  // nhóm theo email để phát hiện email dùng chung giữa nhiều người
  const byEmailRows = new Map<string, HrmRow[]>()
  for (const r of input.vienChuc) {
    const e = normEmail(r.Email)
    if (!e) continue
    stats.withEmail++
    const arr = byEmailRows.get(e)
    if (arr) arr.push(r)
    else byEmailRows.set(e, [r])
  }

  const worksByCode = input.works ? buildWorksByCode(input.works, input.vienChuc, input.worksSince) : null
  const recordByCode = input.works ? buildRecordByCode(input.works, input.vienChuc) : null

  const out = new Map<string, ImportedProfile>()
  for (const [email, rows] of byEmailRows) {
    const keys = new Set(rows.map(personKey).filter(Boolean))
    if (keys.size > 1) {
      stats.ambiguousEmails++
      continue
    }
    const vc = rows[0]
    const code = normCode(vc.MaQuanLy)
    const td = trinhByPerson.get(str(vc.ID_NhanVien, 60) || "") ?? (code ? trinhByCode.get(code) : undefined)
    if (td) stats.trinhDoMatched++

    const imp: ImportedProfile = { role: "lecturer", source: "hrm" }
    // Chỉ lấy trường dùng cho cá nhân hoá (xem ImportedProfile); chức vụ, ngạch, mã số, tình trạng không được lưu.
    if (isLecturerTitle(str(vc.ChucDanh, 150) ?? td?.chucDanhNN)) imp.teaching = true
    const rawUnit = str(vc.DonViCongTac)
    if (rawUnit) {
      const u = unitByName.get(foldText(rawUnit)) ?? unitByCode.get(normCode(rawUnit))
      imp.unit = str(u?.TenDonVi) ?? rawUnit
    }
    if (td?.hocHam) imp.academicRank = td.hocHam
    if (td?.hocVi) imp.academicDegree = td.hocVi

    if (code && input.period) {
      const n = nckhByCode.get(code)
      if (n && n !== "ambiguous") {
        const a = foldText(n.HoTen)
        const b = foldText(vc.HoTen)
        if (a && b && a === b) {
          const count = num(n.SoCongBoTrongKy)
          const q = num(n.SoBaiQ1Q2)
          if (count !== undefined) {
            imp.publications = { periodFrom: input.period.from, periodTo: input.period.to, count, q1q2: q ?? 0 }
            stats.nckhMatched++
          }
        } else {
          stats.nckhNameMismatch++
        }
      }
    }
    const w = code ? worksByCode?.get(code) : undefined
    if (w) {
      imp.works = w.items
      imp.worksTotal = w.total
      stats.withWorks++
    }
    const record = code ? recordByCode?.get(code) : undefined
    if (record) imp.record = record
    out.set(email, imp)
  }
  return { byEmail: out, stats }
}

/** Các trường của bảng users có thể điền từ hồ sơ nhập (chỉ khi đang trống — nơi gọi kiểm tra). */
export interface UserFill {
  position?: string
  academicTitle?: string
  academicDegree?: string
}

export function userFillFromImported(imp: ImportedProfile): UserFill {
  const fill: UserFill = {}
  if (imp.teaching) fill.position = "Giảng viên"
  if (imp.academicRank) fill.academicTitle = imp.academicRank.slice(0, 100)
  if (imp.academicDegree) fill.academicDegree = imp.academicDegree.slice(0, 100)
  return fill
}
