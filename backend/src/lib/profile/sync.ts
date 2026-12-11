/**
 * Đồng bộ hồ sơ người dùng từ nguồn ngoài (HRM cho giảng viên/viên chức; API sinh viên cho người học).
 * CHỈ đồng bộ tài khoản đã đăng nhập qua SSO (users.sso_provider): email của tài khoản khác chưa được xác minh.
 *
 *  - syncUserProfile(userIdOrEmail): gọi khi đăng nhập (KHÔNG chặn — dùng syncUserProfileInBackground). Dùng danh bạ HRM đã
 *    nạp sẵn trong bộ nhớ (TTL 6 giờ), không gọi HRM mỗi lần có người đăng nhập.
 *  - syncAllProfiles(): nạp 3 danh sách HRM (+ báo cáo NCKH nếu được) MỘT LẦN, ghép trong bộ nhớ theo email, ghi hàng loạt.
 *  - startProfileSyncJob(): tác vụ nền mỗi ngày (từ 02:00 giờ Việt Nam), khoá advisory chống chạy trùng giữa các bản sao;
 *    bật/tắt bằng setting `profile_sync_enabled` (mặc định bật khi đã cấu hình HRM).
 *
 * Điền users.position / academic_title / academic_degree CHỈ KHI đang trống — không ghi đè dữ liệu người dùng đã sửa.
 * Không log email/họ tên; chỉ log số lượng.
 */
import { query, withTransaction } from "../db"
import { getSetting } from "../settings"
import { GUEST_USER_ID, SYSTEM_USER_ID } from "../chat/constants"
import { vnNow } from "../lifecycle-due-notifier"
import {
  buildHrmDirectory,
  defaultNckhPeriod,
  describeHrmError,
  fetchDonVi,
  fetchNckh,
  fetchTrinhDo,
  fetchVienChuc,
  fetchWorks,
  getHrmConfig,
  normEmail,
  userFillFromImported,
  type HrmConfig,
  type HrmDeps,
  type HrmDirectory,
  type HrmDirectoryStats,
} from "./hrm"
import { refreshTopicSuggestionsInBackground } from "./autofill-ai"
import { StudentApiError, getStudentApiState, getStudentSource, getStudentSourceConfig, studentFieldsToImported, studentIdFromEmail, type StudentApiState } from "./students"
import type { ImportedProfile } from "./types"

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ADVISORY_LOCK_KEY = 2026113028
const DIRECTORY_TTL_MS = 6 * 60 * 60 * 1000
const FAILURE_BACKOFF_MS = 10 * 60 * 1000
const RECENT_MS = 24 * 60 * 60 * 1000
const CHECK_INTERVAL_MS = 60 * 60 * 1000
/** Giờ (giờ Việt Nam) bắt đầu cho phép chạy đồng bộ định kỳ trong ngày. */
export const SYNC_FROM_HOUR_VN = 2
const WRITE_CHUNK = 500
/** Tên công trình chỉ giữ từ (năm hiện tại − 5). */
const WORKS_YEARS = 5
/** Số đếm bằng chứng nghiên cứu (đề tài, bài báo) tính từ mốc này. */
const RECORD_FROM = "1990-01-01"
const STUDENT_REFRESH_DAYS = 7
const STUDENT_BATCH_LIMIT = 3000
const STUDENT_CONCURRENCY = 4
const STUDENT_MAX_CONSECUTIVE_ERRORS = 20
const SSO_ONLY = "COALESCE(u.sso_provider, '') <> ''"

export function isProfileSyncEnabled(): boolean {
  const v = getSetting("profile_sync_enabled").trim().toLowerCase()
  return !(v === "false" || v === "0" || v === "off")
}

// ───────────────────────── nạp danh bạ HRM ─────────────────────────

