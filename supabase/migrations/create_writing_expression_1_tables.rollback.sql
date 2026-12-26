-- =====================================================
-- 回滾 create_writing_expression_1_tables.sql
--
-- 🔴 先在 gsat-staging 執行並確認，再在 production 執行。
--    （gsat-staging 在 Supabase 免費組織，可能已自動暫停：執行前先 Restore。見 docs/STAGING.md）
-- ⚠️ 會刪掉所有進階表達法教材與學生的表達筆記。先回滾 2_rpcs。
-- =====================================================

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
