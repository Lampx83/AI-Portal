/**
 * Thử nghiệm đối chứng: tra cứu có cá nhân hoá (personalized) so với không (control).
 *
 * - Tắt (mặc định): mọi người ở nhánh `personalized`, KHÔNG ghi gì vào experiment_assignments.
 * - Bật (setting personalization_experiment_enabled = true): mỗi người được chia nhánh theo băm ổn định
 *   sha256(experiment:userId), rồi ĐÓNG BĂNG vào ai_portal.experiment_assignments ở lần gặp đầu tiên. Đổi tỷ lệ về sau
 *   chỉ ảnh hưởng người chưa được chia; người đã chia giữ nguyên nhánh.
 * - `personalization_experiment_ratio` = tỷ lệ người vào nhánh ĐỐI CHỨNG (control), mặc định 0.5, kẹp trong [0, 1].
 * - Khách dùng chung (GUEST/SYSTEM) và người chưa đăng nhập không phải một người → luôn `personalized`, không ghi.
 *
 * Đọc setting thẳng từ ai_portal.app_settings (cache ngắn trong bộ nhớ) để không phụ thuộc danh sách khoá của
 * runtime-config; ghi qua setExperimentConfig() sẽ làm mới cache.
 */
import crypto from "crypto"
import { query } from "./db"
import { getSetting, setSettingsCache } from "./settings"
import { recordEvent, isSharedUserId } from "./events/record"
import type { ExperimentArm } from "./personalization/types"

export const DEFAULT_EXPERIMENT = "personalized_search"
export const SETTING_ENABLED = "personalization_experiment_enabled"
export const SETTING_RATIO = "personalization_experiment_ratio"
export const DEFAULT_CONTROL_RATIO = 0.5

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const SETTINGS_TTL_MS = 30_000

const settingCache = new Map<string, { value: string; at: number }>()

/** Đọc một khoá app_settings (ưu tiên giá trị mới trong DB, rơi về getSetting). Không bao giờ ném lỗi. */
export async function readAppSetting(key: string): Promise<string> {
  const hit = settingCache.get(key)
  if (hit && Date.now() - hit.at < SETTINGS_TTL_MS) return hit.value
  let value = ""
  try {
    const r = await query<{ value: string }>(`SELECT value FROM ai_portal.app_settings WHERE key = $1 LIMIT 1`, [key])
    value = String(r.rows[0]?.value ?? "").trim()
  } catch {
    value = ""
  }
  if (!value) value = getSetting(key)
  settingCache.set(key, { value, at: Date.now() })
  return value
}

export function invalidateSettingCache(key?: string): void {
  if (key) settingCache.delete(key)
  else settingCache.clear()
}

export function parseBool(v: unknown): boolean {
  const s = String(v ?? "").trim().toLowerCase()
  return s === "true" || s === "1" || s === "on" || s === "yes"
}

/** Tỷ lệ nhánh đối chứng hợp lệ trong [0, 1]; sai/rỗng → mặc định 0.5. */
export function parseRatio(v: unknown): number {
  if (v === null || v === undefined || String(v).trim() === "") return DEFAULT_CONTROL_RATIO
  const n = Number(v)
  if (!Number.isFinite(n)) return DEFAULT_CONTROL_RATIO
  return Math.min(1, Math.max(0, n))
}

/** Số thực ổn định trong [0, 1) suy từ băm sha256 của experiment + userId (hàm thuần). */
export function stableUnit(userId: string, experiment: string): number {
  const h = crypto.createHash("sha256").update(`${experiment}:${userId.toLowerCase()}`).digest()
  // 6 byte đầu → số nguyên < 2^48, chia 2^48: đủ mịn và không tràn số nguyên an toàn của JS.
  return h.readUIntBE(0, 6) / 2 ** 48
}

/** Chia nhánh theo băm ổn định (hàm thuần): u < controlRatio → control, ngược lại personalized. */
export function assignArm(userId: string, experiment: string, controlRatio: number): ExperimentArm {
  return stableUnit(userId, experiment) < controlRatio ? "control" : "personalized"
}