/** Nạp toàn bộ danh bạ từ HRM (không dùng cache). Báo cáo NCKH là phần phụ: lỗi thì bỏ qua, ghi cờ. */
export async function loadHrmDirectory(
  cfg: HrmConfig,
  deps?: HrmDeps,
  now: Date = new Date()
): Promise<{ dir: HrmDirectory; nckhFetched: boolean }> {
  const [vienChuc, trinhDo, donVi] = await Promise.all([fetchVienChuc(cfg, deps), fetchTrinhDo(cfg, deps), fetchDonVi(cfg, deps)])
  const period = defaultNckhPeriod(now)
  let nckh: Record<string, unknown>[] | undefined
  try {
    nckh = await fetchNckh(cfg, period, deps)
  } catch {
    nckh = undefined
  }
  const works = await fetchWorks(cfg, { from: RECORD_FROM, to: period.to }, deps)
  const dir = buildHrmDirectory({ vienChuc, trinhDo, donVi, nckh, period: nckh ? period : undefined, works, worksSince: now.getUTCFullYear() - WORKS_YEARS })
  return { dir, nckhFetched: !!nckh }
}

let dirCache: { at: number; dir: HrmDirectory } | null = null
let dirPromise: Promise<HrmDirectory | null> | null = null
let dirFailedAt = 0

/** Danh bạ HRM trong bộ nhớ (làm mới sau 6 giờ; lỗi thì tạm dừng thử lại 10 phút). null nếu chưa cấu hình/không nạp được. */
export async function getHrmDirectoryCached(): Promise<HrmDirectory | null> {
  const cfg = getHrmConfig()
  if (!cfg) return null
  const now = Date.now()
  if (dirCache && now - dirCache.at < DIRECTORY_TTL_MS) return dirCache.dir
  if (dirFailedAt && now - dirFailedAt < FAILURE_BACKOFF_MS) return dirCache?.dir ?? null
  if (!dirPromise) {
    dirPromise = loadHrmDirectory(cfg)
      .then(({ dir }) => {
        dirCache = { at: Date.now(), dir }
        dirFailedAt = 0
        return dir
      })
      .catch((e) => {
        dirFailedAt = Date.now()
        console.warn("[profile-sync] không nạp được danh bạ HRM:", describeHrmError(e).code)
        return dirCache?.dir ?? null
      })
      .finally(() => {
        dirPromise = null
      })
  }
  return dirPromise
}

/** Xoá cache danh bạ (dùng khi đổi cấu hình/test). */
export function resetHrmDirectoryCache(): void {
  dirCache = null
  dirFailedAt = 0
}

// ───────────────────────── ghi CSDL ─────────────────────────

interface MatchedEntry {
  userId: string
  imported: ImportedProfile
}

async function writeImported(client: { query: (q: string, p?: unknown[]) => Promise<{ rowCount: number | null }> }, entries: MatchedEntry[]): Promise<{ upserted: number; usersUpdated: number }> {
  let upserted = 0
  let usersUpdated = 0
  for (let i = 0; i < entries.length; i += WRITE_CHUNK) {
    const chunk = entries.slice(i, i + WRITE_CHUNK)
    const ids = chunk.map((e) => e.userId)
    const r = await client.query(
      `INSERT INTO ai_portal.user_research_profiles (user_id, imported, imported_source, imported_at, updated_at)
       SELECT x.user_id, x.imp::jsonb, x.src, now(), now()
         FROM unnest($1::uuid[], $2::text[], $3::text[]) AS x(user_id, imp, src)
       ON CONFLICT (user_id) DO UPDATE
         SET imported = EXCLUDED.imported, imported_source = EXCLUDED.imported_source, imported_at = now(), updated_at = now()`,
      [ids, chunk.map((e) => JSON.stringify(e.imported)), chunk.map((e) => e.imported.source)]
    )
    upserted += r.rowCount ?? 0
    const fills = chunk.map((e) => userFillFromImported(e.imported))
    const u = await client.query(
      `UPDATE ai_portal.users u
          SET position       = CASE WHEN COALESCE(btrim(u.position), '') = '' THEN COALESCE(x.position, u.position) ELSE u.position END,
              academic_title = CASE WHEN COALESCE(btrim(u.academic_title), '') = '' THEN COALESCE(x.academic_title, u.academic_title) ELSE u.academic_title END,
              academic_degree = CASE WHEN COALESCE(btrim(u.academic_degree), '') = '' THEN COALESCE(x.academic_degree, u.academic_degree) ELSE u.academic_degree END,
              updated_at = now()
         FROM unnest($1::uuid[], $2::text[], $3::text[], $4::text[]) AS x(id, position, academic_title, academic_degree)
        WHERE u.id = x.id
          AND ( (COALESCE(btrim(u.position), '') = '' AND x.position IS NOT NULL)
             OR (COALESCE(btrim(u.academic_title), '') = '' AND x.academic_title IS NOT NULL)
             OR (COALESCE(btrim(u.academic_degree), '') = '' AND x.academic_degree IS NOT NULL) )`,
      [ids, fills.map((f) => f.position ?? null), fills.map((f) => f.academicTitle ?? null), fills.map((f) => f.academicDegree ?? null)]
    )
    usersUpdated += u.rowCount ?? 0
  }
  return { upserted, usersUpdated }
}

