-- =====================================================
-- Writing Expression Upgrade（M0）資料層測試
--
-- 🛑 本機專用：bash supabase/tests/run-expression-upgrade.sh
--    會寫入資料，並依賴本機把 auth.uid() / is_admin() 換成讀 GUC 的替身。
-- 輸入：psql 變數 payload（由 run 腳本從虛構測試資料產生）
-- =====================================================

\set ON_ERROR_STOP 1
SELECT set_config('test.payload', :'payload', false);

CREATE OR REPLACE FUNCTION pg_temp.ok(p_name TEXT, p_cond BOOLEAN) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  IF p_cond IS TRUE THEN RAISE NOTICE 'PASS  %', p_name;
  ELSE RAISE EXCEPTION 'FAIL  %', p_name; END IF;
END $$;

/** 執行一段 SQL，回傳是否丟出例外 */
CREATE OR REPLACE FUNCTION pg_temp.raises(p_sql TEXT) RETURNS BOOLEAN LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE p_sql;
  RETURN false;
EXCEPTION WHEN OTHERS THEN
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION pg_temp.as_user(p_uid UUID, p_admin BOOLEAN) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', coalesce(p_uid::text, ''), false);
  PERFORM set_config('test.is_admin', coalesce(p_admin::text, ''), false);
END $$;

DO $test$
DECLARE
  v_teacher UUID; v_student UUID; v_other UUID;
  v_essay UUID; v_text UUID; v_other_essay UUID;
  v_payload JSONB := current_setting('test.payload')::jsonb;
  v_r JSONB; v_set UUID; v_set2 UUID;
  v_var UUID; v_var_unsel UUID; v_learn UUID; v_item UUID; v_bank UUID;
  v_n INTEGER;