export interface ExperimentConfig {
  enabled: boolean
  /** Tỷ lệ vào nhánh đối chứng. */
  controlRatio: number
}

export async function getExperimentConfig(): Promise<ExperimentConfig> {
  const [en, ratio] = await Promise.all([readAppSetting(SETTING_ENABLED), readAppSetting(SETTING_RATIO)])
  return { enabled: parseBool(en), controlRatio: parseRatio(ratio) }
}

/** Ghi cấu hình thử nghiệm (admin). */
export async function setExperimentConfig(cfg: { enabled?: boolean; controlRatio?: number }): Promise<ExperimentConfig> {
  const entries: Record<string, string> = {}
  if (typeof cfg.enabled === "boolean") entries[SETTING_ENABLED] = cfg.enabled ? "true" : "false"
  if (cfg.controlRatio !== undefined) entries[SETTING_RATIO] = String(parseRatio(cfg.controlRatio))
  for (const [k, v] of Object.entries(entries)) {
    await query(
      `INSERT INTO ai_portal.app_settings (key, value) VALUES ($1, $2)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [k, v]
    )
  }
  setSettingsCache(entries)
  invalidateSettingCache()
  return getExperimentConfig()
}

export interface ArmOptions {
  /** true → ghi sự kiện experiment_exposure (mặc định false để nơi gọi tự ghi, tránh đếm đôi). */
  expose?: boolean
  /** Ngữ cảnh ngắn đi kèm sự kiện phơi nhiễm (vd { surface: "literature" }). */
  exposurePayload?: Record<string, unknown>
}

/** Đọc nhánh đã đóng băng của một người (không tạo mới). null nếu chưa được chia. */
export async function getFrozenArm(userId: string, experiment: string = DEFAULT_EXPERIMENT): Promise<ExperimentArm | null> {
  if (!UUID_RE.test(userId)) return null
  try {
    const r = await query<{ arm: string }>(
      `SELECT arm FROM ai_portal.experiment_assignments WHERE user_id = $1::uuid AND experiment = $2 LIMIT 1`,
      [userId, experiment]
    )
    const arm = r.rows[0]?.arm
    return arm === "control" || arm === "personalized" ? arm : null
  } catch {
    return null
  }
}

/**
 * Nhánh thử nghiệm của người dùng. Không bao giờ ném lỗi: có sự cố → `personalized`.
 */
export async function getExperimentArm(
  userId: string | null | undefined,
  experiment: string = DEFAULT_EXPERIMENT,
  opts: ArmOptions = {}
): Promise<ExperimentArm> {
  if (!userId || !UUID_RE.test(userId) || isSharedUserId(userId)) return "personalized"
  let arm: ExperimentArm = "personalized"
  try {
    const cfg = await getExperimentConfig()
    if (!cfg.enabled) return "personalized"
    const frozen = await getFrozenArm(userId, experiment)
    if (frozen) {
      arm = frozen
    } else {
      const wanted = assignArm(userId, experiment, cfg.controlRatio)
      // ON CONFLICT DO NOTHING + đọc lại: hai yêu cầu đồng thời vẫn cho cùng một kết quả.
      await query(
        `INSERT INTO ai_portal.experiment_assignments (user_id, experiment, arm)
         SELECT u.id, $2, $3 FROM ai_portal.users u WHERE u.id = $1::uuid
         ON CONFLICT (user_id, experiment) DO NOTHING`,
        [userId, experiment, wanted]
      )
      arm = (await getFrozenArm(userId, experiment)) ?? wanted
    }
  } catch (e) {
    console.warn("[experiments] getExperimentArm lỗi:", (e as Error)?.message || e)
    return "personalized"
  }
  if (opts.expose) {
    void recordEvent({
      userId,
      type: "experiment_exposure",
      arm,
      payload: { ...(opts.exposurePayload ?? {}), experiment, arm },
    })
  }
  return arm
}
