-- =====================================================
-- 寫作教練：從保全備份放回資料（不是 migration）
--
-- 前提：
--   1. 先前執行過 writing_expression_preserve.sql（有 writing_expression_backup schema）
--   2. 已重新執行 create_writing_expression_1_tables.sql 與 _2_rpcs.sql（同一版本），而且表是空的
--
-- 🛑 只寫入 writing_expression_* 這 8 張表。不改既有作文批改的任何資料。
-- 🛑 表不是空的就停止，避免重複或混到新資料。
-- 🛑 原作文已被刪除的教材與筆記不會放回（外鍵會擋）：會先列出筆數並停止，由人決定。
-- 成功後備份 schema 保留不動；確認無誤後再手動 DROP SCHEMA writing_expression_backup CASCADE。
-- =====================================================
BEGIN;

DO $$
DECLARE t TEXT; n BIGINT; orphan BIGINT;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'writing_expression_backup') THEN
    RAISE EXCEPTION '找不到 writing_expression_backup：沒有可以放回的備份';
  END IF;
  IF to_regclass('public.writing_expression_sets') IS NULL THEN
    RAISE EXCEPTION '請先重新執行 create_writing_expression_1_tables.sql 與 _2_rpcs.sql';
  END IF;
  FOREACH t IN ARRAY ARRAY['sets','items','variants','learnables','recommendations','reviews','bank_items','bank_events'] LOOP
    EXECUTE format('SELECT count(*) FROM public.%I', 'writing_expression_' || t) INTO n;
    IF n > 0 THEN RAISE EXCEPTION '% 已經有 % 筆資料，為了避免混到新資料，已停止', 'writing_expression_' || t, n; END IF;
  END LOOP;
  SELECT count(*) INTO orphan FROM writing_expression_backup.sets s
   WHERE NOT EXISTS (SELECT 1 FROM public.writing_submissions w WHERE w.id = s.essay_id);
  orphan := orphan + (SELECT count(*) FROM writing_expression_backup.bank_items b
   WHERE NOT EXISTS (SELECT 1 FROM public.writing_submissions w WHERE w.id = b.source_essay_id));
  IF orphan > 0 THEN
    RAISE EXCEPTION '有 % 筆教材或筆記的原作文已被刪除，無法照原樣放回。請先決定如何處理', orphan;
  END IF;
END;
$$;

-- 觸發器（教材凍結、筆記事件只能新增）在放回歷史資料時暫停，放回後立刻恢復
ALTER TABLE public.writing_expression_sets DISABLE TRIGGER USER;
ALTER TABLE public.writing_expression_bank_events DISABLE TRIGGER USER;

INSERT INTO public.writing_expression_sets            SELECT * FROM writing_expression_backup.sets;
INSERT INTO public.writing_expression_items           SELECT * FROM writing_expression_backup.items;
INSERT INTO public.writing_expression_variants        SELECT * FROM writing_expression_backup.variants;
INSERT INTO public.writing_expression_learnables      SELECT * FROM writing_expression_backup.learnables;
INSERT INTO public.writing_expression_recommendations SELECT * FROM writing_expression_backup.recommendations;
INSERT INTO public.writing_expression_reviews         SELECT * FROM writing_expression_backup.reviews;
INSERT INTO public.writing_expression_bank_items      SELECT * FROM writing_expression_backup.bank_items;
INSERT INTO public.writing_expression_bank_events     OVERRIDING SYSTEM VALUE SELECT * FROM writing_expression_backup.bank_events;

-- bank_events.id 是自動編號：放回後把編號接到最大值之後，新事件才不會撞號
SELECT setval(pg_get_serial_sequence('public.writing_expression_bank_events', 'id'),
              coalesce((SELECT max(id) FROM public.writing_expression_bank_events), 0) + 1, false);

ALTER TABLE public.writing_expression_sets ENABLE TRIGGER USER;
ALTER TABLE public.writing_expression_bank_events ENABLE TRIGGER USER;

DO $$
DECLARE t TEXT; a BIGINT; b BIGINT;
BEGIN
  FOREACH t IN ARRAY ARRAY['sets','items','variants','learnables','recommendations','reviews','bank_items','bank_events'] LOOP
    EXECUTE format('SELECT count(*) FROM public.%I', 'writing_expression_' || t) INTO a;
    EXECUTE format('SELECT count(*) FROM writing_expression_backup.%I', t) INTO b;
    IF a <> b THEN RAISE EXCEPTION '放回筆數不符：% 備份 % 筆、放回 % 筆', t, b, a; END IF;
    RAISE NOTICE '已放回 %：% 筆', t, a;
  END LOOP;
END;
$$;

COMMIT;
