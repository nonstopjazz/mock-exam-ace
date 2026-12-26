-- =====================================================
-- Writing Expression Upgrade（作文進階表達法）2／2：存取函式
--
-- 🔴 這份 SQL 要執行兩次：先在 gsat-staging 執行並確認，再在 production 執行。
--    （gsat-staging 在 Supabase 免費組織，可能已自動暫停：執行前先 Restore。見 docs/STAGING.md）
--
-- 🛑 M0 原型：【尚未經過審核，不要執行】。先執行 create_writing_expression_1_tables.sql。
--
-- 誰能做什麼
--   service_role  writing_expression_record_generation —— API 驗證通過後落地一次生成
--   管理員（老師） admin_get / admin_update_variant / admin_add_variant / admin_mark /
--                 admin_publish / admin_unpublish / admin_followup
--   學生          student_get（只看自己作文、已發布、老師挑選的內容）/
--                 student_save / student_update_note / student_bank
--
-- 🛑 守門一律 coalesce(is_admin(), false) IS NOT TRUE：is_admin() 對未登入者回 NULL。
-- 🛑 學生端函式【不收 student_id 參數】，一律用 auth.uid()。
-- 🛑 學生端永遠拿不到：ai_snapshot、quality_flags、notes_for_teacher_zh、未挑選或已刪除的內容。
-- =====================================================

DO $$
BEGIN
  IF to_regclass('public.writing_expression_sets') IS NULL THEN
    RAISE EXCEPTION '請先執行 create_writing_expression_1_tables.sql';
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
      INSERT INTO public.writing_expression_variants
        (item_id, variant_ref, position, origin, ai_snapshot, rewrite_en, translation_zh, teaching_point_zh,
         upgrade_type, level, usage_context_zh, preserves_meaning, extends_idea, meaning_change_note_zh)
      VALUES
        (v_item, v_v->>'variant_ref', v_j, 'AI', v_v, v_v->>'rewrite_en', v_v->>'translation_zh',
         v_v->>'teaching_point_zh', v_v->>'upgrade_type', v_v->>'level', v_v->>'usage_context_zh',
         (v_v->>'preserves_meaning')::boolean, (v_v->>'extends_idea')::boolean, v_v->>'meaning_change_note_zh');
      v_j := v_j + 1;
    END LOOP;
    v_i := v_i + 1;
  END LOOP;

  v_i := 0;
  FOR v_l IN SELECT * FROM jsonb_array_elements(coalesce(v_out->'learnables', '[]'::jsonb)) LOOP
    INSERT INTO public.writing_expression_learnables
      (set_id, learnable_ref, position, kind, text_en, meaning_zh, example_en, source_variant_refs)
    VALUES
      (v_set, v_l->>'learnable_ref', v_i, v_l->>'kind', v_l->>'text_en', v_l->>'meaning_zh', v_l->>'example_en',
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
            'edited_at', v.edited_at) ORDER BY v.position)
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
        'meaning_zh', l.meaning_zh, 'example_en', l.example_en,
        'source_variant_refs', to_jsonb(l.source_variant_refs),
        'is_selected', l.is_selected, 'is_deleted', l.is_deleted) ORDER BY l.position)
      FROM public.writing_expression_learnables l
      WHERE l.set_id = es.id AND (NOT p_for_student OR (l.is_selected AND NOT l.is_deleted))), '[]'::jsonb)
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
    UPDATE public.writing_expression_variants SET is_selected = v_sel, is_deleted = v_del,
           edited_by = auth.uid(), edited_at = now() WHERE id = p_id;
  ELSIF p_kind = 'LEARNABLE' THEN
    UPDATE public.writing_expression_learnables SET is_selected = v_sel, is_deleted = v_del WHERE id = p_id;
  ELSE
    UPDATE public.writing_expression_items SET is_deleted = v_del WHERE id = p_id;
    IF v_del THEN
      UPDATE public.writing_expression_variants SET is_selected = false WHERE item_id = p_id;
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

  UPDATE public.writing_expression_sets SET status = 'ARCHIVED'
   WHERE essay_id = v_essay AND status = 'PUBLISHED';
  UPDATE public.writing_expression_sets
     SET status = 'PUBLISHED', published_at = now(), published_by = auth.uid(),
         teacher_note = nullif(btrim(coalesce(p_teacher_note, '')), '')
   WHERE id = p_set_id;
  RETURN jsonb_build_object('set_id', p_set_id, 'selected_variants', v_n);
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


-- ─────────────────────────────────────────────────────
-- 學生端（不收 student_id，一律 auth.uid()）
-- ─────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION writing_expression_student_get(p_essay_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_set UUID;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION '需要登入' USING ERRCODE = '42501'; END IF;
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
  v_uid UUID := auth.uid();
  v_set UUID;
  v_essay UUID;
  v_quote TEXT;
  v_snap JSONB;
  v_id UUID;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION '需要登入' USING ERRCODE = '42501'; END IF;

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
             'example_en', l.example_en, 'learnable_ref', l.learnable_ref,
             'source_variant_refs', to_jsonb(l.source_variant_refs))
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
  v_uid UUID := auth.uid();
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION '需要登入' USING ERRCODE = '42501'; END IF;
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
  v_uid UUID := auth.uid();
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION '需要登入' USING ERRCODE = '42501'; END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object(
      'id', b.id, 'target_type', b.target_type, 'snapshot', b.snapshot,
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
