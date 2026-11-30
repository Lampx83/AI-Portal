-- 030: bộ nhớ đệm tra cứu bài báo nhiều nguồn (kết quả từng nguồn, bản dịch truy vấn, gợi ý theo người).
-- Chỉ là cache: xoá bất kỳ lúc nào cũng an toàn (không phải dữ liệu người dùng). Idempotent: chạy lại an toàn.

CREATE TABLE IF NOT EXISTS ai_portal.literature_cache (
  cache_key  TEXT PRIMARY KEY,
  kind       TEXT NOT NULL,
  request    JSONB NOT NULL DEFAULT '{}'::jsonb,
  response   JSONB NOT NULL DEFAULT '{}'::jsonb,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_literature_cache_expires ON ai_portal.literature_cache (expires_at);
CREATE INDEX IF NOT EXISTS idx_literature_cache_kind ON ai_portal.literature_cache (kind);

COMMENT ON TABLE ai_portal.literature_cache IS 'Cache tra cứu bài báo: kind = search | translate | recommend. Khoá = băm sha256 của yêu cầu chuẩn hoá.';
