-- =====================================================
-- 回滾 create_writing_expression_2_rpcs.sql
--
-- 🔴 執行前必須取得網站擁有者批准。gsat-staging 已不再維護（2026-12-26 改為本機驗收＋正式站白名單測試）。
--    本機驗收：scripts/writing-coach-local-acceptance.ts；正式站步驟與回滾：docs/ai-teaching/M1_PRODUCTION_CANARY_RUNBOOK.md
-- 只刪函式，不動資料。
-- =====================================================

BEGIN;
-- 新表的外鍵會短暫鎖住 writing_submissions／writing_texts／auth.users：等不到鎖就放棄，不讓登入與交作文排隊
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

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

COMMIT;
