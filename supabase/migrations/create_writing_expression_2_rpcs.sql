-- =====================================================
-- Writing Expression Upgrade（作文進階表達法）2／2：存取函式
--
-- 🔴 執行前必須取得網站擁有者批准。gsat-staging 已不再維護（2026-12-26 改為本機驗收＋正式站白名單測試）。
--    本機驗收：scripts/writing-coach-local-acceptance.ts；正式站步驟與回滾：docs/ai-teaching/M1_PRODUCTION_CANARY_RUNBOOK.md
--
-- 🛑 M0 原型、M1 修訂：【本機驗收已通過；正式執行須經擁有者批准】。先執行 create_writing_expression_1_tables.sql。
--
-- M1 新增
--   • 學生端函式一律先檢查 learn_feature_enabled('writing_coach')（功能旗標；預設沒有人開）
--   • 老師推薦：admin_recommend / admin_update_recommendation / admin_unrecommend / admin_move_recommendation
--   • 事實確認：admin_clear_fact_check（有擋發布旗標的改寫，確認前不能挑選、推薦、發布）
--   • 發布條件：至少挑一則改寫、推薦 3–10 項、挑選的改寫沒有待確認事實
--   • admin_list / student_list：列出教材
--   • record_review（service_role）：寫入選配 AI Reviewer 結果，只有老師看得到
--
-- 誰能做什麼
--   service_role  writing_expression_record_generation —— API 驗證通過後落地一次生成
--   管理員（老師） admin_get / admin_update_variant / admin_add_variant / admin_mark /
--                 admin_publish / admin_unpublish / admin_followup
--   學生          student_get（只看自己作文、已發布、老師挑選的內容）/
--                 student_save / student_update_note / student_bank / student_list
--
-- 🛑 守門一律 coalesce(is_admin(), false) IS NOT TRUE：is_admin() 對未登入者回 NULL。
-- 🛑 學生端函式【不收 student_id 參數】，一律用 auth.uid()。
-- 🛑 學生端永遠拿不到：ai_snapshot、quality_flags、flags、事實確認紀錄、notes_for_teacher_zh、
--    AI Reviewer 結果、未挑選或已刪除的內容、草稿。
-- =====================================================

BEGIN;
-- 新表的外鍵會短暫鎖住 writing_submissions／writing_texts／auth.users：等不到鎖就放棄，不讓登入與交作文排隊
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

DO $$
BEGIN
  IF to_regclass('public.writing_expression_recommendations') IS NULL THEN
    RAISE EXCEPTION '請先執行 create_writing_expression_1_tables.sql（M1 版）';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                  WHERE n.nspname = 'public' AND p.proname = 'learn_feature_enabled') THEN
    RAISE EXCEPTION '需要 learn_feature_enabled()，請先套用 create_learn_feature_access.sql';
  END IF;
END;
$$;


-- ─────────────────────────────────────────────────────
-- 落地一次生成（service_role）
-- ─────────────────────────────────────────────────────
/**
 * p_payload = {
 *   essay_id, text_id, created_by,
 *   provenance: { provider, model, prompt_version, schema_version, input_hash, generated_at, attempts },
 *   output: <ExpressionUpgradeOutput，已通過 TS 驗證>,
 *   flags: <QualityFlag[]>
 * }
 *
 * 重複生成防護：(essay_id, input_hash) 唯一。同一份輸入第二次落地時直接回傳既有那一筆，
 * deduped = true。學生身分從 writing_submissions 讀，不相信呼叫端。
 */
CREATE OR REPLACE FUNCTION writing_expression_record_generation(p_payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_essay   UUID := (p_payload->>'essay_id')::uuid;
  v_text    UUID := (p_payload->>'text_id')::uuid;
  v_prov    JSONB := p_payload->'provenance';
  v_out     JSONB := p_payload->'output';
  v_student UUID;
  v_set     UUID;
  v_item    UUID;
  v_it      JSONB;
  v_v       JSONB;
  v_l       JSONB;
  v_i       INTEGER := 0;
  v_j       INTEGER;
  v_flags   JSONB := coalesce(p_payload->'flags', '[]'::jsonb);
  v_vflags  JSONB;
  v_prefix  TEXT;
BEGIN
  SELECT s.student_id INTO v_student FROM public.writing_submissions s WHERE s.id = v_essay;
  IF v_student IS NULL THEN
    RAISE EXCEPTION '找不到這篇作文：%', v_essay USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.writing_texts t WHERE t.id = v_text AND t.essay_id = v_essay) THEN
    RAISE EXCEPTION 'text_id 不屬於這篇作文' USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(v_out->'items') <> 'array' OR jsonb_array_length(v_out->'items') NOT BETWEEN 3 AND 10 THEN
    RAISE EXCEPTION 'output.items 必須是 3–10 筆' USING ERRCODE = '22023';
  END IF;

  SELECT es.id INTO v_set FROM public.writing_expression_sets es
   WHERE es.essay_id = v_essay AND es.input_hash = v_prov->>'input_hash';
  IF v_set IS NOT NULL THEN
    RETURN jsonb_build_object('set_id', v_set, 'deduped', true);
  END IF;

  INSERT INTO public.writing_expression_sets
    (essay_id, student_id, text_id, provider, model, prompt_version, schema_version,
     input_hash, generated_at, attempts, ai_output, quality_flags, created_by)
  VALUES
    (v_essay, v_student, v_text, coalesce(v_prov->>'provider', 'deepseek'), v_prov->>'model',
     v_prov->>'prompt_version', v_prov->>'schema_version', v_prov->>'input_hash',
     (v_prov->>'generated_at')::timestamptz, (v_prov->>'attempts')::int,
     v_out, coalesce(p_payload->'flags', '[]'::jsonb), (p_payload->>'created_by')::uuid)
  ON CONFLICT (essay_id, input_hash) DO NOTHING
  RETURNING id INTO v_set;

  -- 並行的兩個請求同時落地：輸的那一個讀回贏的那一筆
  IF v_set IS NULL THEN
    SELECT es.id INTO v_set FROM public.writing_expression_sets es
     WHERE es.essay_id = v_essay AND es.input_hash = v_prov->>'input_hash';
    RETURN jsonb_build_object('set_id', v_set, 'deduped', true);
  END IF;

  FOR v_it IN SELECT * FROM jsonb_array_elements(v_out->'items') LOOP
    INSERT INTO public.writing_expression_items (set_id, item_ref, position, source_quote, why_selected_zh)
    VALUES (v_set, v_it->>'item_ref', v_i, v_it->>'source_quote', v_it->>'why_selected_zh')
    RETURNING id INTO v_item;
    v_j := 0;
    FOR v_v IN SELECT * FROM jsonb_array_elements(v_it->'variants') LOOP
      -- 這一則的旗標：path 是 items[i].variants[j] 或其子路徑
      v_prefix := format('items[%s].variants[%s]', v_i, v_j);
      SELECT coalesce(jsonb_agg(f), '[]'::jsonb) INTO v_vflags
        FROM jsonb_array_elements(v_flags) f
       WHERE f->>'path' = v_prefix OR left(f->>'path', length(v_prefix) + 1) = v_prefix || '.';
      INSERT INTO public.writing_expression_variants
        (item_id, variant_ref, position, origin, ai_snapshot, rewrite_en, translation_zh, teaching_point_zh,
         upgrade_type, level, usage_context_zh, preserves_meaning, extends_idea, meaning_change_note_zh,
         flags, fact_check_required)
      VALUES
        (v_item, v_v->>'variant_ref', v_j, 'AI', v_v, v_v->>'rewrite_en', v_v->>'translation_zh',
         v_v->>'teaching_point_zh', v_v->>'upgrade_type', v_v->>'level', v_v->>'usage_context_zh',
         (v_v->>'preserves_meaning')::boolean, (v_v->>'extends_idea')::boolean, v_v->>'meaning_change_note_zh',
         v_vflags, EXISTS (SELECT 1 FROM jsonb_array_elements(v_vflags) f WHERE (f->>'blocks_publish')::boolean));
      v_j := v_j + 1;
    END LOOP;
    v_i := v_i + 1;
  END LOOP;

  v_i := 0;
  FOR v_l IN SELECT * FROM jsonb_array_elements(coalesce(v_out->'learnables', '[]'::jsonb)) LOOP
    INSERT INTO public.writing_expression_learnables
      (set_id, learnable_ref, position, kind, text_en, meaning_zh, reusable_pattern, pattern_explanation_zh,
       usage_constraints, transfer_examples, source_variant_refs)
    VALUES
      (v_set, v_l->>'learnable_ref', v_i, v_l->>'kind', v_l->>'text_en', v_l->>'meaning_zh',
       v_l->>'reusable_pattern', v_l->>'pattern_explanation_zh',
       ARRAY(SELECT jsonb_array_elements_text(v_l->'usage_constraints')), v_l->'transfer_examples',
       ARRAY(SELECT jsonb_array_elements_text(v_l->'source_variant_refs')));
    v_i := v_i + 1;
  END LOOP;

  RETURN jsonb_build_object('set_id', v_set, 'deduped', false);
