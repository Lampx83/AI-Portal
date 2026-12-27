-- 035: thêm quyền «viewer»: vào trang quản trị để xem, không sửa hay xoá (is_admin vẫn là false).
-- Idempotent: chạy lại an toàn.

ALTER TABLE ai_portal.users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE ai_portal.users ADD CONSTRAINT users_role_check CHECK (role IN ('user', 'viewer', 'admin', 'developer'));