/** Ghép danh bạ với người dùng Portal theo email chính xác (chỉ truy vấn đúng các email có trong HRM). */
async function matchUsers(dir: HrmDirectory): Promise<MatchedEntry[]> {
  const emails = [...dir.byEmail.keys()]
  if (!emails.length) return []
  const r = await query<{ id: string; email: string }>(
    `SELECT u.id::text AS id, lower(btrim(u.email::text)) AS email
       FROM ai_portal.users u
      WHERE lower(btrim(u.email::text)) = ANY($1::text[])
        AND u.id NOT IN ($2::uuid, $3::uuid)
        AND ${SSO_ONLY}`,
    [emails, GUEST_USER_ID, SYSTEM_USER_ID]
  )
  const out: MatchedEntry[] = []
  for (const row of r.rows) {
    const imp = dir.byEmail.get(row.email)
    if (imp) out.push({ userId: row.id, imported: imp })
  }
  return out
}

// ───────────────────────── đồng bộ một người (khi đăng nhập) ─────────────────────────

export type SyncUserStatus = "synced" | "no_match" | "not_configured" | "disabled" | "recent" | "not_found" | "unverified" | "error"

/**
 * Đồng bộ hồ sơ cho MỘT người dùng (theo id hoặc email). Không bao giờ ném lỗi.
 * Email sinh viên → API sinh viên; còn lại → danh bạ HRM đã nạp trong bộ nhớ. Bỏ qua nếu đã nhập trong 24 giờ qua (trừ khi force).
 */
export async function syncUserProfile(userIdOrEmail: string, opts: { force?: boolean } = {}): Promise<SyncUserStatus> {
  try {
    if (!isProfileSyncEnabled()) return "disabled"
    const studentReady = getStudentApiState() === "ready"
    if (!getHrmConfig() && !studentReady) return "not_configured"
    const who = String(userIdOrEmail ?? "").trim()
    if (!who) return "not_found"
    const isId = UUID_RE.test(who)
    const u = await query<{ id: string; email: string; imported_at: Date | null; verified: boolean }>(
      `SELECT u.id::text AS id, lower(btrim(u.email::text)) AS email, p.imported_at, ${SSO_ONLY} AS verified
         FROM ai_portal.users u
         LEFT JOIN ai_portal.user_research_profiles p ON p.user_id = u.id
        WHERE ${isId ? "u.id = $1::uuid" : "lower(btrim(u.email::text)) = $1"} LIMIT 1`,
      [isId ? who : normEmail(who)]
    )
    const row = u.rows[0]
    if (!row) return "not_found"
    if (row.id === GUEST_USER_ID || row.id === SYSTEM_USER_ID) return "not_found"
    if (!row.verified) return "unverified"
    if (!opts.force && row.imported_at && Date.now() - new Date(row.imported_at).getTime() < RECENT_MS) return "recent"

    let imp: ImportedProfile | undefined
    if (studentReady && isStudentEmail(row.email)) {
      const f = await getStudentSource()!.fetchByEmail(row.email)
      imp = f ? studentFieldsToImported(f) : undefined
    } else {
      if (!getHrmConfig()) return "no_match"
      const dir = await getHrmDirectoryCached()
      if (!dir) return "error"
      imp = dir.byEmail.get(row.email)
    }
    if (!imp) return "no_match"
    const found = imp
    await withTransaction((client) => writeImported(client, [{ userId: row.id, imported: found }]))
    if (found.role === "lecturer") refreshTopicSuggestionsInBackground([row.id])
    return "synced"
  } catch (e) {
    console.warn("[profile-sync] syncUserProfile lỗi:", (e as { code?: string })?.code || (e as Error)?.name || "unknown")
    return "error"
  }
}

