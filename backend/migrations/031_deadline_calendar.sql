-- 031: lịch hạn theo trường/khoa/đơn vị + bỏ qua gợi ý của trợ lý dự án
--  - deadline_calendar: các mốc hạn do quản trị viên nhập (nộp đề cương, đăng ký đề tài, báo cáo giữa kỳ…).
--    Xoá mềm bằng archived_at (không xoá cứng).
--    unit_key: id đơn vị (departments.id) hoặc tên đơn vị; khi so khớp, hai vế đều được chuẩn hoá (bỏ dấu, chữ thường).
--  - project_advice_dismissals: người dùng bấm "Bỏ qua" một gợi ý của trợ lý phát hiện điểm bất hợp lý → không hiện lại cho họ.
--  - Chỉ mục UNIQUE chống trùng thông báo nhắc hạn (type = 'deadline_calendar', khoá payload.dedupe_key).
-- projects.research_context đã được thêm ở migration 027.
-- Idempotent: chạy lại an toàn.

CREATE TABLE IF NOT EXISTS ai_portal.deadline_calendar (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title        TEXT NOT NULL,
  description  TEXT,
  due_date     DATE NOT NULL,
  scope        TEXT NOT NULL CHECK (scope IN ('school', 'faculty', 'department')),
  unit_key     TEXT,
  project_type TEXT,
  link_url     TEXT,
  created_by   UUID REFERENCES ai_portal.users(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  archived_at  TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_deadline_calendar_due
  ON ai_portal.deadline_calendar (due_date) WHERE archived_at IS NULL;

COMMENT ON TABLE ai_portal.deadline_calendar IS 'Lịch hạn nghiên cứu theo trường/khoa/đơn vị (quản trị viên nhập). Xoá mềm bằng archived_at.';
COMMENT ON COLUMN ai_portal.deadline_calendar.unit_key IS 'Với scope faculty/department: departments.id hoặc tên đơn vị (so khớp sau khi bỏ dấu, chữ thường). NULL với scope school.';
COMMENT ON COLUMN ai_portal.deadline_calendar.project_type IS 'Loại dự án áp dụng (tuỳ chọn, ví dụ student_research, thesis, paper); NULL = mọi loại.';

CREATE TABLE IF NOT EXISTS ai_portal.project_advice_dismissals (
  user_id      UUID NOT NULL REFERENCES ai_portal.users(id) ON DELETE CASCADE,
  project_id   UUID NOT NULL REFERENCES ai_portal.projects(id) ON DELETE CASCADE,
  rule_id      TEXT NOT NULL,
  dismissed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, project_id, rule_id)
);

COMMENT ON TABLE ai_portal.project_advice_dismissals IS 'Gợi ý của trợ lý dự án mà người dùng đã bỏ qua (theo người, dự án, mã quy tắc).';

CREATE UNIQUE INDEX IF NOT EXISTS uq_notifications_deadline_calendar
  ON ai_portal.notifications ((payload->>'dedupe_key')) WHERE type = 'deadline_calendar';
