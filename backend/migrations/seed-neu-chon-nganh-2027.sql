-- Seed: Khảo sát quyết định chọn trường, chọn ngành đại học (3 nhánh: Học sinh / Phụ huynh / Sinh viên)
-- KHÔNG phải migration tự chạy. Cần migration 033 (cột code, show_if). Chạy thủ công:
--   psql -U <user> -d <db> -v ON_ERROR_STOP=1 -f backend/migrations/seed-neu-chon-nganh-2027.sql
-- An toàn khi chạy lại: nếu khảo sát đã có câu trả lời thì bỏ qua, không xoá dữ liệu.
-- Câu 1 (DOITUONG) chọn đối tượng; các câu còn lại hiện theo show_if.
-- Phụ huynh: nhánh 5a (DCS, con là học sinh) và 5b (DRS, con là sinh viên) theo PH_DEM1B.
-- Thang Likert 5 mức, 1 = Hoàn toàn không đồng ý … 5 = Hoàn toàn đồng ý (DRS gốc đảo chiều: chỉnh khi tính điểm).
-- Sinh tự động từ bảng câu hỏi bằng scripts sinh seed (mỗi câu có mã = <nhóm>_<mã gốc>).

DO $$
DECLARE
  sid uuid;
BEGIN
  SELECT id INTO sid FROM ai_portal.surveys WHERE slug = 'chon-nganh-2027';
  IF sid IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM ai_portal.survey_responses WHERE survey_id = sid) THEN
      RAISE NOTICE 'Khảo sát chon-nganh-2027 đã có câu trả lời — bỏ qua, không ghi đè.';
      RETURN;
    END IF;
    DELETE FROM ai_portal.surveys WHERE id = sid;
  END IF;

  INSERT INTO ai_portal.surveys (slug, name, description, is_active, priority, thank_you_message, display_config)
  VALUES (
    'chon-nganh-2027',
    $q$Khảo sát về quyết định chọn trường, chọn ngành đại học$q$,
    $q$Đại học Kinh tế Quốc dân đang tìm hiểu cách học sinh, phụ huynh và sinh viên chọn trường, chọn ngành đại học để tư vấn tuyển sinh tốt hơn. Xin bạn dành vài phút trả lời. Thông tin được giữ kín và chỉ dùng cho phân tích.$q$,
    true,
    20,
    $q$Cảm ơn bạn đã hoàn thành khảo sát! Ý kiến của bạn giúp Đại học Kinh tế Quốc dân tư vấn tuyển sinh tốt hơn.$q$,
    $q${"audience": "all", "trigger": {"type": "after_seconds", "value": 30}, "position": "center", "frequency": {"type": "once_per_n_days", "value": 7}, "reask_days": 0, "dismissible": true, "max_dismissals": 3, "cooldown_days_after_dismiss": 3, "pages_include": [], "pages_exclude": ["/admin", "/login", "/setup"]}$q$::jsonb
  )
  RETURNING id INTO sid;

  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 0, 'single_choice', $q$Bạn là ai?$q$, $q$Chọn đúng đối tượng để hệ thống hiện bộ câu hỏi dành cho bạn.$q$, true,
   $q$[{"id": "hs", "label": "Học sinh THPT"}, {"id": "ph", "label": "Phụ huynh (có con là học sinh THPT hoặc sinh viên)"}, {"id": "sv", "label": "Sinh viên đại học"}]$q$::jsonb, 'DOITUONG', NULL);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 1, 'single_choice', $q$Bạn đang học THPT ở tỉnh/thành phố nào?$q$, NULL, true,
   $q$[{"id": "p01", "label": "Hà Nội"}, {"id": "p02", "label": "Hải Phòng"}, {"id": "p03", "label": "Huế"}, {"id": "p04", "label": "Đà Nẵng"}, {"id": "p05", "label": "TP. Hồ Chí Minh"}, {"id": "p06", "label": "Cần Thơ"}, {"id": "p07", "label": "An Giang"}, {"id": "p08", "label": "Bắc Ninh"}, {"id": "p09", "label": "Cà Mau"}, {"id": "p10", "label": "Cao Bằng"}, {"id": "p11", "label": "Đắk Lắk"}, {"id": "p12", "label": "Điện Biên"}, {"id": "p13", "label": "Đồng Nai"}, {"id": "p14", "label": "Đồng Tháp"}, {"id": "p15", "label": "Gia Lai"}, {"id": "p16", "label": "Hà Tĩnh"}, {"id": "p17", "label": "Hưng Yên"}, {"id": "p18", "label": "Khánh Hòa"}, {"id": "p19", "label": "Lai Châu"}, {"id": "p20", "label": "Lâm Đồng"}, {"id": "p21", "label": "Lạng Sơn"}, {"id": "p22", "label": "Lào Cai"}, {"id": "p23", "label": "Nghệ An"}, {"id": "p24", "label": "Ninh Bình"}, {"id": "p25", "label": "Phú Thọ"}, {"id": "p26", "label": "Quảng Ngãi"}, {"id": "p27", "label": "Quảng Ninh"}, {"id": "p28", "label": "Quảng Trị"}, {"id": "p29", "label": "Sơn La"}, {"id": "p30", "label": "Tây Ninh"}, {"id": "p31", "label": "Thái Nguyên"}, {"id": "p32", "label": "Thanh Hóa"}, {"id": "p33", "label": "Tuyên Quang"}, {"id": "p34", "label": "Vĩnh Long"}]$q$::jsonb, 'HS_DEM2A', $q${"code": "DOITUONG", "in": ["hs"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 2, 'single_choice', $q$Bạn thuộc khu vực ưu tiên tuyển sinh đại học nào?$q$, NULL, true,
   $q$[{"id": "kv1", "label": "KV1"}, {"id": "kv2nt", "label": "KV2-NT"}, {"id": "kv2", "label": "KV2"}, {"id": "kv3", "label": "KV3"}, {"id": "khong_ro", "label": "Không rõ"}]$q$::jsonb, 'HS_DEM2B', $q${"code": "DOITUONG", "in": ["hs"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 3, 'single_choice', $q$Bố mẹ bạn đã từng học đại học chưa?$q$, NULL, true,
   $q$[{"id": "ca_hai_chua", "label": "Cả hai chưa học đại học"}, {"id": "mot_nguoi", "label": "Bố hoặc mẹ đã học đại học"}, {"id": "ca_hai", "label": "Cả hai đã học đại học"}, {"id": "khong_ro", "label": "Không rõ"}]$q$::jsonb, 'HS_DEM4_5', $q${"code": "DOITUONG", "in": ["hs"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 4, 'multi_choice', $q$Bạn dự định xét tuyển đại học bằng phương thức nào? (Có thể chọn nhiều)$q$, NULL, true,
   $q$[{"id": "thpt", "label": "Điểm thi tốt nghiệp THPT"}, {"id": "hocba", "label": "Học bạ"}, {"id": "dgnl", "label": "Đánh giá năng lực – đánh giá tư duy"}, {"id": "ccqt", "label": "Chứng chỉ quốc tế"}, {"id": "thang", "label": "Tuyển thẳng, ưu tiên xét tuyển"}, {"id": "chua", "label": "Chưa quyết định"}]$q$::jsonb, 'HS_DEM7', $q${"code": "DOITUONG", "in": ["hs"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 5, 'single_choice', $q$Tôi muốn có bằng đại học vì bằng đại học được xã hội coi trọng.$q$, $q$Mức độ đồng ý của bạn với nhận định: 1 = Hoàn toàn không đồng ý … 5 = Hoàn toàn đồng ý.$q$, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'HS_PRE2', $q${"code": "DOITUONG", "in": ["hs"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 6, 'single_choice', $q$Tôi muốn học đại học để có thể nói rằng mình có bằng đại học.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'HS_PRE3', $q${"code": "DOITUONG", "in": ["hs"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 7, 'single_choice', $q$Người có bằng đại học được tôn trọng hơn.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'HS_PRE4', $q${"code": "DOITUONG", "in": ["hs"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 8, 'single_choice', $q$Nếu không có áp lực từ gia đình hoặc bạn bè, tôi sẽ không học đại học.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'HS_EXT1', $q${"code": "DOITUONG", "in": ["hs"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 9, 'single_choice', $q$Tôi muốn học đại học để làm hài lòng người khác chứ không phải vì bản thân mình.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'HS_EXT3', $q${"code": "DOITUONG", "in": ["hs"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 10, 'single_choice', $q$Bằng đại học quan trọng với gia đình tôi hơn với bản thân tôi.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'HS_EXT4', $q${"code": "DOITUONG", "in": ["hs"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 11, 'single_choice', $q$Tôi muốn học đại học vì không có lựa chọn nào khác mà mình muốn theo đuổi.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'HS_VAG1', $q${"code": "DOITUONG", "in": ["hs"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 12, 'single_choice', $q$Tôi muốn học đại học vì thấy người khác cũng đi học đại học.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'HS_VAG2', $q${"code": "DOITUONG", "in": ["hs"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 13, 'single_choice', $q$Tôi muốn học đại học vì nghĩ đó là điều đương nhiên, dù chưa có mục tiêu cụ thể.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'HS_VAG3', $q${"code": "DOITUONG", "in": ["hs"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 14, 'single_choice', $q$Tôi chọn trường dựa vào sự nổi tiếng, cơ sở vật chất và hình ảnh của trường.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'HS_BRAND1', $q${"code": "DOITUONG", "in": ["hs"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 15, 'single_choice', $q$Tôi chọn trường dựa vào thứ hạng của trường trên các bảng xếp hạng đại học.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'HS_BRAND2', $q${"code": "DOITUONG", "in": ["hs"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 16, 'single_choice', $q$Tôi chọn trường phù hợp với điểm xét tuyển của mình.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'HS_SCU1', $q${"code": "DOITUONG", "in": ["hs"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 17, 'single_choice', $q$Tôi muốn tận dụng tối đa điểm xét tuyển của mình khi chọn trường.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'HS_SCU2', $q${"code": "DOITUONG", "in": ["hs"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 18, 'single_choice', $q$Nếu có cơ hội vào trường danh tiếng, tôi sẵn sàng chấp nhận ngành học, địa điểm và học phí chưa đúng mong muốn.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'HS_SCU3', $q${"code": "DOITUONG", "in": ["hs"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 19, 'single_choice', $q$Tôi sẵn sàng chấp nhận trường và ngành chưa đúng mong muốn nếu có lợi cho tương lai.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'HS_COM1', $q${"code": "DOITUONG", "in": ["hs"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 20, 'single_choice', $q$Với tôi, đỗ đại học là được, không quan trọng trường nào.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'HS_COM2', $q${"code": "DOITUONG", "in": ["hs"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 21, 'single_choice', $q$Bố mẹ cố gây sức ép để tôi đi theo một hướng nghề nghiệp nhất định.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'HS_PIN5', $q${"code": "DOITUONG", "in": ["hs"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 22, 'single_choice', $q$Bố mẹ cố áp đặt ý kiến khi tôi chọn nghề.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'HS_PIN3', $q${"code": "DOITUONG", "in": ["hs"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 23, 'single_choice', $q$Bố mẹ sẽ thuyết phục tôi từ bỏ ngành nghề mà bố mẹ không thích.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'HS_PIN4', $q${"code": "DOITUONG", "in": ["hs"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 24, 'single_choice', $q$Tôi thấy khó quyết định chọn trường và ngành đại học.$q$, $q$Hãy nghĩ về quyết định chọn trường – ngành đại học của bạn.$q$, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'HS_DCS_U1', $q${"code": "DOITUONG", "in": ["hs"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 25, 'single_choice', $q$Tôi chưa biết chắc nên lựa chọn trường và ngành đại học thế nào.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'HS_DCS_U2', $q${"code": "DOITUONG", "in": ["hs"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 26, 'single_choice', $q$Tôi biết rõ lựa chọn trường và ngành nào là tốt nhất cho mình.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'HS_DCS_U3', $q${"code": "DOITUONG", "in": ["hs"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 27, 'single_choice', $q$Anh/chị có mối quan hệ như thế nào với người học?$q$, NULL, true,
   $q$[{"id": "bo", "label": "Bố"}, {"id": "me", "label": "Mẹ"}, {"id": "giam_ho", "label": "Người giám hộ"}]$q$::jsonb, 'PH_DEM1A', $q${"code": "DOITUONG", "in": ["ph"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 28, 'single_choice', $q$Con anh/chị hiện đang học lớp hoặc năm thứ mấy?$q$, NULL, true,
   $q$[{"id": "hs11", "label": "Học sinh lớp 11"}, {"id": "hs12", "label": "Học sinh lớp 12"}, {"id": "sv1", "label": "Sinh viên năm 1"}, {"id": "sv2", "label": "Sinh viên năm 2"}]$q$::jsonb, 'PH_DEM1B', $q${"code": "DOITUONG", "in": ["ph"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 29, 'single_choice', $q$Trình độ học vấn cao nhất của anh/chị là gì?$q$, NULL, true,
   $q$[{"id": "thcs", "label": "THCS trở xuống"}, {"id": "thpt", "label": "THPT"}, {"id": "tc_cd", "label": "Trung cấp, cao đẳng"}, {"id": "dh", "label": "Đại học"}, {"id": "sau_dh", "label": "Sau đại học"}]$q$::jsonb, 'PH_DEM2', $q${"code": "DOITUONG", "in": ["ph"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 30, 'single_choice', $q$Gia đình anh/chị đang sống ở tỉnh/thành phố nào?$q$, NULL, true,
   $q$[{"id": "p01", "label": "Hà Nội"}, {"id": "p02", "label": "Hải Phòng"}, {"id": "p03", "label": "Huế"}, {"id": "p04", "label": "Đà Nẵng"}, {"id": "p05", "label": "TP. Hồ Chí Minh"}, {"id": "p06", "label": "Cần Thơ"}, {"id": "p07", "label": "An Giang"}, {"id": "p08", "label": "Bắc Ninh"}, {"id": "p09", "label": "Cà Mau"}, {"id": "p10", "label": "Cao Bằng"}, {"id": "p11", "label": "Đắk Lắk"}, {"id": "p12", "label": "Điện Biên"}, {"id": "p13", "label": "Đồng Nai"}, {"id": "p14", "label": "Đồng Tháp"}, {"id": "p15", "label": "Gia Lai"}, {"id": "p16", "label": "Hà Tĩnh"}, {"id": "p17", "label": "Hưng Yên"}, {"id": "p18", "label": "Khánh Hòa"}, {"id": "p19", "label": "Lai Châu"}, {"id": "p20", "label": "Lâm Đồng"}, {"id": "p21", "label": "Lạng Sơn"}, {"id": "p22", "label": "Lào Cai"}, {"id": "p23", "label": "Nghệ An"}, {"id": "p24", "label": "Ninh Bình"}, {"id": "p25", "label": "Phú Thọ"}, {"id": "p26", "label": "Quảng Ngãi"}, {"id": "p27", "label": "Quảng Ninh"}, {"id": "p28", "label": "Quảng Trị"}, {"id": "p29", "label": "Sơn La"}, {"id": "p30", "label": "Tây Ninh"}, {"id": "p31", "label": "Thái Nguyên"}, {"id": "p32", "label": "Thanh Hóa"}, {"id": "p33", "label": "Tuyên Quang"}, {"id": "p34", "label": "Vĩnh Long"}]$q$::jsonb, 'PH_DEM4A', $q${"code": "DOITUONG", "in": ["ph"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 31, 'single_choice', $q$Con anh/chị thuộc khu vực ưu tiên tuyển sinh đại học nào?$q$, NULL, true,
   $q$[{"id": "kv1", "label": "KV1"}, {"id": "kv2nt", "label": "KV2-NT"}, {"id": "kv2", "label": "KV2"}, {"id": "kv3", "label": "KV3"}, {"id": "khong_ro", "label": "Không rõ"}]$q$::jsonb, 'PH_DEM4B', $q${"code": "DOITUONG", "in": ["ph"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 32, 'single_choice', $q$Con tôi muốn có bằng đại học vì bằng đại học được xã hội coi trọng.$q$, $q$Mức độ đồng ý của anh/chị với nhận định: 1 = Hoàn toàn không đồng ý … 5 = Hoàn toàn đồng ý.$q$, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'PH_PRE2', $q${"code": "DOITUONG", "in": ["ph"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 33, 'single_choice', $q$Con tôi muốn học đại học để có thể nói rằng mình có bằng đại học.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'PH_PRE3', $q${"code": "DOITUONG", "in": ["ph"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 34, 'single_choice', $q$Con tôi cho rằng người có bằng đại học được tôn trọng hơn.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'PH_PRE4', $q${"code": "DOITUONG", "in": ["ph"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 35, 'single_choice', $q$Nếu không có áp lực từ gia đình hoặc bạn bè, con tôi sẽ không chọn học đại học.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'PH_EXT1', $q${"code": "DOITUONG", "in": ["ph"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 36, 'single_choice', $q$Con tôi chọn học đại học để làm hài lòng người khác chứ không phải vì bản thân con.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'PH_EXT3', $q${"code": "DOITUONG", "in": ["ph"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 37, 'single_choice', $q$Bằng đại học quan trọng với gia đình hơn với bản thân con tôi.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'PH_EXT4', $q${"code": "DOITUONG", "in": ["ph"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 38, 'single_choice', $q$Con tôi chọn học đại học vì không có lựa chọn nào khác mà con muốn theo đuổi.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'PH_VAG1', $q${"code": "DOITUONG", "in": ["ph"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 39, 'single_choice', $q$Con tôi chọn học đại học vì thấy người khác cũng đi học đại học.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'PH_VAG2', $q${"code": "DOITUONG", "in": ["ph"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 40, 'single_choice', $q$Con tôi chọn học đại học vì nghĩ đó là điều đương nhiên, dù chưa có mục tiêu cụ thể.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'PH_VAG3', $q${"code": "DOITUONG", "in": ["ph"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 41, 'single_choice', $q$Tôi chọn trường cho con dựa vào sự nổi tiếng, cơ sở vật chất và hình ảnh của trường.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'PH_BRAND1', $q${"code": "DOITUONG", "in": ["ph"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 42, 'single_choice', $q$Tôi chọn trường cho con dựa vào thứ hạng của trường trên các bảng xếp hạng đại học.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'PH_BRAND2', $q${"code": "DOITUONG", "in": ["ph"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 43, 'single_choice', $q$Tôi trao đổi với con về sở thích và khả năng của con trong việc chọn nghề.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'PH_PSU1', $q${"code": "DOITUONG", "in": ["ph"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 44, 'single_choice', $q$Tôi đưa ra lời khuyên cho con về các lựa chọn nghề nghiệp.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'PH_PSU4', $q${"code": "DOITUONG", "in": ["ph"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 45, 'single_choice', $q$Tôi trao đổi với con về cơ hội học tập ở các ngành khác nhau.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'PH_PSU5', $q${"code": "DOITUONG", "in": ["ph"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 46, 'single_choice', $q$Tôi cố gây sức ép để con đi theo một hướng nghề nghiệp nhất định.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'PH_PIN5', $q${"code": "DOITUONG", "in": ["ph"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 47, 'single_choice', $q$Tôi cố áp đặt ý kiến của mình khi con chọn nghề.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'PH_PIN3', $q${"code": "DOITUONG", "in": ["ph"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 48, 'single_choice', $q$Tôi sẽ thuyết phục con từ bỏ ngành nghề mà tôi không thích.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'PH_PIN4', $q${"code": "DOITUONG", "in": ["ph"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 49, 'single_choice', $q$Tôi thấy khó quyết định chọn trường và ngành đại học cho con.$q$, $q$Hãy nghĩ về quyết định chọn trường – ngành đại học cho con.$q$, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'PH_DCS_U1', $q${"code": "PH_DEM1B", "in": ["hs11", "hs12"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 50, 'single_choice', $q$Tôi chưa biết chắc nên lựa chọn trường và ngành đại học thế nào cho con.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'PH_DCS_U2', $q${"code": "PH_DEM1B", "in": ["hs11", "hs12"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 51, 'single_choice', $q$Tôi biết rõ lựa chọn trường và ngành nào là tốt nhất cho con.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'PH_DCS_U3', $q${"code": "PH_DEM1B", "in": ["hs11", "hs12"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 52, 'single_choice', $q$Tôi cho rằng quyết định chọn trường và ngành đại học cho con là đúng đắn.$q$, $q$Hãy nghĩ về quyết định chọn trường – ngành đại học mà gia đình đã đưa ra cho con.$q$, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'PH_DRS1', $q${"code": "PH_DEM1B", "in": ["sv1", "sv2"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 53, 'single_choice', $q$Tôi hối tiếc về quyết định chọn trường và ngành đại học cho con.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'PH_DRS2', $q${"code": "PH_DEM1B", "in": ["sv1", "sv2"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 54, 'single_choice', $q$Nếu được chọn lại trường và ngành cho con, tôi vẫn sẽ chọn như trước.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'PH_DRS3', $q${"code": "PH_DEM1B", "in": ["sv1", "sv2"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 55, 'single_choice', $q$Quyết định chọn trường và ngành cho con đã gây nhiều ảnh hưởng xấu đến tôi.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'PH_DRS4', $q${"code": "PH_DEM1B", "in": ["sv1", "sv2"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 56, 'single_choice', $q$Tôi cho rằng quyết định chọn trường và ngành đại học cho con là sáng suốt.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'PH_DRS5', $q${"code": "PH_DEM1B", "in": ["sv1", "sv2"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 57, 'text', $q$Bạn đang học trường đại học nào?$q$, NULL, true,
   $q$[]$q$::jsonb, 'SV_DEM5A', $q${"code": "DOITUONG", "in": ["sv"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 58, 'text', $q$Bạn đang học ngành nào?$q$, NULL, true,
   $q$[]$q$::jsonb, 'SV_DEM5B', $q${"code": "DOITUONG", "in": ["sv"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 59, 'single_choice', $q$Bạn đang là sinh viên năm thứ mấy?$q$, NULL, true,
   $q$[{"id": "nam1", "label": "Năm 1"}, {"id": "nam2", "label": "Năm 2"}]$q$::jsonb, 'SV_DEM5C', $q${"code": "DOITUONG", "in": ["sv"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 60, 'single_choice', $q$Ngành bạn đang học là nguyện vọng thứ mấy khi xét tuyển đại học?$q$, NULL, true,
   $q$[{"id": "nv1", "label": "Nguyện vọng 1"}, {"id": "nv2_3", "label": "Nguyện vọng 2–3"}, {"id": "nv4", "label": "Nguyện vọng 4 trở xuống"}, {"id": "khong_nho", "label": "Không nhớ"}]$q$::jsonb, 'SV_DEM6', $q${"code": "DOITUONG", "in": ["sv"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 61, 'single_choice', $q$Bạn đã trúng tuyển vào ngành hiện tại bằng phương thức nào?$q$, NULL, true,
   $q$[{"id": "thpt", "label": "Điểm thi tốt nghiệp THPT"}, {"id": "hocba", "label": "Học bạ"}, {"id": "dgnl", "label": "Đánh giá năng lực – đánh giá tư duy"}, {"id": "ccqt", "label": "Chứng chỉ quốc tế"}, {"id": "thang", "label": "Tuyển thẳng, ưu tiên xét tuyển"}, {"id": "khac", "label": "Khác (ghi rõ)", "allow_text": true}]$q$::jsonb, 'SV_DEM7', $q${"code": "DOITUONG", "in": ["sv"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 62, 'single_choice', $q$Nếu không có áp lực từ gia đình hoặc bạn bè, tôi đã không học đại học.$q$, $q$Mức độ đồng ý của bạn với nhận định: 1 = Hoàn toàn không đồng ý … 5 = Hoàn toàn đồng ý.$q$, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'SV_EXT1', $q${"code": "DOITUONG", "in": ["sv"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 63, 'single_choice', $q$Tôi đã chọn học đại học để làm hài lòng người khác chứ không phải vì bản thân mình.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'SV_EXT3', $q${"code": "DOITUONG", "in": ["sv"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 64, 'single_choice', $q$Khi đó, bằng đại học quan trọng với gia đình tôi hơn với bản thân tôi.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'SV_EXT4', $q${"code": "DOITUONG", "in": ["sv"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 65, 'single_choice', $q$Tôi vào trường hiện tại vì không có lựa chọn nào khác mà mình muốn theo đuổi.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'SV_VAG1', $q${"code": "DOITUONG", "in": ["sv"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 66, 'single_choice', $q$Tôi vào trường hiện tại vì thấy người khác cũng đi học đại học.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'SV_VAG2', $q${"code": "DOITUONG", "in": ["sv"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 67, 'single_choice', $q$Tôi vào trường hiện tại vì nghĩ học đại học là điều đương nhiên, dù chưa có mục tiêu cụ thể.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'SV_VAG3', $q${"code": "DOITUONG", "in": ["sv"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 68, 'single_choice', $q$Tôi đã chọn trường hiện tại dựa vào sự nổi tiếng, cơ sở vật chất và hình ảnh của trường.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'SV_BRAND1', $q${"code": "DOITUONG", "in": ["sv"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 69, 'single_choice', $q$Tôi đã chọn trường hiện tại dựa vào thứ hạng của trường trên các bảng xếp hạng đại học.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'SV_BRAND2', $q${"code": "DOITUONG", "in": ["sv"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 70, 'single_choice', $q$Khi đăng ký nguyện vọng, tôi sẵn sàng chấp nhận trường và ngành chưa đúng mong muốn nếu có lợi cho tương lai.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'SV_COM1', $q${"code": "DOITUONG", "in": ["sv"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 71, 'single_choice', $q$Khi đăng ký nguyện vọng, với tôi thì đỗ là được, không quan trọng trường nào.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'SV_COM2', $q${"code": "DOITUONG", "in": ["sv"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 72, 'single_choice', $q$Tôi thường ước mình đã không chọn ngành này.$q$, $q$Các nhận định sau nói về ngành bạn đang học.$q$, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'SV_AMS1', $q${"code": "DOITUONG", "in": ["sv"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 73, 'single_choice', $q$Tôi ước mình cảm thấy hài lòng hơn với ngành đã chọn.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'SV_AMS2', $q${"code": "DOITUONG", "in": ["sv"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 74, 'single_choice', $q$Tôi đang nghiêm túc cân nhắc việc chuyển ngành.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'SV_AMS3', $q${"code": "DOITUONG", "in": ["sv"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 75, 'single_choice', $q$Nhìn chung, tôi hài lòng với ngành mình đã chọn.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'SV_AMS4', $q${"code": "DOITUONG", "in": ["sv"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 76, 'single_choice', $q$Tôi có cảm nhận tốt về ngành mình đã chọn.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'SV_AMS5', $q${"code": "DOITUONG", "in": ["sv"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 77, 'single_choice', $q$Tôi muốn trao đổi với ai đó về việc chuyển ngành.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'SV_AMS6', $q${"code": "DOITUONG", "in": ["sv"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 78, 'single_choice', $q$Tôi cho rằng quyết định chọn trường và ngành hiện tại là đúng đắn.$q$, $q$Hãy nghĩ về quyết định chọn trường – ngành mà bạn đã đưa ra.$q$, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'SV_DRS1', $q${"code": "DOITUONG", "in": ["sv"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 79, 'single_choice', $q$Tôi hối tiếc về quyết định chọn trường và ngành hiện tại.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'SV_DRS2', $q${"code": "DOITUONG", "in": ["sv"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 80, 'single_choice', $q$Nếu được chọn lại trường và ngành, tôi vẫn sẽ chọn như trước.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'SV_DRS3', $q${"code": "DOITUONG", "in": ["sv"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 81, 'single_choice', $q$Quyết định chọn trường và ngành hiện tại đã gây nhiều ảnh hưởng xấu đến tôi.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'SV_DRS4', $q${"code": "DOITUONG", "in": ["sv"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 82, 'single_choice', $q$Tôi cho rằng quyết định chọn trường và ngành hiện tại là sáng suốt.$q$, NULL, true,
   $q$[{"id": "1", "label": "Hoàn toàn không đồng ý"}, {"id": "2", "label": "Không đồng ý"}, {"id": "3", "label": "Phân vân"}, {"id": "4", "label": "Đồng ý"}, {"id": "5", "label": "Hoàn toàn đồng ý"}]$q$::jsonb, 'SV_DRS5', $q${"code": "DOITUONG", "in": ["sv"]}$q$::jsonb);
  INSERT INTO ai_portal.survey_questions (survey_id, order_index, type, title, description, is_required, options, code, show_if) VALUES
  (sid, 83, 'single_choice', $q$Nếu được lựa chọn lại từ đầu, bạn sẽ làm gì?$q$, NULL, true,
   $q$[{"id": "giu", "label": "Vẫn chọn ngành này, ở trường này"}, {"id": "nganh_khac", "label": "Chọn ngành khác, cùng trường"}, {"id": "truong_khac", "label": "Chọn cùng ngành, ở trường khác"}, {"id": "ca_hai_khac", "label": "Chọn ngành khác, ở trường khác"}, {"id": "khong_hoc", "label": "Không học đại học"}, {"id": "chua_biet", "label": "Chưa biết"}]$q$::jsonb, 'SV_RECH', $q${"code": "DOITUONG", "in": ["sv"]}$q$::jsonb);
END$$;