function isStudentEmail(email: string): boolean {
  const cfg = getStudentSourceConfig()
  return !!cfg && !!studentIdFromEmail(email, cfg.emailDomain)
}

export interface StudentSyncStats {
  state: StudentApiState
  candidates: number
  matched: number
  notFound: number
  errors: number
}

/** Đồng bộ người học: chỉ tài khoản SSO đúng tên miền, chưa nhập hoặc đã cũ hơn một tuần. */
export async function syncStudents(): Promise<StudentSyncStats> {
  const stats: StudentSyncStats = { state: getStudentApiState(), candidates: 0, matched: 0, notFound: 0, errors: 0 }
  const source = getStudentSource()
  const domain = getStudentSourceConfig()?.emailDomain
  if (stats.state !== "ready" || !source || !domain) return stats
  const r = await query<{ id: string; email: string }>(
    `SELECT u.id::text AS id, lower(btrim(u.email::text)) AS email
       FROM ai_portal.users u
       LEFT JOIN ai_portal.user_research_profiles p ON p.user_id = u.id
      WHERE split_part(lower(btrim(u.email::text)), '@', 2) = $1
        AND split_part(lower(btrim(u.email::text)), '@', 1) ~ '^[0-9]{6,12}$'
        AND u.id NOT IN ($2::uuid, $3::uuid)
        AND ${SSO_ONLY}
        AND (p.imported_at IS NULL OR p.imported_at < now() - ($4::int * interval '1 day'))
      ORDER BY p.imported_at NULLS FIRST
      LIMIT $5`,
    [domain, GUEST_USER_ID, SYSTEM_USER_ID, STUDENT_REFRESH_DAYS, STUDENT_BATCH_LIMIT]
  )
  stats.candidates = r.rows.length
  const found: MatchedEntry[] = []
  let next = 0
  let consecutive = 0
  const worker = async () => {
    while (next < r.rows.length && consecutive < STUDENT_MAX_CONSECUTIVE_ERRORS) {
      const row = r.rows[next++]
      try {
        const f = await source.fetchByEmail(row.email)
        consecutive = 0
        if (f) found.push({ userId: row.id, imported: studentFieldsToImported(f) })
        else stats.notFound++
      } catch (e) {
        stats.errors++
        consecutive = e instanceof StudentApiError && e.code === "auth" ? STUDENT_MAX_CONSECUTIVE_ERRORS : consecutive + 1
      }
    }
  }
  await Promise.all(Array.from({ length: STUDENT_CONCURRENCY }, worker))
  if (found.length) await withTransaction((client) => writeImported(client, found))
  stats.matched = found.length
  return stats
}

/** Gọi không chặn (đăng nhập): bắn rồi quên, mọi lỗi đã được nuốt. */
export function syncUserProfileInBackground(userIdOrEmail: string): void {
  void syncUserProfile(userIdOrEmail).catch(() => {})
}

// ───────────────────────── đồng bộ tất cả ─────────────────────────

