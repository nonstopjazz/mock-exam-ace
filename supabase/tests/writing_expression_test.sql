-- =====================================================
-- Writing Expression Upgrade（M0 建立、M1 修訂）資料層測試
--
-- 🛑 本機專用：bash supabase/tests/run-expression-upgrade.sh
--    會寫入資料，並依賴本機把 auth.uid() / is_admin() 換成讀 GUC 的替身。
-- 輸入：psql 變數 payload（由 run 腳本從虛構測試資料產生）
-- =====================================================

\set ON_ERROR_STOP 1
SELECT set_config('test.payload', :'payload', false);
-- 功能旗標預設開；個別測試會關掉
SELECT set_config('test.feature_on', 'on', false);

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
  v_learn2 UUID; v_learn3 UUID; v_flagged UUID; v_rec UUID; v_rec2 UUID; v_bank2 UUID;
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
  PERFORM pg_temp.ok('八張表對 anon/authenticated/service_role 都沒有任何 grant', v_n = 0);
  PERFORM pg_temp.ok('M1 兩張新表存在且啟用 RLS', (SELECT count(*) FROM pg_class WHERE relname IN
    ('writing_expression_recommendations','writing_expression_reviews') AND relrowsecurity) = 2);
  PERFORM pg_temp.ok('authenticated 不能寫入 Reviewer 結果', NOT has_function_privilege('authenticated', 'writing_expression_record_review(uuid,jsonb)', 'EXECUTE'));
  PERFORM pg_temp.ok('功能旗標檢查函式誰都不能直接呼叫',
    NOT has_function_privilege('authenticated', 'writing_expression_require_feature()', 'EXECUTE'));
  PERFORM pg_temp.ok('anon 不能執行 M1 新函式',
    NOT has_function_privilege('anon', 'writing_expression_admin_recommend(text,uuid,text)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'writing_expression_student_list()', 'EXECUTE'));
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
  PERFORM pg_temp.ok('學習單位寫入 v2 欄位（reusable_pattern、限制、遷移例句）', NOT EXISTS (
    SELECT 1 FROM writing_expression_learnables WHERE set_id = v_set
     AND (length(reusable_pattern) = 0 OR cardinality(usage_constraints) = 0 OR jsonb_array_length(transfer_examples) < 2)));
  SELECT v.id INTO v_flagged FROM writing_expression_variants v JOIN writing_expression_items i ON i.id = v.item_id
   WHERE i.set_id = v_set AND v.variant_ref = 'E4-V1';
  PERFORM pg_temp.ok('擋發布旗標落到該則改寫：fact_check_required', (SELECT fact_check_required AND jsonb_array_length(flags) = 1 FROM writing_expression_variants WHERE id = v_flagged));
  PERFORM pg_temp.ok('非擋發布旗標只記在該則（E6-V2 語意強度）', (SELECT NOT fact_check_required AND flags->0->>'kind' = 'SEMANTIC_SHIFT'
    FROM writing_expression_variants v JOIN writing_expression_items i ON i.id = v.item_id WHERE i.set_id = v_set AND v.variant_ref = 'E6-V2'));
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
  SELECT id INTO v_learn2 FROM writing_expression_learnables WHERE set_id = v_set AND learnable_ref = 'L2';
  SELECT id INTO v_learn3 FROM writing_expression_learnables WHERE set_id = v_set AND learnable_ref = 'L4';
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

  /* ── M1：事實確認 ── */
  PERFORM pg_temp.ok('待確認事實的改寫不能挑選', pg_temp.raises(format('SELECT writing_expression_admin_mark(%L, %L, true, false)', 'VARIANT', v_flagged)));
  PERFORM pg_temp.ok('待確認事實的改寫不能推薦', pg_temp.raises(format('SELECT writing_expression_admin_recommend(%L, %L)', 'VARIANT', v_flagged)));
  PERFORM pg_temp.ok('直接改資料表也被 CHECK 擋下', pg_temp.raises(format('UPDATE writing_expression_variants SET is_selected = true WHERE id = %L', v_flagged)));
  PERFORM pg_temp.ok('確認時沒寫理由 → 拒絕', pg_temp.raises(format('SELECT writing_expression_admin_clear_fact_check(%L, %L)', v_flagged, ' ')));
  PERFORM pg_temp.as_user(v_student, false);
  PERFORM pg_temp.ok('學生不能確認事實', pg_temp.raises(format('SELECT writing_expression_admin_clear_fact_check(%L, %L)', v_flagged, 'x')));
  PERFORM pg_temp.as_user(v_teacher, true);
  PERFORM writing_expression_admin_clear_fact_check(v_flagged, '學生上課提過');
  PERFORM pg_temp.ok('確認後：記下是誰、何時、理由，且可以挑選', (SELECT fact_check_cleared_by = v_teacher AND fact_check_note = '學生上課提過' FROM writing_expression_variants WHERE id = v_flagged)
    AND NOT pg_temp.raises(format('SELECT writing_expression_admin_mark(%L, %L, false, false)', 'VARIANT', v_flagged)));

  /* ── M1：教師推薦 ── */
  PERFORM pg_temp.as_user(v_student, false);
  PERFORM pg_temp.ok('學生不能推薦', pg_temp.raises(format('SELECT writing_expression_admin_recommend(%L, %L)', 'VARIANT', v_var)));
  PERFORM pg_temp.as_user(v_teacher, true);
  v_rec := (writing_expression_admin_recommend('VARIANT', v_var, 'MUST_LEARN')->>'id')::uuid;
  PERFORM pg_temp.ok('推薦改寫：預設說明是老師改過的教學重點', (SELECT explanation_zh = '老師改寫過的重點' AND priority = 'MUST_LEARN' FROM writing_expression_recommendations WHERE id = v_rec));
  PERFORM writing_expression_admin_recommend('LEARNABLE', v_learn);
  PERFORM pg_temp.ok('推薦 2 項 → 不能發布（至少 3 項）', pg_temp.raises(format('SELECT writing_expression_admin_publish(%L)', v_set)));
  v_rec2 := (writing_expression_admin_recommend('LEARNABLE', v_learn2)->>'id')::uuid;
  PERFORM pg_temp.ok('推薦學習單位會自動挑選，並帶入遷移例句', (SELECT is_selected FROM writing_expression_learnables WHERE id = v_learn2)
    AND (SELECT jsonb_array_length(examples) >= 2 FROM writing_expression_recommendations WHERE id = v_rec2));
  PERFORM pg_temp.ok('重複推薦只改優先順序', (writing_expression_admin_recommend('LEARNABLE', v_learn2, 'RECOMMENDED')->>'created')::boolean = false
    AND (SELECT count(*) FROM writing_expression_recommendations WHERE set_id = v_set) = 3);
  PERFORM pg_temp.ok('推薦已刪除的改寫 → 拒絕', pg_temp.raises(format('SELECT writing_expression_admin_recommend(%L, %L)', 'VARIANT', v_var_unsel)));
  PERFORM pg_temp.ok('改說明：非中文 → 拒絕', pg_temp.raises(format('SELECT writing_expression_admin_update_recommendation(%L, %L)', v_rec2, '{"explanation_zh":"use it"}')));
  PERFORM pg_temp.ok('改例句：缺翻譯 → 拒絕', pg_temp.raises(format('SELECT writing_expression_admin_update_recommendation(%L, %L)', v_rec2, '{"examples":[{"example_en":"Hi."}]}')));
  PERFORM pg_temp.ok('改例句：超過 3 句 → 拒絕', pg_temp.raises(format('SELECT writing_expression_admin_update_recommendation(%L, %L)', v_rec2,
    '{"examples":[{"example_en":"a","translation_zh":"中"},{"example_en":"b","translation_zh":"中"},{"example_en":"c","translation_zh":"中"},{"example_en":"d","translation_zh":"中"}]}')));
  PERFORM pg_temp.ok('改白名單以外的欄位 → 拒絕', pg_temp.raises(format('SELECT writing_expression_admin_update_recommendation(%L, %L)', v_rec2, '{"set_id":"x"}')));
  PERFORM writing_expression_admin_update_recommendation(v_rec2, '{"explanation_zh":"老師版說明：寫開頭很好用","examples":[{"example_en":"Many people see exams as a burden.","translation_zh":"很多人把考試視為負擔。"}]}');
  PERFORM pg_temp.ok('老師改過 → edited，AI 原始的學習單位不變', (SELECT edited FROM writing_expression_recommendations WHERE id = v_rec2)
    AND (SELECT pattern_explanation_zh <> '老師版說明：寫開頭很好用' FROM writing_expression_learnables WHERE id = v_learn2));
  PERFORM writing_expression_admin_move_recommendation(v_rec2, -1);
  PERFORM pg_temp.ok('調整順序', (SELECT position FROM writing_expression_recommendations WHERE id = v_rec2) = 1);
  PERFORM writing_expression_admin_recommend('LEARNABLE', v_learn3);
  PERFORM writing_expression_admin_mark('LEARNABLE', v_learn3, false, false);
  PERFORM pg_temp.ok('取消挑選 → 推薦一起刪掉', NOT EXISTS (SELECT 1 FROM writing_expression_recommendations WHERE learnable_id = v_learn3));
  PERFORM pg_temp.ok('admin_list 列出教材、推薦數', (SELECT (x->>'recommendations')::int = 3 FROM jsonb_array_elements(writing_expression_admin_list()) x WHERE (x->>'set_id')::uuid = v_set));

  /* ── 發布前學生看不到 ── */
  PERFORM pg_temp.as_user(v_student, false);
  PERFORM pg_temp.ok('發布前學生看到 NULL', writing_expression_student_get(v_essay) IS NULL);

  PERFORM pg_temp.as_user(v_teacher, true);
  v_r := writing_expression_admin_publish(v_set, '先練搭配詞！');
  PERFORM pg_temp.ok('發布成功，挑選 2 則改寫、推薦 3 項', (v_r->>'selected_variants')::int = 2 AND (v_r->>'recommendations')::int = 3);
  PERFORM pg_temp.ok('已發布的不能改推薦', pg_temp.raises(format('SELECT writing_expression_admin_recommend(%L, %L)', 'LEARNABLE', v_learn3))
    AND pg_temp.raises(format('SELECT writing_expression_admin_update_recommendation(%L, %L)', v_rec2, '{"priority":"MUST_LEARN"}')));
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
  PERFORM pg_temp.ok('學生看得到自己作文的標題與內容', v_r->'essay'->>'title' = 'Smartphones at School' AND v_r->'essay'->>'content' = 'fictional essay');
  PERFORM pg_temp.ok('學生只看到挑選的學習單位（2）', jsonb_array_length(v_r->'learnables') = 2);
  PERFORM pg_temp.ok('學生看得到推薦清單 3 項、必學在前、老師版說明', jsonb_array_length(v_r->'recommendations') = 3
    AND v_r->'recommendations'->0->>'priority' = 'MUST_LEARN'
    AND EXISTS (SELECT 1 FROM jsonb_array_elements(v_r->'recommendations') x WHERE x->>'explanation_zh' = '老師版說明：寫開頭很好用'));
  PERFORM pg_temp.ok('學生的改寫帶推薦標記', EXISTS (SELECT 1 FROM jsonb_array_elements(v_r->'items') i, jsonb_array_elements(i->'variants') v
    WHERE (v->>'id')::uuid = v_var AND v->>'recommendation_priority' = 'MUST_LEARN'));
  PERFORM pg_temp.ok('學生拿不到品質旗標、事實確認紀錄、Reviewer 結果',
    v_r->'review' = 'null'::jsonb AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_r->'items') i, jsonb_array_elements(i->'variants') v
      WHERE v->'flags' <> 'null'::jsonb OR v->'fact_check_note' <> 'null'::jsonb OR v->'fact_check_required' <> 'null'::jsonb));
  PERFORM pg_temp.ok('student_list 只列自己已發布的教材', jsonb_array_length(writing_expression_student_list()) = 1);

  /* ── M1：功能旗標 ── */
  PERFORM set_config('test.feature_on', 'off', false);
  PERFORM pg_temp.ok('旗標關閉：學生讀教材 → 拒絕', pg_temp.raises(format('SELECT writing_expression_student_get(%L)', v_essay)));
  PERFORM pg_temp.ok('旗標關閉：學生收藏 → 拒絕', pg_temp.raises(format('SELECT writing_expression_student_save(%L, %L)', 'VARIANT', v_var)));
  PERFORM pg_temp.ok('旗標關閉：學生筆記與清單 → 拒絕', pg_temp.raises('SELECT writing_expression_student_bank()') AND pg_temp.raises('SELECT writing_expression_student_list()'));
  PERFORM pg_temp.as_user(v_teacher, true);
  PERFORM pg_temp.ok('旗標關閉：老師仍可使用', writing_expression_admin_get(v_essay) IS NOT NULL);
  PERFORM pg_temp.as_user(v_student, false);
  PERFORM set_config('test.feature_on', 'on', false);

  PERFORM pg_temp.as_user(v_other, false);
  PERFORM pg_temp.ok('別的學生讀這篇 → NULL', writing_expression_student_get(v_essay) IS NULL);
  PERFORM pg_temp.ok('別的學生的教材清單是空的', writing_expression_student_list() = '[]'::jsonb);
  PERFORM pg_temp.ok('別的學生不能讀老師端', pg_temp.raises(format('SELECT writing_expression_admin_get(%L)', v_essay)) AND pg_temp.raises('SELECT writing_expression_admin_list()'));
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
  PERFORM pg_temp.ok('收藏句型／搭配詞（快照含 reusable_pattern 與遷移例句）', (SELECT target_type = 'LEARNABLE' AND snapshot->>'text_en' = 'a valuable tool for'
    AND snapshot ? 'reusable_pattern' AND jsonb_array_length(snapshot->'transfer_examples') >= 2 FROM writing_expression_bank_items WHERE id = (v_r->>'bank_item_id')::uuid));
  PERFORM pg_temp.ok('收藏推薦的改寫：快照含推薦等級', (SELECT snapshot->'teacher_recommendation'->>'priority' = 'MUST_LEARN' FROM writing_expression_bank_items WHERE id = v_bank));
  v_bank2 := (writing_expression_student_save('LEARNABLE', v_learn2)->>'bank_item_id')::uuid;
  PERFORM pg_temp.ok('收藏推薦的學習單位：快照凍結老師版說明', (SELECT snapshot->'teacher_recommendation'->>'explanation_zh' = '老師版說明：寫開頭很好用' FROM writing_expression_bank_items WHERE id = v_bank2));
  PERFORM writing_expression_student_update_note(v_bank, '寫進我的筆記');
  v_r := writing_expression_student_bank();
  PERFORM pg_temp.ok('個人筆記列出 3 則，含來源作文標題與事件', jsonb_array_length(v_r) = 3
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
  PERFORM pg_temp.ok('老師看得到學生收藏了 3 則，其中推薦的 3 則', jsonb_array_length(v_r->'saved') = 3 AND (v_r->>'recommended_saved')::int = 3);

  /* ── M1：選配 Reviewer（service_role 寫入；學生看不到）── */
  PERFORM pg_temp.ok('Reviewer 結果格式錯 → 拒絕', pg_temp.raises(format('SELECT writing_expression_record_review(%L, %L)', v_set, '{"review":{}}')));
  PERFORM writing_expression_record_review(v_set, jsonb_build_object('model', 'deepseek-chat', 'prompt_version', 'review-test',
    'review', jsonb_build_object('schema_version', 'expr-review-v1', 'variant_reviews', '[]'::jsonb, 'summary_zh', '測試')));
  PERFORM pg_temp.ok('老師讀得到 Reviewer 結果', writing_expression_admin_get(v_essay)->'review'->'output'->>'summary_zh' = '測試');
  PERFORM writing_expression_admin_unpublish(v_set);
  PERFORM pg_temp.as_user(v_student, false);
  PERFORM pg_temp.ok('取消發布後學生讀不到教材，但筆記快照仍在',
    writing_expression_student_get(v_essay) IS NULL AND jsonb_array_length(writing_expression_student_bank()) = 3);

  /* ── 一篇只能有一份已發布 ── */
  PERFORM pg_temp.as_user(v_teacher, true);
  v_r := writing_expression_record_generation(jsonb_set(v_payload, '{provenance,input_hash}', to_jsonb(repeat('b', 64))));
  v_set2 := (v_r->>'set_id')::uuid;
  PERFORM writing_expression_admin_publish(v_set, NULL);
  PERFORM writing_expression_admin_recommend('VARIANT', (SELECT v.id FROM writing_expression_variants v JOIN writing_expression_items i ON i.id = v.item_id WHERE i.set_id = v_set2 AND v.variant_ref = 'E1-V1'));
  PERFORM writing_expression_admin_recommend('LEARNABLE', (SELECT id FROM writing_expression_learnables WHERE set_id = v_set2 AND learnable_ref = 'L1'));
  PERFORM writing_expression_admin_recommend('LEARNABLE', (SELECT id FROM writing_expression_learnables WHERE set_id = v_set2 AND learnable_ref = 'L2'));
  PERFORM writing_expression_admin_publish(v_set2, NULL);
  PERFORM pg_temp.ok('發布新的一份 → 舊的自動封存，仍只有一份已發布',
    (SELECT status FROM writing_expression_sets WHERE id = v_set) = 'ARCHIVED'
    AND (SELECT count(*) FROM writing_expression_sets WHERE essay_id = v_essay AND status = 'PUBLISHED') = 1);
END
$test$;
