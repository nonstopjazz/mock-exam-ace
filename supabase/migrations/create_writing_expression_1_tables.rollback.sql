-- =====================================================
-- 回滾 create_writing_expression_1_tables.sql
--
-- 🔴 執行前必須取得網站擁有者批准。gsat-staging 已不再維護（2026-12-26 改為本機驗收＋正式站白名單測試）。
--    本機驗收：scripts/writing-coach-local-acceptance.ts；正式站步驟與回滾：docs/ai-teaching/M1_PRODUCTION_CANARY_RUNBOOK.md
-- ⚠️ 會刪掉所有進階表達法教材與學生的表達筆記。先回滾 2_rpcs。
-- =====================================================

BEGIN;
-- 新表的外鍵會短暫鎖住 writing_submissions／writing_texts／auth.users：等不到鎖就放棄，不讓登入與交作文排隊
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

DROP TABLE IF EXISTS writing_expression_reviews;
DROP TABLE IF EXISTS writing_expression_recommendations;
DROP TABLE IF EXISTS writing_expression_bank_events;
DROP TABLE IF EXISTS writing_expression_bank_items;
DROP TABLE IF EXISTS writing_expression_learnables;
DROP TABLE IF EXISTS writing_expression_variants;
DROP TABLE IF EXISTS writing_expression_items;
DROP TABLE IF EXISTS writing_expression_sets;
DROP FUNCTION IF EXISTS writing_expression_sets_guard();
DROP FUNCTION IF EXISTS writing_expression_bank_events_append_only();

COMMIT;
