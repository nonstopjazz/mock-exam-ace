-- =====================================================
-- 寫作教練：回滾前保全資料（不是 migration）
--
-- 用途：要執行 create_writing_expression_*.rollback.sql（DROP TABLE）之前，
--       先把 8 張表完整複製到獨立的 schema `writing_expression_backup`。
--       之後可以用 writing_expression_restore.sql 放回去。
--
-- 🛑 只新增 writing_expression_backup schema 與裡面的表，不改任何既有物件。
-- 🛑 備份表不給 anon / authenticated 任何權限，前端與 PostgREST 都讀不到。
-- 🛑 已經有備份時直接停止，不覆蓋舊備份（要再備份，先確認舊的可以刪掉，再手動 DROP SCHEMA）。
--
-- 執行方式：Supabase SQL Editor 整份貼上執行。單一交易，失敗就全部不做。
-- =====================================================
BEGIN;

DO $$
BEGIN
  IF to_regclass('public.writing_expression_sets') IS NULL THEN
    RAISE EXCEPTION '找不到 writing_expression_sets：寫作教練的表還沒建立，或已經回滾';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'writing_expression_backup') THEN
    RAISE EXCEPTION '已經有 writing_expression_backup：為了不覆蓋舊備份，已停止。確認舊備份可以刪除後再 DROP SCHEMA writing_expression_backup CASCADE';
  END IF;
END;
$$;

CREATE SCHEMA writing_expression_backup;
REVOKE ALL ON SCHEMA writing_expression_backup FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON SCHEMA writing_expression_backup FROM anon, authenticated';
  END IF;
END;
$$;

CREATE TABLE writing_expression_backup.sets            AS TABLE public.writing_expression_sets;
CREATE TABLE writing_expression_backup.items           AS TABLE public.writing_expression_items;
CREATE TABLE writing_expression_backup.variants        AS TABLE public.writing_expression_variants;
CREATE TABLE writing_expression_backup.learnables      AS TABLE public.writing_expression_learnables;
CREATE TABLE writing_expression_backup.recommendations AS TABLE public.writing_expression_recommendations;
CREATE TABLE writing_expression_backup.reviews         AS TABLE public.writing_expression_reviews;
CREATE TABLE writing_expression_backup.bank_items      AS TABLE public.writing_expression_bank_items;
CREATE TABLE writing_expression_backup.bank_events     AS TABLE public.writing_expression_bank_events;

-- Supabase 的預設權限只作用在 public schema；這裡再保險一次
DO $$
DECLARE t TEXT;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'writing_expression_backup' LOOP
    EXECUTE format('REVOKE ALL ON writing_expression_backup.%I FROM PUBLIC', t);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
      EXECUTE format('REVOKE ALL ON writing_expression_backup.%I FROM anon, authenticated', t);
    END IF;
  END LOOP;
END;
$$;

-- 筆數核對：每一張都必須和原表一樣
DO $$
DECLARE t TEXT; a BIGINT; b BIGINT;
BEGIN
  FOREACH t IN ARRAY ARRAY['sets','items','variants','learnables','recommendations','reviews','bank_items','bank_events'] LOOP
    EXECUTE format('SELECT count(*) FROM public.%I', 'writing_expression_' || t) INTO a;
    EXECUTE format('SELECT count(*) FROM writing_expression_backup.%I', t) INTO b;
    IF a <> b THEN RAISE EXCEPTION '備份筆數不符：% 原表 % 筆、備份 % 筆', t, a, b; END IF;
    RAISE NOTICE '已備份 %：% 筆', t, b;
  END LOOP;
END;
$$;

COMMIT;
