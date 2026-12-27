-- =====================================================
-- 寫作教練：解除緊急關閉（不是 migration）
-- 恢復 create_writing_expression_2_rpcs.sql 原本的授權：18 支 RPC 只給 authenticated。
-- 函式內的檢查（管理員／本人／writing_coach 授權）一直都在，不受這兩支腳本影響。
-- =====================================================
BEGIN;
SET LOCAL lock_timeout = '5s';
GRANT EXECUTE ON FUNCTION public.writing_expression_admin_list(INTEGER) TO authenticated;
GRANT EXECUTE ON FUNCTION public.writing_expression_admin_get(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.writing_expression_admin_update_variant(UUID, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.writing_expression_admin_add_variant(UUID, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.writing_expression_admin_mark(TEXT, UUID, BOOLEAN, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.writing_expression_admin_clear_fact_check(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.writing_expression_admin_recommend(TEXT, UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.writing_expression_admin_update_recommendation(UUID, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.writing_expression_admin_unrecommend(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.writing_expression_admin_move_recommendation(UUID, INTEGER) TO authenticated;
GRANT EXECUTE ON FUNCTION public.writing_expression_admin_publish(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.writing_expression_admin_unpublish(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.writing_expression_admin_followup(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.writing_expression_student_list() TO authenticated;
GRANT EXECUTE ON FUNCTION public.writing_expression_student_get(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.writing_expression_student_save(TEXT, UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.writing_expression_student_update_note(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.writing_expression_student_bank() TO authenticated;
-- M2（create_writing_expression_3_generation.sql）：網頁上的產生功能與用量紀錄。
-- 有 IF 判斷：還沒套用 migration 3 的資料庫也能執行這份檔案。
DO $m2$
BEGIN
  IF to_regprocedure('public.writing_expression_gen_reserve(uuid,text,uuid)') IS NOT NULL THEN
    GRANT EXECUTE ON FUNCTION public.writing_expression_gen_reserve(UUID, TEXT, UUID) TO authenticated;
    GRANT EXECUTE ON FUNCTION public.writing_expression_admin_essay_status(UUID) TO authenticated;
    GRANT EXECUTE ON FUNCTION public.writing_expression_admin_get_set(UUID) TO authenticated;
    GRANT EXECUTE ON FUNCTION public.writing_expression_admin_usage(INTEGER) TO authenticated;
  END IF;
END;
$m2$;
COMMIT;
