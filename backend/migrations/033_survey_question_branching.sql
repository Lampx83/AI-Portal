-- Migration 033: Rẽ nhánh câu hỏi khảo sát (dùng chung cho mọi bản)
-- - code: mã câu hỏi ổn định (vd "DOITUONG", "PRE2"), dùng để tham chiếu và để xuất dữ liệu phân tích.
-- - show_if: điều kiện hiện câu hỏi. NULL = luôn hiện.
--     { "code": "<mã câu hỏi điều kiện>", "in": ["<option id>", ...] }
--   Câu chỉ hiện khi câu điều kiện đang hiện và người trả lời chọn một trong các phương án "in".
--   Câu bị ẩn không bắt buộc và không được lưu vào câu trả lời.

ALTER TABLE ai_portal.survey_questions ADD COLUMN IF NOT EXISTS code TEXT;
ALTER TABLE ai_portal.survey_questions ADD COLUMN IF NOT EXISTS show_if JSONB;

COMMENT ON COLUMN ai_portal.survey_questions.code IS
'Mã câu hỏi ổn định trong một khảo sát (vd DOITUONG, PRE2). Dùng cho show_if và xuất dữ liệu.';
COMMENT ON COLUMN ai_portal.survey_questions.show_if IS
'Điều kiện hiện câu hỏi: { "code": "<mã câu điều kiện>", "in": ["option_id", ...] }. NULL = luôn hiện.';
