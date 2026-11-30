-- 028: hồ sơ nghiên cứu của người dùng (cá nhân hoá)
--  - user_research_profiles: imported = dữ liệu nhập từ nguồn ngoài (HRM, API sinh viên…; người dùng chỉ đọc),
--    declared = người dùng tự khai (sửa được). Hai phần tách riêng để đồng bộ không bao giờ đè dữ liệu tự khai.
--  - profile_sync_runs: lịch sử các lần đồng bộ hồ sơ (chỉ thống kê, không chứa danh sách người).
-- Idempotent: chạy lại an toàn.

CREATE TABLE IF NOT EXISTS ai_portal.user_research_profiles (
  user_id             UUID PRIMARY KEY REFERENCES ai_portal.users(id) ON DELETE CASCADE,
  imported            JSONB NOT NULL DEFAULT '{}'::jsonb,
  imported_source     TEXT,
  imported_at         TIMESTAMPTZ,
  declared            JSONB NOT NULL DEFAULT '{}'::jsonb,
  declared_updated_at TIMESTAMPTZ,
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE ai_portal.user_research_profiles IS
  'Hồ sơ nghiên cứu: imported (nguồn ngoài, chỉ đọc với người dùng) + declared (tự khai, sửa được).';
COMMENT ON COLUMN ai_portal.user_research_profiles.imported_source IS 'Nguồn nhập: hrm | student_api';

CREATE INDEX IF NOT EXISTS idx_user_research_profiles_imported_at
  ON ai_portal.user_research_profiles (imported_at);

CREATE TABLE IF NOT EXISTS ai_portal.profile_sync_runs (
  id          BIGSERIAL PRIMARY KEY,
  started_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ,
  trigger     TEXT NOT NULL DEFAULT 'manual',   -- manual | schedule
  status      TEXT NOT NULL DEFAULT 'running',  -- running | ok | error | not_configured
  stats       JSONB NOT NULL DEFAULT '{}'::jsonb,
  error       TEXT
);

CREATE INDEX IF NOT EXISTS idx_profile_sync_runs_started
  ON ai_portal.profile_sync_runs (started_at DESC);
