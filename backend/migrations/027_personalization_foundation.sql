-- 027: nền tảng cá nhân hoá
--  - user_events: nhật ký hành vi theo từng người (tìm kiếm, xem/lưu bài báo, phản hồi gợi ý…).
--    Người dùng tắt được (users.settings_json.privacy.behaviorTracking = false), xem/xuất/đặt lại được.
--    Không xoá cứng khi "đặt lại": chỉ đánh dấu deleted_at (loại khỏi mọi phép tính).
--  - projects.research_context: bối cảnh nghiên cứu có cấu trúc của dự án (câu hỏi, biến, loại dữ liệu, phương pháp…).
-- Idempotent: chạy lại an toàn.

CREATE TABLE IF NOT EXISTS ai_portal.user_events (
  id          BIGSERIAL PRIMARY KEY,
  user_id     UUID NOT NULL REFERENCES ai_portal.users(id) ON DELETE CASCADE,
  type        TEXT NOT NULL,
  object_type TEXT,
  object_id   TEXT,
  payload     JSONB NOT NULL DEFAULT '{}'::jsonb,
  arm         TEXT,
  session_key TEXT,
  source      TEXT NOT NULL DEFAULT 'web',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at  TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_user_events_user_time
  ON ai_portal.user_events (user_id, created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_user_events_type_time
  ON ai_portal.user_events (type, created_at DESC);

COMMENT ON TABLE ai_portal.user_events IS 'Nhật ký hành vi theo người dùng (cá nhân hoá, nghiên cứu). Tắt/xem/xuất/đặt lại được.';
COMMENT ON COLUMN ai_portal.user_events.arm IS 'Nhánh thử nghiệm lúc phát sinh sự kiện (control | personalized), nếu có';

ALTER TABLE ai_portal.projects ADD COLUMN IF NOT EXISTS research_context JSONB;
COMMENT ON COLUMN ai_portal.projects.research_context IS
  'Bối cảnh nghiên cứu: {researchQuestion, independentVars[], dependentVars[], dataType, methods[], plannedData, keywords[]}';
