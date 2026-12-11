-- 034: tự điền hồ sơ nghiên cứu
--  - autofill: gợi ý của AI (lĩnh vực, chủ đề, đối tượng) suy từ tên công trình: { hash, values }.
--  - dismissed: id các mục tự điền mà người dùng đã xoá; hệ thống không điền lại.
-- Idempotent: chạy lại an toàn.

ALTER TABLE ai_portal.user_research_profiles ADD COLUMN IF NOT EXISTS autofill JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE ai_portal.user_research_profiles ADD COLUMN IF NOT EXISTS dismissed TEXT[] NOT NULL DEFAULT '{}';