export interface SyncStats extends HrmDirectoryStats {
  nckhFetched: boolean
  matched: number
  upserted: number
  usersUpdated: number
  students: StudentSyncStats
  durationMs: number
}

export interface SyncSummary {
  status: "ok" | "error" | "not_configured" | "locked"
  trigger: string
  startedAt: string
  finishedAt: string
  stats?: SyncStats
  error?: { code: string; message: string }
}

let running: Promise<SyncSummary> | null = null

export function isSyncRunning(): boolean {
  return running !== null
}

async function recordRun(startedAt: Date, trigger: string, status: string, stats: unknown, error: string | null): Promise<void> {
  try {
    await query(
      `INSERT INTO ai_portal.profile_sync_runs (started_at, finished_at, trigger, status, stats, error)
       VALUES ($1, now(), $2, $3, $4::jsonb, $5)`,
      [startedAt, trigger, status, JSON.stringify(stats ?? {}), error]
    )
  } catch (e) {
    console.warn("[profile-sync] không ghi được lịch sử:", (e as { code?: string })?.code || "unknown")
  }
}

const EMPTY_HRM_STATS: HrmDirectoryStats = { staff: 0, withEmail: 0, ambiguousEmails: 0, trinhDoMatched: 0, nckhMatched: 0, nckhNameMismatch: 0, withWorks: 0 }

async function runSyncAll(trigger: string): Promise<SyncSummary> {
  const startedAt = new Date()
  const base = { trigger, startedAt: startedAt.toISOString() }
  const done = (s: Omit<SyncSummary, "trigger" | "startedAt" | "finishedAt">): SyncSummary => ({ ...base, finishedAt: new Date().toISOString(), ...s })

  const cfg = getHrmConfig()
  if (!cfg && getStudentApiState() !== "ready") return done({ status: "not_configured" })

  let hrmError: { code: string; message: string } | null = null
  let loaded: Awaited<ReturnType<typeof loadHrmDirectory>> | null = null
  if (cfg) {
    try {
      loaded = await loadHrmDirectory(cfg)
      dirCache = { at: Date.now(), dir: loaded.dir }
      dirFailedAt = 0
    } catch (e) {
      const err = describeHrmError(e)
      hrmError = { code: `${err.code}${err.status ? ` ${err.status}` : ""}`, message: err.message }
    }
  }

  try {
    let matched = 0
    let result = { upserted: 0, usersUpdated: 0 }
    if (loaded) {
      const entries = await matchUsers(loaded.dir)
      const written = await withTransaction(async (client) => {
        const lock: { rows: { ok: boolean }[] } = await client.query(`SELECT pg_try_advisory_xact_lock($1) AS ok`, [ADVISORY_LOCK_KEY])
        if (!lock.rows[0]?.ok) return null // bản sao backend khác đang đồng bộ
        return writeImported(client, entries)
      })
      if (!written) return done({ status: "locked" })
      matched = entries.length
      result = written
      refreshTopicSuggestionsInBackground()
    }
    const students = await syncStudents()
    const stats: SyncStats = {
      ...(loaded?.dir.stats ?? EMPTY_HRM_STATS),
      nckhFetched: loaded?.nckhFetched ?? false,
      matched,
      upserted: result.upserted,
      usersUpdated: result.usersUpdated,
      students,
      durationMs: Date.now() - startedAt.getTime(),
    }
    await recordRun(startedAt, trigger, hrmError ? "error" : "ok", stats, hrmError?.code ?? null)
    console.log(
      `[profile-sync] xong (${trigger}): ${stats.staff} viên chức HRM, ghép được ${stats.matched}; người học ghép được ${students.matched}/${students.candidates}, lỗi ${students.errors}`
    )
    return done(hrmError ? { status: "error", stats, error: hrmError } : { status: "ok", stats })
  } catch (e) {
    const code = (e as { code?: string })?.code || "db_error"
    console.warn("[profile-sync] ghi CSDL lỗi:", code)
    await recordRun(startedAt, trigger, "error", {}, code)
    return done({ status: "error", error: { code, message: "Lỗi ghi cơ sở dữ liệu" } })
  }
}

