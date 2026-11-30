/** Đọc cờ quyền riêng tư của người dùng (users.settings_json.privacy). Mặc định BẬT theo dõi hành vi (đã có thông báo minh bạch). */
import { query } from "../db"

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function isBehaviorTrackingEnabled(userId: string): Promise<boolean> {
  if (!UUID_RE.test(userId)) return false
  try {
    const r = await query<{ v: string | null }>(
      `SELECT settings_json->'privacy'->>'behaviorTracking' AS v FROM ai_portal.users WHERE id = $1::uuid LIMIT 1`,
      [userId]
    )
    return (r.rows[0]?.v ?? "true") !== "false"
  } catch {
    return true
  }
}
