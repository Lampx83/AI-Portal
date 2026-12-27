/**
 * Hai mức vào trang quản trị: «admin» làm mọi việc, «viewer» chỉ xem. Người chỉ xem có is_admin = false nên ở mọi nơi khác
 * (công cụ nhúng, hội thoại, dự án) họ là người dùng thường.
 * Danh sách được xem là danh sách cho phép: đường mới thêm mặc định bị chặn. Cố ý không có CSDL, kho tệp, bản sao lưu,
 * cấu hình có khoá, hội thoại, dự án của người khác và mọi đường tải tệp xuất.
 */
import { isAlwaysAdmin } from "./admin-utils"
import { query } from "./db"

export type AdminRole = "admin" | "viewer" | null

const UUID = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}"
const VIEWER_PATHS = new RegExp(
  "^/api/admin/(?:" +
    [
      "stats/[a-z-]+", "usage-stats", "monitoring/(?:health|regression|alerts)", "monitoring/regression/runs/[0-9a-z-]+", "db/stats",
      "users", "agents", `agents/${UUID}`, "agents/test-results", "tools", `tools/${UUID}`, "categories", "app-settings", "tool-names",
      "feedback", "pages/(?:welcome|guide)", "settings/branding", "profile-sync/status", "research-data/summary", "literature/status", "deadlines",
    ].join("|") +
    ")/?$"
)

export function viewerMayRead(method: string, path: string): boolean {
  return (method === "GET" || method === "HEAD") && VIEWER_PATHS.test(path)
}

export function roleFromRow(row: { role?: string | null; is_admin?: boolean | null } | undefined): AdminRole {
  if (!row) return null
  if (row.role === "admin" || row.role === "developer" || row.is_admin) return "admin"
  return row.role === "viewer" ? "viewer" : null
}

/**
 * Luôn đọc CSDL, không tin cờ is_admin nằm trong cookie phiên: cookie cũ còn hạn cả tháng sau khi đã bị hạ quyền.
 * Lỗi thì ném ra để nơi gọi từ chối.
 */
export async function adminRoleOf(token: { id?: string; email?: string } | null | undefined): Promise<AdminRole> {
  if (!token) return null
  if (isAlwaysAdmin(token.email)) return "admin"
  if (!token.id) return null
  const r = await query<{ role?: string; is_admin?: boolean }>(`SELECT COALESCE(role, 'user') AS role, is_admin FROM ai_portal.users WHERE id = $1::uuid LIMIT 1`, [token.id])
  return roleFromRow(r.rows[0])
}
