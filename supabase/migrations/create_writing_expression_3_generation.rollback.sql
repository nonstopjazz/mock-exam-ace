-- =====================================================
-- 回滾 create_writing_expression_3_generation.sql
-- 只移除 M2 新增的物件；不碰 migration 1、2 的任何東西，已產生的教材（writing_expression_sets）保留。
-- ⚠️ 會刪除 DeepSeek 用量紀錄。需要保留的話，先匯出 writing_expression_generation_log。
-- =====================================================
BEGIN;
DROP FUNCTION IF EXISTS writing_expression_admin_usage(INTEGER);
DROP FUNCTION IF EXISTS writing_expression_admin_get_set(UUID);
DROP FUNCTION IF EXISTS writing_expression_admin_essay_status(UUID);
DROP FUNCTION IF EXISTS writing_expression_gen_finish(UUID, TEXT, UUID, TEXT, JSONB, INTEGER, INTEGER, TEXT);
DROP FUNCTION IF EXISTS writing_expression_gen_reserve(UUID, TEXT, UUID);
DROP FUNCTION IF EXISTS writing_expression_usage_today();
DROP FUNCTION IF EXISTS writing_expression_quota();
DROP TABLE IF EXISTS writing_expression_generation_log;
COMMIT;