BEGIN
  INSERT INTO auth.users (email) VALUES ('teacher@test') RETURNING id INTO v_teacher;
  INSERT INTO auth.users (email) VALUES ('student@test') RETURNING id INTO v_student;
  INSERT INTO auth.users (email) VALUES ('other@test')   RETURNING id INTO v_other;
  INSERT INTO writing_submissions (student_id, title) VALUES (v_student, 'Smartphones at School') RETURNING id INTO v_essay;
  INSERT INTO writing_texts (essay_id, content, provenance) VALUES (v_essay, 'fictional essay', 'TYPED') RETURNING id INTO v_text;
  INSERT INTO writing_submissions (student_id, title) VALUES (v_other, 'Other') RETURNING id INTO v_other_essay;

  v_payload := v_payload || jsonb_build_object('essay_id', v_essay, 'text_id', v_text, 'created_by', v_teacher);

  /* ── 權限 ── */
  SELECT count(*) INTO v_n FROM information_schema.role_table_grants
   WHERE table_name LIKE 'writing_expression_%' AND grantee IN ('anon','authenticated','service_role','PUBLIC');
  PERFORM pg_temp.ok('六張表對 anon/authenticated/service_role 都沒有任何 grant', v_n = 0);
  PERFORM pg_temp.ok('authenticated 不能執行 record_generation', NOT has_function_privilege('authenticated', 'writing_expression_record_generation(jsonb)', 'EXECUTE'));
  PERFORM pg_temp.ok('service_role 可以執行 record_generation', has_function_privilege('service_role', 'writing_expression_record_generation(jsonb)', 'EXECUTE'));
  PERFORM pg_temp.ok('anon 不能執行任何學生／老師函式',
    NOT has_function_privilege('anon', 'writing_expression_student_get(uuid)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'writing_expression_admin_get(uuid)', 'EXECUTE'));
  PERFORM pg_temp.ok('內部組裝函式誰都不能直接呼叫',
    NOT has_function_privilege('authenticated', 'writing_expression_set_json(uuid,boolean)', 'EXECUTE')
    AND NOT has_function_privilege('service_role', 'writing_expression_set_json(uuid,boolean)', 'EXECUTE'));

  /* ── 落地一次生成 + 重複生成防護 ── */
  v_r := writing_expression_record_generation(v_payload);
  v_set := (v_r->>'set_id')::uuid;
  PERFORM pg_temp.ok('第一次落地：deduped=false', (v_r->>'deduped')::boolean = false);
  SELECT count(*) INTO v_n FROM writing_expression_items WHERE set_id = v_set;
  PERFORM pg_temp.ok('原句數量與 AI 輸出一致（7）', v_n = jsonb_array_length(v_payload->'output'->'items'));
  SELECT count(*) INTO v_n FROM writing_expression_variants v JOIN writing_expression_items i ON i.id = v.item_id WHERE i.set_id = v_set;
  PERFORM pg_temp.ok('改寫數量與 AI 輸出一致，且全部 origin=AI 並保留 ai_snapshot', v_n = (SELECT sum(jsonb_array_length(x->'variants')) FROM jsonb_array_elements(v_payload->'output'->'items') x) AND NOT EXISTS (
    SELECT 1 FROM writing_expression_variants v JOIN writing_expression_items i ON i.id = v.item_id
     WHERE i.set_id = v_set AND (v.origin <> 'AI' OR v.ai_snapshot IS NULL)));
  PERFORM pg_temp.ok('學生身分取自作文本身', (SELECT student_id FROM writing_expression_sets WHERE id = v_set) = v_student);
  v_r := writing_expression_record_generation(v_payload);
  PERFORM pg_temp.ok('同一份輸入第二次落地：deduped=true、同一個 set', (v_r->>'deduped')::boolean AND (v_r->>'set_id')::uuid = v_set);
  SELECT count(*) INTO v_n FROM writing_expression_sets WHERE essay_id = v_essay;
  PERFORM pg_temp.ok('資料庫裡只有一份', v_n = 1);
  PERFORM pg_temp.ok('text_id 不屬於該作文 → 拒絕',
    pg_temp.raises(format('SELECT writing_expression_record_generation(%L::jsonb)',
      (v_payload || jsonb_build_object('essay_id', v_other_essay))::text)));

  /* ── AI 原始輸出不可改 ── */
  PERFORM pg_temp.ok('ai_output 不可修改', pg_temp.raises(format(
    'UPDATE writing_expression_sets SET ai_output = %L WHERE id = %L', '{}', v_set)));
  PERFORM pg_temp.ok('prompt_version 不可修改', pg_temp.raises(format(
    'UPDATE writing_expression_sets SET prompt_version = %L WHERE id = %L', 'x', v_set)));

  /* ── 老師端授權 ── */
  PERFORM pg_temp.as_user(v_student, false);
  PERFORM pg_temp.ok('學生不能讀老師端', pg_temp.raises(format('SELECT writing_expression_admin_get(%L)', v_essay)));
  PERFORM pg_temp.as_user(NULL, NULL);
  PERFORM pg_temp.ok('未登入（is_admin 為 NULL）不能讀老師端', pg_temp.raises(format('SELECT writing_expression_admin_get(%L)', v_essay)));

  PERFORM pg_temp.as_user(v_teacher, true);
  v_r := writing_expression_admin_get(v_essay);
  PERFORM pg_temp.ok('老師讀得到草稿、來源資訊與給老師的備註',
    v_r->>'status' = 'DRAFT' AND v_r->'provenance'->>'prompt_version' IS NOT NULL AND v_r->>'notes_for_teacher_zh' IS NOT NULL);

  SELECT v.id INTO v_var FROM writing_expression_variants v JOIN writing_expression_items i ON i.id = v.item_id
   WHERE i.set_id = v_set AND v.variant_ref = 'E2-V1';
  SELECT v.id INTO v_var_unsel FROM writing_expression_variants v JOIN writing_expression_items i ON i.id = v.item_id
   WHERE i.set_id = v_set AND v.variant_ref = 'E2-V2';
  SELECT id INTO v_learn FROM writing_expression_learnables WHERE set_id = v_set AND learnable_ref = 'L1';
  SELECT id INTO v_item FROM writing_expression_items WHERE set_id = v_set AND item_ref = 'E3';

  PERFORM pg_temp.ok('發布前至少要挑一則', pg_temp.raises(format('SELECT writing_expression_admin_publish(%L)', v_set)));

  PERFORM writing_expression_admin_update_variant(v_var, '{"rewrite_en":"phones can be a truly valuable tool for students","teaching_point_zh":"老師改寫過的重點"}');
  PERFORM pg_temp.ok('老師編輯：內容更新、ai_snapshot 保留原樣',
    (SELECT rewrite_en FROM writing_expression_variants WHERE id = v_var) = 'phones can be a truly valuable tool for students'
    AND (SELECT ai_snapshot->>'rewrite_en' FROM writing_expression_variants WHERE id = v_var) = 'phones can be a valuable tool for students');
  PERFORM pg_temp.ok('不可編輯白名單以外的欄位', pg_temp.raises(format(
    'SELECT writing_expression_admin_update_variant(%L, %L)', v_var, '{"origin":"TEACHER"}')));
  PERFORM pg_temp.ok('編輯違反一致性（IDEA_DEVELOPMENT 但 extends_idea=false）→ 被 CHECK 擋下', pg_temp.raises(format(
    'SELECT writing_expression_admin_update_variant(%L, %L)', v_var, '{"upgrade_type":"IDEA_DEVELOPMENT"}')));

  v_r := writing_expression_admin_add_variant(v_item, '{"rewrite_en":"Whenever we get stuck in class, our phones can point us to the answer.","translation_zh":"上課卡住時，手機能幫我們找到答案。","teaching_point_zh":"老師補充","upgrade_type":"RHETORICAL","level":"B2","usage_context_zh":"描述工具的幫助"}');
  PERFORM pg_temp.ok('老師新增改寫：origin=TEACHER、ref=E3-T1、預設挑選',
    v_r->>'variant_ref' = 'E3-T1' AND (SELECT origin = 'TEACHER' AND is_selected FROM writing_expression_variants WHERE id = (v_r->>'id')::uuid));

  PERFORM writing_expression_admin_mark('VARIANT', v_var, true, false);
  PERFORM writing_expression_admin_mark('LEARNABLE', v_learn, true, false);
  PERFORM writing_expression_admin_mark('VARIANT', v_var_unsel, true, true);
  PERFORM pg_temp.ok('刪除一定同時取消挑選', (SELECT NOT is_selected AND is_deleted FROM writing_expression_variants WHERE id = v_var_unsel));

  /* ── 發布前學生看不到 ── */
  PERFORM pg_temp.as_user(v_student, false);
  PERFORM pg_temp.ok('發布前學生看到 NULL', writing_expression_student_get(v_essay) IS NULL);

  PERFORM pg_temp.as_user(v_teacher, true);
  v_r := writing_expression_admin_publish(v_set, '先練搭配詞！');
  PERFORM pg_temp.ok('發布成功，挑選 2 則改寫', (v_r->>'selected_variants')::int = 2);
  PERFORM pg_temp.ok('已發布的不能再編輯', pg_temp.raises(format(
    'SELECT writing_expression_admin_update_variant(%L, %L)', v_var, '{"rewrite_en":"x y z"}')));

  /* ── 學生端 ── */
  PERFORM pg_temp.as_user(v_student, false);
  v_r := writing_expression_student_get(v_essay);
  PERFORM pg_temp.ok('學生只看到挑選的 2 處原句、各 1 則改寫', jsonb_array_length(v_r->'items') = 2
    AND (SELECT bool_and(jsonb_array_length(x->'variants') = 1) FROM jsonb_array_elements(v_r->'items') x));
  PERFORM pg_temp.ok('學生拿不到 ai_snapshot / quality_flags / 老師備註 / 來源資訊',
    v_r->'provenance' = 'null'::jsonb AND v_r->'quality_flags' = 'null'::jsonb AND v_r->'notes_for_teacher_zh' = 'null'::jsonb
    AND NOT (v_r::text LIKE '%"ai_snapshot": {%'));
  PERFORM pg_temp.ok('學生看得到老師的話', v_r->>'teacher_note' = '先練搭配詞！');
  PERFORM pg_temp.ok('學生只看到挑選的學習單位（1）', jsonb_array_length(v_r->'learnables') = 1);

  PERFORM pg_temp.as_user(v_other, false);
  PERFORM pg_temp.ok('別的學生讀這篇 → NULL', writing_expression_student_get(v_essay) IS NULL);
  PERFORM pg_temp.ok('別的學生收藏這篇的內容 → 拒絕', pg_temp.raises(format(
    'SELECT writing_expression_student_save(%L, %L)', 'VARIANT', v_var)));

  PERFORM pg_temp.as_user(v_student, false);
  PERFORM pg_temp.ok('收藏未挑選／已刪除的改寫 → 拒絕', pg_temp.raises(format(
    'SELECT writing_expression_student_save(%L, %L)', 'VARIANT', v_var_unsel)));
  v_r := writing_expression_student_save('VARIANT', v_var, '開頭可以用');
  v_bank := (v_r->>'bank_item_id')::uuid;
  PERFORM pg_temp.ok('收藏單一表達：status=SAVED、快照、來源原句', (SELECT status = 'SAVED' AND snapshot->>'rewrite_en' = 'phones can be a truly valuable tool for students'
     AND source_quote = 'phones are very useful for students' AND source_essay_id = v_essay FROM writing_expression_bank_items WHERE id = v_bank));
  v_r := writing_expression_student_save('VARIANT', v_var);
  PERFORM pg_temp.ok('重複收藏回傳既有那一筆', (v_r->>'already_saved')::boolean AND (v_r->>'bank_item_id')::uuid = v_bank);
  v_r := writing_expression_student_save('LEARNABLE', v_learn);
  PERFORM pg_temp.ok('收藏句型／搭配詞', (SELECT target_type = 'LEARNABLE' AND snapshot->>'text_en' = 'a valuable tool for' FROM writing_expression_bank_items WHERE id = (v_r->>'bank_item_id')::uuid));
  PERFORM writing_expression_student_update_note(v_bank, '寫進我的筆記');
  v_r := writing_expression_student_bank();
  PERFORM pg_temp.ok('個人筆記列出 2 則，含來源作文標題與事件', jsonb_array_length(v_r) = 2
    AND (SELECT bool_and(x->>'source_essay_title' = 'Smartphones at School') FROM jsonb_array_elements(v_r) x));
  PERFORM pg_temp.ok('事件紀錄不可修改', pg_temp.raises(
    'UPDATE writing_expression_bank_events SET event_type = ''REVIEWED'''));
  PERFORM pg_temp.ok('事件紀錄不可刪除', pg_temp.raises('DELETE FROM writing_expression_bank_events'));

  PERFORM pg_temp.as_user(v_other, false);
  PERFORM pg_temp.ok('別人不能改我的筆記', pg_temp.raises(format(
    'SELECT writing_expression_student_update_note(%L, %L)', v_bank, 'hack')));
  PERFORM pg_temp.ok('別人的筆記清單是空的', writing_expression_student_bank() = '[]'::jsonb);

  /* ── 老師看後續學習；取消發布後學生筆記不變 ── */
  PERFORM pg_temp.as_user(v_teacher, true);
  v_r := writing_expression_admin_followup(v_set);
  PERFORM pg_temp.ok('老師看得到學生收藏了 2 則', jsonb_array_length(v_r->'saved') = 2);
  PERFORM writing_expression_admin_unpublish(v_set);
  PERFORM pg_temp.as_user(v_student, false);
  PERFORM pg_temp.ok('取消發布後學生讀不到教材，但筆記快照仍在',
    writing_expression_student_get(v_essay) IS NULL AND jsonb_array_length(writing_expression_student_bank()) = 2);

  /* ── 一篇只能有一份已發布 ── */
  PERFORM pg_temp.as_user(v_teacher, true);
  v_r := writing_expression_record_generation(jsonb_set(v_payload, '{provenance,input_hash}', to_jsonb(repeat('b', 64))));
  v_set2 := (v_r->>'set_id')::uuid;
  PERFORM writing_expression_admin_publish(v_set, NULL);
  UPDATE writing_expression_variants v SET is_selected = true FROM writing_expression_items i
   WHERE i.id = v.item_id AND i.set_id = v_set2 AND v.variant_ref = 'E1-V1';
  PERFORM writing_expression_admin_publish(v_set2, NULL);
  PERFORM pg_temp.ok('發布新的一份 → 舊的自動封存，仍只有一份已發布',
    (SELECT status FROM writing_expression_sets WHERE id = v_set) = 'ARCHIVED'
    AND (SELECT count(*) FROM writing_expression_sets WHERE essay_id = v_essay AND status = 'PUBLISHED') = 1);
END
$test$;