END;
$$;

REVOKE ALL ON FUNCTION writing_expression_record_generation(JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION writing_expression_record_generation(JSONB) TO service_role;


-- ─────────────────────────────────────────────────────
-- 內部：把一份教材組成 JSON（p_for_student 時過濾掉老師專用與未挑選的內容）
-- ─────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION writing_expression_set_json(p_set_id UUID, p_for_student BOOLEAN)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'set_id', es.id,
    'essay_id', es.essay_id,
    -- M1：畫面需要的作文資訊。內容取自這份教材生成時用的那一版 writing_texts
    'essay', (SELECT jsonb_build_object('title', s.title, 'topic', s.essay_topic, 'submitted_at', s.submitted_at,
                                        'content', t.content)
                FROM public.writing_submissions s
                LEFT JOIN public.writing_texts t ON t.id = es.text_id
               WHERE s.id = es.essay_id),
    'status', es.status,
    'published_at', es.published_at,
    'teacher_note', es.teacher_note,
    'provenance', CASE WHEN p_for_student THEN NULL ELSE jsonb_build_object(
        'student_id', es.student_id, 'text_id', es.text_id, 'provider', es.provider, 'model', es.model,
        'prompt_version', es.prompt_version, 'schema_version', es.schema_version,
        'input_hash', es.input_hash, 'generated_at', es.generated_at, 'attempts', es.attempts) END,
    'quality_flags', CASE WHEN p_for_student THEN NULL ELSE es.quality_flags END,
    'notes_for_teacher_zh', CASE WHEN p_for_student THEN NULL ELSE es.ai_output->>'notes_for_teacher_zh' END,
    'items', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', it.id, 'item_ref', it.item_ref, 'source_quote', it.source_quote,
        'why_selected_zh', it.why_selected_zh, 'is_deleted', it.is_deleted,
        'variants', coalesce((
          SELECT jsonb_agg(jsonb_build_object(
            'id', v.id, 'variant_ref', v.variant_ref, 'origin', v.origin,
            'ai_snapshot', CASE WHEN p_for_student THEN NULL ELSE v.ai_snapshot END,
            'rewrite_en', v.rewrite_en, 'translation_zh', v.translation_zh,
            'teaching_point_zh', v.teaching_point_zh, 'upgrade_type', v.upgrade_type,
            'level', v.level, 'usage_context_zh', v.usage_context_zh,
            'preserves_meaning', v.preserves_meaning, 'extends_idea', v.extends_idea,
            'meaning_change_note_zh', v.meaning_change_note_zh,
            'is_selected', v.is_selected, 'is_deleted', v.is_deleted,
            'edited_at', v.edited_at,
            'flags', CASE WHEN p_for_student THEN NULL ELSE v.flags END,
            'fact_check_required', CASE WHEN p_for_student THEN NULL ELSE v.fact_check_required END,
            'fact_check_cleared_at', CASE WHEN p_for_student THEN NULL ELSE v.fact_check_cleared_at END,
            'fact_check_note', CASE WHEN p_for_student THEN NULL ELSE v.fact_check_note END,
            'recommendation_priority', (SELECT r.priority FROM public.writing_expression_recommendations r
                                         WHERE r.variant_id = v.id)) ORDER BY v.position)
          FROM public.writing_expression_variants v
          WHERE v.item_id = it.id
            AND (NOT p_for_student OR (v.is_selected AND NOT v.is_deleted))), '[]'::jsonb)
      ) ORDER BY it.position)
      FROM public.writing_expression_items it
      WHERE it.set_id = es.id
        AND (NOT p_for_student OR (NOT it.is_deleted AND EXISTS (
          SELECT 1 FROM public.writing_expression_variants v2
           WHERE v2.item_id = it.id AND v2.is_selected AND NOT v2.is_deleted)))), '[]'::jsonb),
    'learnables', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', l.id, 'learnable_ref', l.learnable_ref, 'kind', l.kind, 'text_en', l.text_en,
        'meaning_zh', l.meaning_zh, 'reusable_pattern', l.reusable_pattern,
        'pattern_explanation_zh', l.pattern_explanation_zh, 'usage_constraints', to_jsonb(l.usage_constraints),
        'transfer_examples', l.transfer_examples,
        'source_variant_refs', to_jsonb(l.source_variant_refs),
        'is_selected', l.is_selected, 'is_deleted', l.is_deleted,
        'recommendation_priority', (SELECT r.priority FROM public.writing_expression_recommendations r
                                     WHERE r.learnable_id = l.id)) ORDER BY l.position)
      FROM public.writing_expression_learnables l
      WHERE l.set_id = es.id AND (NOT p_for_student OR (l.is_selected AND NOT l.is_deleted))), '[]'::jsonb),
    -- M1：老師推薦（學生端也看得到——這正是要給學生的；推薦對象一定是已挑選的內容）
    'recommendations', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', r.id, 'target_type', r.target_type,
        'target_id', coalesce(r.variant_id, r.learnable_id),
        'priority', r.priority, 'position', r.position,
        'explanation_zh', r.explanation_zh, 'examples', r.examples,
        'edited', CASE WHEN p_for_student THEN NULL ELSE r.edited END)
        ORDER BY (r.priority = 'MUST_LEARN') DESC, r.position)
      FROM public.writing_expression_recommendations r
      LEFT JOIN public.writing_expression_variants v ON v.id = r.variant_id
      LEFT JOIN public.writing_expression_items it ON it.id = v.item_id
      LEFT JOIN public.writing_expression_learnables l ON l.id = r.learnable_id
      WHERE r.set_id = es.id
        AND (NOT p_for_student
             OR (r.target_type = 'VARIANT' AND v.is_selected AND NOT v.is_deleted AND NOT it.is_deleted)
             OR (r.target_type = 'LEARNABLE' AND l.is_selected AND NOT l.is_deleted))), '[]'::jsonb),
    -- M1：選配 AI Reviewer 最新一次結果（只有老師看得到）
    'review', CASE WHEN p_for_student THEN NULL ELSE (
      SELECT jsonb_build_object('output', rv.review, 'model', rv.model, 'prompt_version', rv.prompt_version,
                                'reviewed_at', rv.created_at)
        FROM public.writing_expression_reviews rv WHERE rv.set_id = es.id
       ORDER BY rv.created_at DESC LIMIT 1) END
  )
  FROM public.writing_expression_sets es
  WHERE es.id = p_set_id;
