/**
 * Chia sẻ dự án = chia sẻ cả lịch sử trò chuyện: chủ và thành viên dự án đọc được phiên của nhau (chỉ đọc).
 * Chỉ tính phiên do chủ hoặc thành viên HIỆN TẠI của dự án tạo, chưa xoá. Viết/sửa/xoá vẫn chỉ chủ phiên (lib/chat/access.ts).
 */
import { query } from "../db"
import { getProjectAccess, roleOf } from "../project-access"
import { SYSTEM_USER_ID, GUEST_USER_ID } from "./constants"

const SHARED_BUCKETS = new Set([SYSTEM_USER_ID, GUEST_USER_ID])

export async function canReadAsProjectMember(caller: { id: string | null; email: string | null }, sessionId: string): Promise<boolean> {
  if (!caller.id || SHARED_BUCKETS.has(caller.id)) return false
  const r = await query<{ user_id: string; project_id: string | null; deleted_at: unknown; email: string | null }>(
    `SELECT cs.user_id::text AS user_id, cs.project_id::text AS project_id, cs.deleted_at, u.email::text AS email
       FROM ai_portal.chat_sessions cs LEFT JOIN ai_portal.users u ON u.id = cs.user_id
      WHERE cs.id = $1::uuid LIMIT 1`,
    [sessionId]
  )
  const s = r.rows[0]
  if (!s || !s.project_id || s.deleted_at || SHARED_BUCKETS.has(s.user_id)) return false
  const access = await getProjectAccess(s.project_id, caller.id, caller.email)
  // Phiên do người ngoài gắn project_id (hoặc người đã bị gỡ khỏi dự án) không được chia sẻ.
  return !!access && roleOf(access.row, s.user_id, s.email) !== null
}
