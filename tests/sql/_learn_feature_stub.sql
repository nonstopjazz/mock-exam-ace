-- =====================================================
-- 本機測試用：learn_feature_enabled() 的替身（只在本機 PostgreSQL 使用，絕不套用到任何 Supabase 專案）
--
-- 正式版在 create_learn_feature_access.sql，依賴班級相關的表。進階表達法的測試只需要
-- 「開／關」兩種狀態，所以用 GUC test.feature_on 切換。語意比照正式版：管理員永遠 true。
-- =====================================================
CREATE OR REPLACE FUNCTION public.learn_feature_enabled(p_feature TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF coalesce(public.is_admin(), false) IS TRUE THEN RETURN true; END IF;
  IF auth.uid() IS NULL THEN RETURN false; END IF;
  RETURN p_feature = 'writing_coach' AND current_setting('test.feature_on', true) = 'on';
END;
$$;
