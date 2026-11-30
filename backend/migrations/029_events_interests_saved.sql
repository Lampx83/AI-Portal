-- 029: sự kiện hành vi → sở thích, bài báo đã lưu, thử nghiệm đối chứng (mảng E cá nhân hoá).
--  - saved_papers: bài báo người dùng lưu (xoá mềm bằng deleted_at; duy nhất (user_id, paper_key) khi chưa xoá).
--  - user_interests: chủ đề quan tâm (tự khai hoặc hệ thống suy luận), người dùng xác nhận/bỏ/sửa được.
--  - experiment_assignments: nhánh thử nghiệm của từng người, đóng băng khi gặp lần đầu.
-- Idempotent: chạy lại an toàn. Chỉ thêm, không sửa migration cũ.

CREATE TABLE IF NOT EXISTS ai_portal.saved_papers (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES ai_portal.users(id) ON DELETE CASCADE,
  paper_key   TEXT NOT NULL,
  doi         TEXT,
  title       TEXT NOT NULL,
  authors     JSONB NOT NULL DEFAULT '[]'::jsonb,
  year        INTEGER,
  venue       TEXT,
  url         TEXT,
  oa_url      TEXT,
  abstract    TEXT,
  source      TEXT,
  project_id  UUID REFERENCES ai_portal.projects(id) ON DELETE SET NULL,
  note        TEXT,
  tags        JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at  TIMESTAMPTZ
);

-- Duy nhất theo (người, bài) khi chưa xoá mềm: lưu lại sau khi bỏ lưu sẽ tạo dòng mới.
CREATE UNIQUE INDEX IF NOT EXISTS uq_saved_papers_user_key
  ON ai_portal.saved_papers (user_id, paper_key) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_saved_papers_user_time
  ON ai_portal.saved_papers (user_id, created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_saved_papers_project
  ON ai_portal.saved_papers (project_id) WHERE deleted_at IS NULL AND project_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS ai_portal.user_interests (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES ai_portal.users(id) ON DELETE CASCADE,
  topic_key   TEXT NOT NULL,
  label       TEXT NOT NULL,
  weight      REAL NOT NULL DEFAULT 0.5,
  source      TEXT NOT NULL CHECK (source IN ('declared', 'inferred')),
  status      TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'confirmed', 'rejected')),
  evidence    JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at  TIMESTAMPTZ,
  UNIQUE (user_id, topic_key)
);
CREATE INDEX IF NOT EXISTS idx_user_interests_user
  ON ai_portal.user_interests (user_id) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS ai_portal.experiment_assignments (
  user_id      UUID NOT NULL REFERENCES ai_portal.users(id) ON DELETE CASCADE,
  experiment   TEXT NOT NULL,
  arm          TEXT NOT NULL CHECK (arm IN ('control', 'personalized')),
  assigned_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, experiment)
);
CREATE INDEX IF NOT EXISTS idx_experiment_assignments_exp_arm
  ON ai_portal.experiment_assignments (experiment, arm);

-- Phục vụ báo cáo nghiên cứu (đếm theo nhánh/loại/ngày) và xuất dữ liệu theo khoảng thời gian.
CREATE INDEX IF NOT EXISTS idx_user_events_arm_type
  ON ai_portal.user_events (arm, type, created_at DESC) WHERE deleted_at IS NULL;

COMMENT ON TABLE ai_portal.saved_papers IS 'Bài báo người dùng đã lưu (xoá mềm).';
COMMENT ON TABLE ai_portal.user_interests IS 'Sở thích nghiên cứu: tự khai hoặc hệ thống suy luận; người dùng xác nhận/bỏ/sửa được.';
COMMENT ON TABLE ai_portal.experiment_assignments IS 'Nhánh thử nghiệm đối chứng của từng người (đóng băng lần đầu gặp).';