$$;

-- 內部函式：任何外部角色都不能直接呼叫
REVOKE ALL ON FUNCTION writing_expression_set_json(UUID, BOOLEAN) FROM PUBLIC, anon, authenticated, service_role;


-- ─────────────────────────────────────────────────────
-- 老師端
-- ─────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION writing_expression_admin_get(p_essay_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_set UUID;
BEGIN
  IF coalesce(public.is_admin(), false) IS NOT TRUE THEN
    RAISE EXCEPTION 'writing_expression_admin_get：僅限管理員' USING ERRCODE = '42501';
  END IF;
  -- 優先已發布，其次最新的草稿
  SELECT es.id INTO v_set FROM public.writing_expression_sets es
   WHERE es.essay_id = p_essay_id AND es.status <> 'ARCHIVED'
   ORDER BY (es.status = 'PUBLISHED') DESC, es.created_at DESC
   LIMIT 1;
  IF v_set IS NULL THEN RETURN NULL; END IF;
  RETURN public.writing_expression_set_json(v_set, false);
END;
$$;

/** 草稿狀態才能改。已發布的要先 unpublish，避免學生正在看的內容被悄悄改掉。 */
CREATE OR REPLACE FUNCTION writing_expression_assert_draft(p_set_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.writing_expression_sets es WHERE es.id = p_set_id AND es.status = 'DRAFT') THEN
    RAISE EXCEPTION '只有草稿可以編輯；已發布的教材請先取消發布' USING ERRCODE = '55000';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION writing_expression_assert_draft(UUID) FROM PUBLIC, anon, authenticated, service_role;

/** 編輯一則改寫。p_fields 只接受白名單欄位；ai_snapshot 永遠保留 AI 原樣。 */
CREATE OR REPLACE FUNCTION writing_expression_admin_update_variant(p_variant_id UUID, p_fields JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_set UUID;
  v_bad TEXT;
  v_row public.writing_expression_variants%ROWTYPE;
BEGIN
  IF coalesce(public.is_admin(), false) IS NOT TRUE THEN
    RAISE EXCEPTION 'writing_expression_admin_update_variant：僅限管理員' USING ERRCODE = '42501';
  END IF;
  SELECT it.set_id INTO v_set FROM public.writing_expression_variants v
    JOIN public.writing_expression_items it ON it.id = v.item_id WHERE v.id = p_variant_id;
  IF v_set IS NULL THEN RAISE EXCEPTION '找不到這則改寫' USING ERRCODE = '22023'; END IF;
  PERFORM public.writing_expression_assert_draft(v_set);

  SELECT k INTO v_bad FROM jsonb_object_keys(p_fields) k
   WHERE k NOT IN ('rewrite_en','translation_zh','teaching_point_zh','upgrade_type','level',
                   'usage_context_zh','preserves_meaning','extends_idea','meaning_change_note_zh') LIMIT 1;
  IF v_bad IS NOT NULL THEN RAISE EXCEPTION '不可編輯的欄位：%', v_bad USING ERRCODE = '22023'; END IF;

  UPDATE public.writing_expression_variants v SET
    rewrite_en        = coalesce(p_fields->>'rewrite_en', v.rewrite_en),
    translation_zh    = coalesce(p_fields->>'translation_zh', v.translation_zh),
    teaching_point_zh = coalesce(p_fields->>'teaching_point_zh', v.teaching_point_zh),
    upgrade_type      = coalesce(p_fields->>'upgrade_type', v.upgrade_type),
    level             = coalesce(p_fields->>'level', v.level),
    usage_context_zh  = coalesce(p_fields->>'usage_context_zh', v.usage_context_zh),
    preserves_meaning = coalesce((p_fields->>'preserves_meaning')::boolean, v.preserves_meaning),
    extends_idea      = coalesce((p_fields->>'extends_idea')::boolean, v.extends_idea),
    meaning_change_note_zh = CASE WHEN p_fields ? 'meaning_change_note_zh'
                                  THEN p_fields->>'meaning_change_note_zh' ELSE v.meaning_change_note_zh END,
    edited_by = auth.uid(),
    edited_at = now()
  WHERE v.id = p_variant_id
  RETURNING * INTO v_row;

  RETURN jsonb_build_object('id', v_row.id, 'edited_at', v_row.edited_at);
END;
$$;

/** 老師自己新增一則改寫（origin = TEACHER），預設就是挑選的。 */
CREATE OR REPLACE FUNCTION writing_expression_admin_add_variant(p_item_id UUID, p_fields JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_set UUID;
  v_ref TEXT;
  v_pos INTEGER;
  v_id  UUID;
BEGIN
  IF coalesce(public.is_admin(), false) IS NOT TRUE THEN
    RAISE EXCEPTION 'writing_expression_admin_add_variant：僅限管理員' USING ERRCODE = '42501';
  END IF;
  SELECT it.set_id, it.item_ref || '-T' || (count(v.id) FILTER (WHERE v.origin = 'TEACHER') + 1),
         coalesce(max(v.position) + 1, 0)
    INTO v_set, v_ref, v_pos
    FROM public.writing_expression_items it
    LEFT JOIN public.writing_expression_variants v ON v.item_id = it.id
   WHERE it.id = p_item_id
   GROUP BY it.set_id, it.item_ref;
  IF v_set IS NULL THEN RAISE EXCEPTION '找不到這一處原句' USING ERRCODE = '22023'; END IF;
  PERFORM public.writing_expression_assert_draft(v_set);

  INSERT INTO public.writing_expression_variants
    (item_id, variant_ref, position, origin, ai_snapshot, rewrite_en, translation_zh, teaching_point_zh,
     upgrade_type, level, usage_context_zh, preserves_meaning, extends_idea, meaning_change_note_zh,
     is_selected, edited_by, edited_at)
  VALUES
    (p_item_id, v_ref, v_pos, 'TEACHER', NULL, p_fields->>'rewrite_en', coalesce(p_fields->>'translation_zh', ''),
     coalesce(p_fields->>'teaching_point_zh', ''), coalesce(p_fields->>'upgrade_type', 'STRUCTURAL'),
     coalesce(p_fields->>'level', 'B1'), coalesce(p_fields->>'usage_context_zh', ''),
     coalesce((p_fields->>'preserves_meaning')::boolean, true), coalesce((p_fields->>'extends_idea')::boolean, false),
     p_fields->>'meaning_change_note_zh', true, auth.uid(), now())
  RETURNING id INTO v_id;
  RETURN jsonb_build_object('id', v_id, 'variant_ref', v_ref);
END;
$$;

/**
 * 挑選／取消挑選／刪除（軟刪除）。p_kind：VARIANT / LEARNABLE / ITEM。
 * 刪除的同時一定取消挑選。
 */
CREATE OR REPLACE FUNCTION writing_expression_admin_mark(p_kind TEXT, p_id UUID, p_selected BOOLEAN, p_deleted BOOLEAN)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_set UUID;
  v_del BOOLEAN := coalesce(p_deleted, false);
  v_sel BOOLEAN := coalesce(p_selected, false) AND NOT coalesce(p_deleted, false);
BEGIN
  IF coalesce(public.is_admin(), false) IS NOT TRUE THEN
    RAISE EXCEPTION 'writing_expression_admin_mark：僅限管理員' USING ERRCODE = '42501';
  END IF;
  IF p_kind = 'VARIANT' THEN
    SELECT it.set_id INTO v_set FROM public.writing_expression_variants v
      JOIN public.writing_expression_items it ON it.id = v.item_id WHERE v.id = p_id;
  ELSIF p_kind = 'LEARNABLE' THEN
    SELECT l.set_id INTO v_set FROM public.writing_expression_learnables l WHERE l.id = p_id;
  ELSIF p_kind = 'ITEM' THEN
    SELECT it.set_id INTO v_set FROM public.writing_expression_items it WHERE it.id = p_id;
  ELSE
    RAISE EXCEPTION 'p_kind 必須是 VARIANT / LEARNABLE / ITEM' USING ERRCODE = '22023';
  END IF;
  IF v_set IS NULL THEN RAISE EXCEPTION '找不到目標' USING ERRCODE = '22023'; END IF;
  PERFORM public.writing_expression_assert_draft(v_set);

  IF p_kind = 'VARIANT' THEN
    IF v_sel AND EXISTS (SELECT 1 FROM public.writing_expression_variants v WHERE v.id = p_id
                          AND v.fact_check_required AND v.fact_check_cleared_at IS NULL) THEN
      RAISE EXCEPTION '這一則有原文沒有的人名、地名或機構，請先確認或修改後再挑選' USING ERRCODE = '22023';
    END IF;
    UPDATE public.writing_expression_variants SET is_selected = v_sel, is_deleted = v_del,
           edited_by = auth.uid(), edited_at = now() WHERE id = p_id;
    IF NOT v_sel THEN
      DELETE FROM public.writing_expression_recommendations WHERE variant_id = p_id;
    END IF;
  ELSIF p_kind = 'LEARNABLE' THEN
    UPDATE public.writing_expression_learnables SET is_selected = v_sel, is_deleted = v_del WHERE id = p_id;
    IF NOT v_sel THEN
      DELETE FROM public.writing_expression_recommendations WHERE learnable_id = p_id;
    END IF;
  ELSE
    UPDATE public.writing_expression_items SET is_deleted = v_del WHERE id = p_id;
    IF v_del THEN
      UPDATE public.writing_expression_variants SET is_selected = false WHERE item_id = p_id;
      DELETE FROM public.writing_expression_recommendations r
       USING public.writing_expression_variants v WHERE r.variant_id = v.id AND v.item_id = p_id;
    END IF;
  END IF;
  RETURN jsonb_build_object('id', p_id, 'is_selected', v_sel, 'is_deleted', v_del);
END;
$$;

/** 發布：至少要挑一則改寫。同一篇作文先前已發布的那一份會被封存。 */
CREATE OR REPLACE FUNCTION writing_expression_admin_publish(p_set_id UUID, p_teacher_note TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_essay UUID;
  v_n INTEGER;
  v_rec INTEGER;
BEGIN
  IF coalesce(public.is_admin(), false) IS NOT TRUE THEN
    RAISE EXCEPTION 'writing_expression_admin_publish：僅限管理員' USING ERRCODE = '42501';
  END IF;
  SELECT es.essay_id INTO v_essay FROM public.writing_expression_sets es WHERE es.id = p_set_id AND es.status = 'DRAFT';
  IF v_essay IS NULL THEN RAISE EXCEPTION '只有草稿可以發布' USING ERRCODE = '55000'; END IF;

  SELECT count(*) INTO v_n FROM public.writing_expression_variants v
    JOIN public.writing_expression_items it ON it.id = v.item_id
   WHERE it.set_id = p_set_id AND v.is_selected AND NOT v.is_deleted AND NOT it.is_deleted;
  IF v_n = 0 THEN RAISE EXCEPTION '至少要挑選一則改寫才能發布' USING ERRCODE = '22023'; END IF;

  SELECT count(*) INTO v_rec FROM public.writing_expression_recommendations r WHERE r.set_id = p_set_id;
  IF v_rec NOT BETWEEN 3 AND 10 THEN
    RAISE EXCEPTION '推薦 3–10 項才能發布（目前 % 項）', v_rec USING ERRCODE = '22023';
  END IF;
  -- CHECK 已經保證「挑選的 → 已確認」，這裡再擋一次，訊息比較清楚
  IF EXISTS (SELECT 1 FROM public.writing_expression_variants v
               JOIN public.writing_expression_items it ON it.id = v.item_id
              WHERE it.set_id = p_set_id AND v.is_selected AND v.fact_check_required AND v.fact_check_cleared_at IS NULL) THEN
    RAISE EXCEPTION '還有需要老師確認事實的內容' USING ERRCODE = '22023';
  END IF;

  UPDATE public.writing_expression_sets SET status = 'ARCHIVED'
   WHERE essay_id = v_essay AND status = 'PUBLISHED';
  UPDATE public.writing_expression_sets
     SET status = 'PUBLISHED', published_at = now(), published_by = auth.uid(),
         teacher_note = nullif(btrim(coalesce(p_teacher_note, '')), '')
   WHERE id = p_set_id;
  RETURN jsonb_build_object('set_id', p_set_id, 'selected_variants', v_n, 'recommendations', v_rec);
END;
$$;

CREATE OR REPLACE FUNCTION writing_expression_admin_unpublish(p_set_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF coalesce(public.is_admin(), false) IS NOT TRUE THEN
    RAISE EXCEPTION 'writing_expression_admin_unpublish：僅限管理員' USING ERRCODE = '42501';
  END IF;
  UPDATE public.writing_expression_sets SET status = 'DRAFT', published_at = NULL, published_by = NULL
   WHERE id = p_set_id AND status = 'PUBLISHED';
  IF NOT FOUND THEN RAISE EXCEPTION '這份教材目前不是已發布狀態' USING ERRCODE = '55000'; END IF;
  -- 學生已收藏的內容不受影響：bank_items 存的是收藏當下的快照
  RETURN jsonb_build_object('set_id', p_set_id, 'status', 'DRAFT');
END;
$$;

/** 學生後續學習：每一則挑選的內容，學生收藏了沒、目前狀態 */
CREATE OR REPLACE FUNCTION writing_expression_admin_followup(p_set_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF coalesce(public.is_admin(), false) IS NOT TRUE THEN
    RAISE EXCEPTION 'writing_expression_admin_followup：僅限管理員' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object(
    'set_id', p_set_id,
    'selected_variants', (SELECT count(*) FROM public.writing_expression_variants v
                            JOIN public.writing_expression_items it ON it.id = v.item_id
                           WHERE it.set_id = p_set_id AND v.is_selected AND NOT v.is_deleted),
    'selected_learnables', (SELECT count(*) FROM public.writing_expression_learnables l
                             WHERE l.set_id = p_set_id AND l.is_selected AND NOT l.is_deleted),
    'recommended', (SELECT count(*) FROM public.writing_expression_recommendations r WHERE r.set_id = p_set_id),
    'recommended_saved', (SELECT count(*) FROM public.writing_expression_bank_items b
                            JOIN public.writing_expression_recommendations r
                              ON r.variant_id = b.variant_id OR r.learnable_id = b.learnable_id
                           WHERE b.set_id = p_set_id),
    'saved', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'target_type', b.target_type, 'variant_id', b.variant_id, 'learnable_id', b.learnable_id,
        'status', b.status, 'saved_at', b.saved_at,
        'practice_count', (SELECT count(*) FROM public.writing_expression_bank_events e
                            WHERE e.bank_item_id = b.id AND e.event_type = 'PRACTICED'))
        ORDER BY b.saved_at)
      FROM public.writing_expression_bank_items b WHERE b.set_id = p_set_id), '[]'::jsonb)
  );
END;
$$;

/** M1：列出最近的教材（老師首頁用）。學生顯示名稱只給管理員 */
CREATE OR REPLACE FUNCTION writing_expression_admin_list(p_limit INTEGER DEFAULT 50)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF coalesce(public.is_admin(), false) IS NOT TRUE THEN
    RAISE EXCEPTION 'writing_expression_admin_list：僅限管理員' USING ERRCODE = '42501';
  END IF;
  RETURN coalesce((
    SELECT jsonb_agg(x ORDER BY x->>'created_at' DESC) FROM (
      SELECT jsonb_build_object(
        'set_id', es.id, 'essay_id', es.essay_id, 'essay_title', s.title, 'student_id', es.student_id,
        'status', es.status, 'created_at', es.created_at, 'published_at', es.published_at,
        'prompt_version', es.prompt_version,
        'recommendations', (SELECT count(*) FROM public.writing_expression_recommendations r WHERE r.set_id = es.id),
        'pending_fact_checks', (SELECT count(*) FROM public.writing_expression_variants v
                                  JOIN public.writing_expression_items it ON it.id = v.item_id
                                 WHERE it.set_id = es.id AND NOT v.is_deleted
                                   AND v.fact_check_required AND v.fact_check_cleared_at IS NULL)) AS x
        FROM public.writing_expression_sets es
        JOIN public.writing_submissions s ON s.id = es.essay_id
       WHERE es.status <> 'ARCHIVED'
       ORDER BY es.created_at DESC
       LIMIT least(greatest(coalesce(p_limit, 50), 1), 200)) q), '[]'::jsonb);
END;
$$;

/** M1：老師確認擋發布的旗標（必須寫理由）。只是解除「不能挑選」，不會自動挑選 */
CREATE OR REPLACE FUNCTION writing_expression_admin_clear_fact_check(p_variant_id UUID, p_note TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_set UUID;
BEGIN
  IF coalesce(public.is_admin(), false) IS NOT TRUE THEN
    RAISE EXCEPTION 'writing_expression_admin_clear_fact_check：僅限管理員' USING ERRCODE = '42501';
  END IF;
  IF length(btrim(coalesce(p_note, ''))) = 0 THEN
    RAISE EXCEPTION '請寫下確認的理由' USING ERRCODE = '22023';
  END IF;
  SELECT it.set_id INTO v_set FROM public.writing_expression_variants v
    JOIN public.writing_expression_items it ON it.id = v.item_id WHERE v.id = p_variant_id;
  IF v_set IS NULL THEN RAISE EXCEPTION '找不到這則改寫' USING ERRCODE = '22023'; END IF;
  PERFORM public.writing_expression_assert_draft(v_set);
  UPDATE public.writing_expression_variants
     SET fact_check_cleared_by = auth.uid(), fact_check_cleared_at = now(), fact_check_note = btrim(p_note)
   WHERE id = p_variant_id;
  RETURN jsonb_build_object('id', p_variant_id, 'cleared', true);
END;
$$;

/**
 * M1：推薦一項（同時挑選）。已經推薦過就只改優先順序。
 * 預設說明：改寫帶 teaching_point_zh；學習單位帶 pattern_explanation_zh 與 transfer_examples。
 */
CREATE OR REPLACE FUNCTION writing_expression_admin_recommend(p_target_type TEXT, p_target_id UUID, p_priority TEXT DEFAULT 'RECOMMENDED')
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_set UUID;
  v_expl TEXT;
  v_examples JSONB := '[]'::jsonb;
  v_id UUID;
  v_pos INTEGER;
  v_priority TEXT := coalesce(p_priority, 'RECOMMENDED');
BEGIN
  IF coalesce(public.is_admin(), false) IS NOT TRUE THEN
    RAISE EXCEPTION 'writing_expression_admin_recommend：僅限管理員' USING ERRCODE = '42501';
  END IF;
  IF v_priority NOT IN ('MUST_LEARN', 'RECOMMENDED') THEN
    RAISE EXCEPTION 'p_priority 必須是 MUST_LEARN 或 RECOMMENDED' USING ERRCODE = '22023';
  END IF;

  IF p_target_type = 'VARIANT' THEN
    SELECT it.set_id, v.teaching_point_zh INTO v_set, v_expl
      FROM public.writing_expression_variants v
      JOIN public.writing_expression_items it ON it.id = v.item_id
     WHERE v.id = p_target_id AND NOT v.is_deleted AND NOT it.is_deleted;
    SELECT r.id INTO v_id FROM public.writing_expression_recommendations r WHERE r.variant_id = p_target_id;
  ELSIF p_target_type = 'LEARNABLE' THEN
    SELECT l.set_id, l.pattern_explanation_zh,
           coalesce((SELECT jsonb_agg(jsonb_build_object('example_en', e->>'example_en', 'translation_zh', e->>'translation_zh'))
                       FROM jsonb_array_elements(l.transfer_examples) e), '[]'::jsonb)
      INTO v_set, v_expl, v_examples
      FROM public.writing_expression_learnables l
     WHERE l.id = p_target_id AND NOT l.is_deleted;
    SELECT r.id INTO v_id FROM public.writing_expression_recommendations r WHERE r.learnable_id = p_target_id;
  ELSE
    RAISE EXCEPTION 'p_target_type 必須是 VARIANT 或 LEARNABLE' USING ERRCODE = '22023';
  END IF;
  IF v_set IS NULL THEN RAISE EXCEPTION '找不到可以推薦的內容' USING ERRCODE = '22023'; END IF;
  PERFORM public.writing_expression_assert_draft(v_set);

  IF v_id IS NOT NULL THEN
    UPDATE public.writing_expression_recommendations SET priority = v_priority, updated_at = now() WHERE id = v_id;
    RETURN jsonb_build_object('id', v_id, 'created', false);
  END IF;

  -- 同一份教材同時推薦兩項時不會一起超過上限
  PERFORM 1 FROM public.writing_expression_sets es WHERE es.id = v_set FOR UPDATE;
  IF (SELECT count(*) FROM public.writing_expression_recommendations r WHERE r.set_id = v_set) >= 10 THEN
    RAISE EXCEPTION '最多推薦 10 項' USING ERRCODE = '22023';
  END IF;

  -- 推薦一定要挑選（admin_mark 會擋下待確認事實的改寫）
  PERFORM public.writing_expression_admin_mark(p_target_type, p_target_id, true, false);

  SELECT coalesce(max(r.position) + 1, 0) INTO v_pos FROM public.writing_expression_recommendations r WHERE r.set_id = v_set;
  INSERT INTO public.writing_expression_recommendations
    (set_id, target_type, variant_id, learnable_id, priority, position, explanation_zh, examples, created_by)
  VALUES
    (v_set, p_target_type,
     CASE WHEN p_target_type = 'VARIANT' THEN p_target_id END,
     CASE WHEN p_target_type = 'LEARNABLE' THEN p_target_id END,
     v_priority, v_pos, coalesce(nullif(btrim(v_expl), ''), '老師推薦'), v_examples, auth.uid())
  RETURNING id INTO v_id;
  RETURN jsonb_build_object('id', v_id, 'created', true);
END;
$$;

/** M1：老師改推薦的優先順序、說明、例句。只改這一層，AI 原始輸出不變 */
CREATE OR REPLACE FUNCTION writing_expression_admin_update_recommendation(p_rec_id UUID, p_fields JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_set UUID;
  v_bad TEXT;
  v_ex JSONB;
BEGIN
  IF coalesce(public.is_admin(), false) IS NOT TRUE THEN
    RAISE EXCEPTION 'writing_expression_admin_update_recommendation：僅限管理員' USING ERRCODE = '42501';
  END IF;
  SELECT r.set_id INTO v_set FROM public.writing_expression_recommendations r WHERE r.id = p_rec_id;
  IF v_set IS NULL THEN RAISE EXCEPTION '找不到這個推薦項目' USING ERRCODE = '22023'; END IF;
  PERFORM public.writing_expression_assert_draft(v_set);

  SELECT k INTO v_bad FROM jsonb_object_keys(p_fields) k WHERE k NOT IN ('priority', 'explanation_zh', 'examples') LIMIT 1;
  IF v_bad IS NOT NULL THEN RAISE EXCEPTION '不可編輯的欄位：%', v_bad USING ERRCODE = '22023'; END IF;

  IF p_fields ? 'explanation_zh' AND (p_fields->>'explanation_zh') !~ '[\u3400-\u9fff]' THEN
    RAISE EXCEPTION '說明請用繁體中文' USING ERRCODE = '22023';
  END IF;
  IF p_fields ? 'examples' THEN
    v_ex := p_fields->'examples';
    IF jsonb_typeof(v_ex) <> 'array' OR jsonb_array_length(v_ex) > 3 THEN
      RAISE EXCEPTION '例句最多 3 句' USING ERRCODE = '22023';
    END IF;
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_ex) e
                WHERE jsonb_typeof(e) <> 'object'
                   OR length(btrim(coalesce(e->>'example_en', ''))) = 0
                   OR length(btrim(coalesce(e->>'translation_zh', ''))) = 0
                   OR EXISTS (SELECT 1 FROM jsonb_object_keys(e) k WHERE k NOT IN ('example_en', 'translation_zh'))) THEN
      RAISE EXCEPTION '每句例句都要有英文與中文翻譯' USING ERRCODE = '22023';
    END IF;
  END IF;

  UPDATE public.writing_expression_recommendations r SET
    priority = coalesce(p_fields->>'priority', r.priority),
    explanation_zh = coalesce(btrim(p_fields->>'explanation_zh'), r.explanation_zh),
    examples = coalesce(v_ex, r.examples),
    edited = r.edited OR p_fields ? 'explanation_zh' OR p_fields ? 'examples',
    updated_at = now()
  WHERE r.id = p_rec_id;
  RETURN jsonb_build_object('id', p_rec_id);
END;
$$;

CREATE OR REPLACE FUNCTION writing_expression_admin_unrecommend(p_rec_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_set UUID;
BEGIN
  IF coalesce(public.is_admin(), false) IS NOT TRUE THEN
    RAISE EXCEPTION 'writing_expression_admin_unrecommend：僅限管理員' USING ERRCODE = '42501';
  END IF;
  SELECT r.set_id INTO v_set FROM public.writing_expression_recommendations r WHERE r.id = p_rec_id;
  IF v_set IS NULL THEN RAISE EXCEPTION '找不到這個推薦項目' USING ERRCODE = '22023'; END IF;
  PERFORM public.writing_expression_assert_draft(v_set);
  DELETE FROM public.writing_expression_recommendations WHERE id = p_rec_id;
  RETURN jsonb_build_object('id', p_rec_id, 'deleted', true);
END;
$$;

/** M1：和前一項／後一項交換順序（p_dir = -1 / 1） */
CREATE OR REPLACE FUNCTION writing_expression_admin_move_recommendation(p_rec_id UUID, p_dir INTEGER)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_set UUID;
  v_pos INTEGER;
  v_other UUID;
  v_other_pos INTEGER;
BEGIN
  IF coalesce(public.is_admin(), false) IS NOT TRUE THEN
    RAISE EXCEPTION 'writing_expression_admin_move_recommendation：僅限管理員' USING ERRCODE = '42501';
  END IF;
  IF p_dir NOT IN (-1, 1) THEN RAISE EXCEPTION 'p_dir 必須是 -1 或 1' USING ERRCODE = '22023'; END IF;
  SELECT r.set_id, r.position INTO v_set, v_pos FROM public.writing_expression_recommendations r WHERE r.id = p_rec_id;
  IF v_set IS NULL THEN RAISE EXCEPTION '找不到這個推薦項目' USING ERRCODE = '22023'; END IF;
  PERFORM public.writing_expression_assert_draft(v_set);
  SELECT r.id, r.position INTO v_other, v_other_pos FROM public.writing_expression_recommendations r
   WHERE r.set_id = v_set AND CASE WHEN p_dir < 0 THEN r.position < v_pos ELSE r.position > v_pos END
   ORDER BY CASE WHEN p_dir < 0 THEN -r.position ELSE r.position END LIMIT 1;
  IF v_other IS NULL THEN RETURN jsonb_build_object('id', p_rec_id, 'moved', false); END IF;
  UPDATE public.writing_expression_recommendations SET position = v_other_pos, updated_at = now() WHERE id = p_rec_id;
  UPDATE public.writing_expression_recommendations SET position = v_pos, updated_at = now() WHERE id = v_other;
  RETURN jsonb_build_object('id', p_rec_id, 'moved', true);
END;
$$;

/** M1：寫入選配 AI Reviewer 結果（service_role；由老師觸發的腳本或 API 呼叫）。不自動對每篇作文執行 */
CREATE OR REPLACE FUNCTION writing_expression_record_review(p_set_id UUID, p_payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_id UUID;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.writing_expression_sets es WHERE es.id = p_set_id) THEN
    RAISE EXCEPTION '找不到這份教材' USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(p_payload->'review') <> 'object' OR p_payload->'review'->>'schema_version' IS DISTINCT FROM 'expr-review-v1' THEN
    RAISE EXCEPTION 'review 必須是 expr-review-v1 物件' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.writing_expression_reviews (set_id, model, prompt_version, review, requested_by)
  VALUES (p_set_id, p_payload->>'model', p_payload->>'prompt_version', p_payload->'review', (p_payload->>'requested_by')::uuid)
  RETURNING id INTO v_id;
  RETURN jsonb_build_object('review_id', v_id);
END;
$$;
REVOKE ALL ON FUNCTION writing_expression_record_review(UUID, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION writing_expression_record_review(UUID, JSONB) TO service_role;


-- ─────────────────────────────────────────────────────
-- 學生端（不收 student_id，一律 auth.uid()）
-- ─────────────────────────────────────────────────────

/**
 * M1：功能旗標。真正的把關在這裡，不在前端（藏起來的頁面仍然打得到 RPC）。
 * learn_feature_enabled() 對管理員永遠 true；學生要有個別或班級授權。
 */
CREATE OR REPLACE FUNCTION writing_expression_require_feature()
RETURNS UUID
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION '需要登入' USING ERRCODE = '42501'; END IF;
  IF coalesce(public.learn_feature_enabled('writing_coach'), false) IS NOT TRUE THEN
    RAISE EXCEPTION '寫作教練尚未開放' USING ERRCODE = '42501';
  END IF;
  RETURN v_uid;
END;
$$;
REVOKE ALL ON FUNCTION writing_expression_require_feature() FROM PUBLIC, anon, authenticated, service_role;

/** M1：學生自己的已發布教材清單 */
CREATE OR REPLACE FUNCTION writing_expression_student_list()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := public.writing_expression_require_feature();
BEGIN
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object(
      'essay_id', es.essay_id, 'essay_title', s.title, 'published_at', es.published_at,
      'recommendations', (SELECT count(*) FROM public.writing_expression_recommendations r WHERE r.set_id = es.id))
      ORDER BY es.published_at DESC)
    FROM public.writing_expression_sets es
    JOIN public.writing_submissions s ON s.id = es.essay_id
    WHERE es.status = 'PUBLISHED' AND s.student_id = v_uid), '[]'::jsonb);
END;
$$;
CREATE OR REPLACE FUNCTION writing_expression_student_get(p_essay_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := public.writing_expression_require_feature();
  v_set UUID;
BEGIN
  SELECT es.id INTO v_set FROM public.writing_expression_sets es
    JOIN public.writing_submissions s ON s.id = es.essay_id
   WHERE es.essay_id = p_essay_id AND es.status = 'PUBLISHED' AND s.student_id = v_uid;
  -- 不是自己的作文、或還沒發布：一律 NULL（不洩漏「有沒有草稿」）
  IF v_set IS NULL THEN RETURN NULL; END IF;
  RETURN public.writing_expression_set_json(v_set, true);
END;
$$;

/**
 * 收藏一則表達（VARIANT）或一個句型／搭配詞（LEARNABLE）到個人筆記。
 * 只能收藏：自己作文、已發布、老師挑選、未刪除的內容。重複收藏回傳既有那一筆。
 */
CREATE OR REPLACE FUNCTION writing_expression_student_save(p_target_type TEXT, p_target_id UUID, p_note TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := public.writing_expression_require_feature();
  v_set UUID;
  v_essay UUID;
  v_quote TEXT;
  v_snap JSONB;
  v_rec JSONB;
  v_id UUID;
BEGIN

  IF p_target_type = 'VARIANT' THEN
    SELECT es.id, es.essay_id, it.source_quote,
           jsonb_build_object('rewrite_en', v.rewrite_en, 'translation_zh', v.translation_zh,
             'teaching_point_zh', v.teaching_point_zh, 'upgrade_type', v.upgrade_type, 'level', v.level,
             'usage_context_zh', v.usage_context_zh, 'variant_ref', v.variant_ref, 'origin', v.origin)
      INTO v_set, v_essay, v_quote, v_snap
      FROM public.writing_expression_variants v
      JOIN public.writing_expression_items it ON it.id = v.item_id
      JOIN public.writing_expression_sets es ON es.id = it.set_id
      JOIN public.writing_submissions s ON s.id = es.essay_id
     WHERE v.id = p_target_id AND v.is_selected AND NOT v.is_deleted AND NOT it.is_deleted
       AND es.status = 'PUBLISHED' AND s.student_id = v_uid;
  ELSIF p_target_type = 'LEARNABLE' THEN
    SELECT es.id, es.essay_id,
           (SELECT it.source_quote FROM public.writing_expression_items it
              JOIN public.writing_expression_variants v ON v.item_id = it.id
             WHERE it.set_id = es.id AND v.variant_ref = l.source_variant_refs[1] LIMIT 1),
           jsonb_build_object('kind', l.kind, 'text_en', l.text_en, 'meaning_zh', l.meaning_zh,
             'reusable_pattern', l.reusable_pattern, 'pattern_explanation_zh', l.pattern_explanation_zh,
             'usage_constraints', to_jsonb(l.usage_constraints), 'transfer_examples', l.transfer_examples,
             'learnable_ref', l.learnable_ref, 'source_variant_refs', to_jsonb(l.source_variant_refs))
      INTO v_set, v_essay, v_quote, v_snap
      FROM public.writing_expression_learnables l
      JOIN public.writing_expression_sets es ON es.id = l.set_id
      JOIN public.writing_submissions s ON s.id = es.essay_id
     WHERE l.id = p_target_id AND l.is_selected AND NOT l.is_deleted
       AND es.status = 'PUBLISHED' AND s.student_id = v_uid;
  ELSE
    RAISE EXCEPTION 'p_target_type 必須是 VARIANT 或 LEARNABLE' USING ERRCODE = '22023';
  END IF;

  IF v_set IS NULL THEN
    RAISE EXCEPTION '找不到可以收藏的內容' USING ERRCODE = '42501';
  END IF;

  -- M1：老師推薦的項目，一併凍結老師版的說明、例句與推薦等級
  SELECT jsonb_build_object('priority', r.priority, 'explanation_zh', r.explanation_zh, 'examples', r.examples)
    INTO v_rec FROM public.writing_expression_recommendations r
   WHERE (p_target_type = 'VARIANT' AND r.variant_id = p_target_id)
      OR (p_target_type = 'LEARNABLE' AND r.learnable_id = p_target_id);
  IF v_rec IS NOT NULL THEN
    v_snap := v_snap || jsonb_build_object('teacher_recommendation', v_rec);
  END IF;

  SELECT b.id INTO v_id FROM public.writing_expression_bank_items b
   WHERE b.student_id = v_uid
     AND ((p_target_type = 'VARIANT' AND b.variant_id = p_target_id)
       OR (p_target_type = 'LEARNABLE' AND b.learnable_id = p_target_id));
  IF v_id IS NOT NULL THEN
    RETURN jsonb_build_object('bank_item_id', v_id, 'already_saved', true);
  END IF;

  INSERT INTO public.writing_expression_bank_items
    (student_id, set_id, source_essay_id, source_quote, target_type, variant_id, learnable_id,
     snapshot, status, personal_note, saved_at)
  VALUES
    (v_uid, v_set, v_essay, coalesce(v_quote, ''), p_target_type,
     CASE WHEN p_target_type = 'VARIANT' THEN p_target_id END,
     CASE WHEN p_target_type = 'LEARNABLE' THEN p_target_id END,
     v_snap, 'SAVED', nullif(btrim(coalesce(p_note, '')), ''), now())
  RETURNING id INTO v_id;

  INSERT INTO public.writing_expression_bank_events (bank_item_id, event_type, actor_id, payload)
  VALUES (v_id, 'SAVED', v_uid, jsonb_build_object('note', p_note IS NOT NULL));

  RETURN jsonb_build_object('bank_item_id', v_id, 'already_saved', false);
END;
$$;

CREATE OR REPLACE FUNCTION writing_expression_student_update_note(p_bank_item_id UUID, p_note TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := public.writing_expression_require_feature();
BEGIN
  UPDATE public.writing_expression_bank_items
     SET personal_note = nullif(btrim(coalesce(p_note, '')), ''), updated_at = now()
   WHERE id = p_bank_item_id AND student_id = v_uid;
  IF NOT FOUND THEN RAISE EXCEPTION '找不到這則筆記' USING ERRCODE = '42501'; END IF;
  INSERT INTO public.writing_expression_bank_events (bank_item_id, event_type, actor_id)
  VALUES (p_bank_item_id, 'NOTE_UPDATED', v_uid);
  RETURN jsonb_build_object('bank_item_id', p_bank_item_id);
END;
$$;

CREATE OR REPLACE FUNCTION writing_expression_student_bank()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := public.writing_expression_require_feature();
BEGIN
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object(
      'id', b.id, 'target_type', b.target_type, 'variant_id', b.variant_id, 'learnable_id', b.learnable_id,
      'snapshot', b.snapshot,
      'source_essay_id', b.source_essay_id, 'source_essay_title', s.title, 'source_quote', b.source_quote,
      'status', b.status, 'review_state', b.review_state, 'personal_note', b.personal_note,
      'saved_at', b.saved_at,
      'events', coalesce((SELECT jsonb_agg(jsonb_build_object(
          'event_type', e.event_type, 'essay_id', e.essay_id, 'usage_kind', e.usage_kind,
          'judged_by', e.judged_by, 'created_at', e.created_at) ORDER BY e.created_at)
        FROM public.writing_expression_bank_events e WHERE e.bank_item_id = b.id), '[]'::jsonb)
    ) ORDER BY b.saved_at DESC)
    FROM public.writing_expression_bank_items b
    JOIN public.writing_submissions s ON s.id = b.source_essay_id
    WHERE b.student_id = v_uid), '[]'::jsonb);
END;
$$;


-- ─────────────────────────────────────────────────────
-- 權限
-- ─────────────────────────────────────────────────────
REVOKE ALL ON FUNCTION writing_expression_admin_get(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION writing_expression_admin_update_variant(UUID, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION writing_expression_admin_add_variant(UUID, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION writing_expression_admin_mark(TEXT, UUID, BOOLEAN, BOOLEAN) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION writing_expression_admin_publish(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION writing_expression_admin_unpublish(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION writing_expression_admin_followup(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION writing_expression_student_get(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION writing_expression_student_save(TEXT, UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION writing_expression_student_update_note(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION writing_expression_student_bank() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION writing_expression_admin_list(INTEGER) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION writing_expression_admin_clear_fact_check(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION writing_expression_admin_recommend(TEXT, UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION writing_expression_admin_update_recommendation(UUID, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION writing_expression_admin_unrecommend(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION writing_expression_admin_move_recommendation(UUID, INTEGER) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION writing_expression_student_list() FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION writing_expression_admin_get(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION writing_expression_admin_update_variant(UUID, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION writing_expression_admin_add_variant(UUID, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION writing_expression_admin_mark(TEXT, UUID, BOOLEAN, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION writing_expression_admin_publish(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION writing_expression_admin_unpublish(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION writing_expression_admin_followup(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION writing_expression_student_get(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION writing_expression_student_save(TEXT, UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION writing_expression_student_update_note(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION writing_expression_student_bank() TO authenticated;
GRANT EXECUTE ON FUNCTION writing_expression_admin_list(INTEGER) TO authenticated;
GRANT EXECUTE ON FUNCTION writing_expression_admin_clear_fact_check(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION writing_expression_admin_recommend(TEXT, UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION writing_expression_admin_update_recommendation(UUID, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION writing_expression_admin_unrecommend(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION writing_expression_admin_move_recommendation(UUID, INTEGER) TO authenticated;
GRANT EXECUTE ON FUNCTION writing_expression_student_list() TO authenticated;

COMMIT;
