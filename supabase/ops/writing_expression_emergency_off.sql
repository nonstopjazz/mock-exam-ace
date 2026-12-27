-- =====================================================
-- 寫作教練：緊急關閉（不是 migration）
--
-- 效果：所有登入者（學生與老師）呼叫寫作教練的 18 支 RPC 都會立刻失敗（permission denied）。
--       資料一筆都不刪；網站其他功能（含既有 AI 作文批改）完全不受影響。
-- 什麼時候用：發現資料外洩、權限錯誤等需要「全部人立刻停」的情況。
--   只想停掉學生：用「功能開放」後台撤銷 writing_coach 授權即可（更輕）。
-- 恢復：writing_expression_emergency_on.sql
-- =====================================================
BEGIN;
SET LOCAL lock_timeout = '5s';
REVOKE EXECUTE ON FUNCTION public.writing_expression_admin_list(INTEGER) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.writing_expression_admin_get(UUID) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.writing_expression_admin_update_variant(UUID, JSONB) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.writing_expression_admin_add_variant(UUID, JSONB) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.writing_expression_admin_mark(TEXT, UUID, BOOLEAN, BOOLEAN) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.writing_expression_admin_clear_fact_check(UUID, TEXT) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.writing_expression_admin_recommend(TEXT, UUID, TEXT) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.writing_expression_admin_update_recommendation(UUID, JSONB) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.writing_expression_admin_unrecommend(UUID) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.writing_expression_admin_move_recommendation(UUID, INTEGER) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.writing_expression_admin_publish(UUID, TEXT) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.writing_expression_admin_unpublish(UUID) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.writing_expression_admin_followup(UUID) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.writing_expression_student_list() FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.writing_expression_student_get(UUID) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.writing_expression_student_save(TEXT, UUID, TEXT) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.writing_expression_student_update_note(UUID, TEXT) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.writing_expression_student_bank() FROM authenticated;
-- M2（create_writing_expression_3_generation.sql）：網頁上的產生功能與用量紀錄。
-- 有 IF 判斷：還沒套用 migration 3 的資料庫也能執行這份檔案。
DO $m2$
BEGIN
  IF to_regprocedure('public.writing_expression_gen_reserve(uuid,text,uuid)') IS NOT NULL THEN
    REVOKE EXECUTE ON FUNCTION public.writing_expression_gen_reserve(UUID, TEXT, UUID) FROM authenticated;
    REVOKE EXECUTE ON FUNCTION public.writing_expression_admin_essay_status(UUID) FROM authenticated;
    REVOKE EXECUTE ON FUNCTION public.writing_expression_admin_get_set(UUID) FROM authenticated;
    REVOKE EXECUTE ON FUNCTION public.writing_expression_admin_usage(INTEGER) FROM authenticated;
  END IF;
END;
$m2$;
COMMIT;
