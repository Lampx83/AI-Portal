-- Tối thiểu hoá dữ liệu đã đồng bộ: bỏ các trường không dùng cho cá nhân hoá
-- (mã số, chức vụ, ngạch/hạng, đơn vị cấp trên, tình trạng; với người học: hệ, lớp).
UPDATE ai_portal.user_research_profiles
   SET imported = (imported - ARRAY['parentUnit','title','position','employeeCode','employmentStatus'])
                  #- '{student,level}' #- '{student,classCode}',
       updated_at = now()
 WHERE imported IS NOT NULL
   AND (imported ?| ARRAY['parentUnit','title','position','employeeCode','employmentStatus']
        OR COALESCE(imported->'student', '{}'::jsonb) ?| ARRAY['level','classCode']);
