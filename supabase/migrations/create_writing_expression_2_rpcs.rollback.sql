-- =====================================================
-- 回滾 create_writing_expression_2_rpcs.sql
--
-- 🔴 先在 gsat-staging 執行並確認，再在 production 執行。
--    （gsat-staging 在 Supabase 免費組織，可能已自動暫停：執行前先 Restore。見 docs/STAGING.md）
-- 只刪函式，不動資料。
-- =====================================================

DROP FUNCTION IF EXISTS writing_expression_record_generation(JSONB);
DROP FUNCTION IF EXISTS writing_expression_set_json(UUID, BOOLEAN);
DROP FUNCTION IF EXISTS writing_expression_admin_get(UUID);
DROP FUNCTION IF EXISTS writing_expression_assert_draft(UUID);
DROP FUNCTION IF EXISTS writing_expression_admin_update_variant(UUID, JSONB);
DROP FUNCTION IF EXISTS writing_expression_admin_add_variant(UUID, JSONB);
DROP FUNCTION IF EXISTS writing_expression_admin_mark(TEXT, UUID, BOOLEAN, BOOLEAN);
DROP FUNCTION IF EXISTS writing_expression_admin_publish(UUID, TEXT);
DROP FUNCTION IF EXISTS writing_expression_admin_unpublish(UUID);
DROP FUNCTION IF EXISTS writing_expression_admin_followup(UUID);
DROP FUNCTION IF EXISTS writing_expression_student_get(UUID);
DROP FUNCTION IF EXISTS writing_expression_student_save(TEXT, UUID, TEXT);
DROP FUNCTION IF EXISTS writing_expression_student_update_note(UUID, TEXT);
DROP FUNCTION IF EXISTS writing_expression_student_bank();
DROP FUNCTION IF EXISTS writing_expression_require_feature();
DROP FUNCTION IF EXISTS writing_expression_record_review(UUID, JSONB);
DROP FUNCTION IF EXISTS writing_expression_admin_list(INTEGER);
DROP FUNCTION IF EXISTS writing_expression_admin_clear_fact_check(UUID, TEXT);
DROP FUNCTION IF EXISTS writing_expression_admin_recommend(TEXT, UUID, TEXT);
DROP FUNCTION IF EXISTS writing_expression_admin_update_recommendation(UUID, JSONB);
DROP FUNCTION IF EXISTS writing_expression_admin_unrecommend(UUID);
DROP FUNCTION IF EXISTS writing_expression_admin_move_recommendation(UUID, INTEGER);
DROP FUNCTION IF EXISTS writing_expression_student_list();