/** Đồng bộ toàn bộ hồ sơ. Chỉ một lượt chạy tại một thời điểm (trong tiến trình); gọi lại khi đang chạy → dùng chung lượt đó. */
export function syncAllProfiles(trigger: "manual" | "schedule" = "manual"): Promise<SyncSummary> {
  if (!running) {
    running = runSyncAll(trigger).finally(() => {
      running = null
    })
  }
  return running
}

// ───────────────────────── trạng thái + tác vụ nền ─────────────────────────

export interface SyncStatus {
  configured: boolean
  enabled: boolean
  running: boolean
  studentApi: StudentApiState
  directoryLoadedAt: string | null
  profilesImported: number
  lastRun: { startedAt: string; finishedAt: string | null; trigger: string; status: string; stats: unknown; error: string | null } | null
}

export async function getSyncStatus(): Promise<SyncStatus> {
  let lastRun: SyncStatus["lastRun"] = null
  let profilesImported = 0
  try {
    const r = await query<{ started_at: Date; finished_at: Date | null; trigger: string; status: string; stats: unknown; error: string | null }>(
      `SELECT started_at, finished_at, trigger, status, stats, error FROM ai_portal.profile_sync_runs ORDER BY started_at DESC LIMIT 1`
    )
    const x = r.rows[0]
    if (x) lastRun = { startedAt: new Date(x.started_at).toISOString(), finishedAt: x.finished_at ? new Date(x.finished_at).toISOString() : null, trigger: x.trigger, status: x.status, stats: x.stats, error: x.error }
    const c = await query<{ n: string }>(`SELECT count(*)::text AS n FROM ai_portal.user_research_profiles WHERE imported_source IS NOT NULL`)
    profilesImported = Number(c.rows[0]?.n ?? 0)
  } catch {
    /* bảng chưa có (chưa chạy migration 028) */
  }
  return {
    configured: !!getHrmConfig() || getStudentApiState() === "ready",
    enabled: isProfileSyncEnabled(),
    running: isSyncRunning(),
    studentApi: getStudentApiState(),
    directoryLoadedAt: dirCache ? new Date(dirCache.at).toISOString() : null,
    profilesImported,
    lastRun,
  }
}

async function alreadySyncedToday(vnDate: string): Promise<boolean> {
  const r = await query(
    `SELECT 1 FROM ai_portal.profile_sync_runs
      WHERE status = 'ok' AND (started_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date = $1::date LIMIT 1`,
    [vnDate]
  )
  return (r.rowCount ?? 0) > 0
}

/** Một lượt kiểm tra của tác vụ nền (xuất để test/chạy tay). Trả true nếu đã chạy đồng bộ. */
export async function runProfileSyncTick(now: Date = new Date()): Promise<boolean> {
  if (!isProfileSyncEnabled() || (!getHrmConfig() && getStudentApiState() !== "ready")) return false
  const vn = vnNow(now)
  if (vn.hour < SYNC_FROM_HOUR_VN) return false
  if (await alreadySyncedToday(vn.date)) return false
  const s = await syncAllProfiles("schedule")
  return s.status === "ok"
}

let timer: ReturnType<typeof setInterval> | null = null

/** Khởi động tác vụ nền đồng bộ hằng ngày (gọi một lần khi server lắng nghe). */
export function startProfileSyncJob(): void {
  if (timer) return
  const tick = () => {
    runProfileSyncTick().catch((e) => console.warn("[profile-sync] tác vụ nền lỗi:", (e as { code?: string })?.code || "unknown"))
  }
  const first = setTimeout(tick, 3 * 60_000)
  first.unref?.()
  timer = setInterval(tick, CHECK_INTERVAL_MS)
  timer.unref?.()
}
