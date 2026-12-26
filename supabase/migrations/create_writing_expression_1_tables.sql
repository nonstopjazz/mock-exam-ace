-- =====================================================
-- Writing Expression Upgrade（作文進階表達法）1／2：資料表
--
-- 🔴 執行前必須取得網站擁有者批准。gsat-staging 已不再維護（2026-12-26 改為本機驗收＋正式站白名單測試）。
--    本機驗收：scripts/writing-coach-local-acceptance.ts；正式站步驟與回滾：docs/ai-teaching/M1_PRODUCTION_CANARY_RUNBOOK.md
--
-- 🛑 M0 原型、M1 修訂：【本機驗收已通過；正式執行須經擁有者批准】。只在本機 PostgreSQL 測過
--    （supabase/tests/run-expression-upgrade.sh）。規格見
--    docs/ai-teaching/03_WRITING_COACH_SPEC.md、04_WRITING_EXPRESSION_BANK.md、M1_FINAL_REPORT.md。
--
-- M1 修訂（這份 SQL 從未在任何環境執行過，所以直接改寫，不另開 ALTER）：
--   • learnables：example_en → reusable_pattern / pattern_explanation_zh / usage_constraints / transfer_examples
--   • variants：每則自己的品質旗標 flags，以及「需要老師確認事實」的欄位
--     （原文沒有的專有名詞等。老師寫理由確認前，不能挑選、推薦、發布）
--   • 新表 writing_expression_recommendations：老師推薦（必學／推薦，3–10 項才能發布）
--   • 新表 writing_expression_reviews：選配 AI Reviewer 的結果（只有老師看得到）
--
-- 與既有作文批改的關係
-- --------------------
-- 完全獨立的新表，不改任何既有物件。既有的 writing_analyses 在 COMPLETED 之後
-- 被觸發器凍結，而且學生「立即」看得到 AI 報告；進階表達法則需要
-- 「AI 草稿 → 老師編輯／挑選 → 發布」的流程，所以必須自己的表。
--
--   writing_expression_sets         一次生成（含來源資訊與 AI 原始輸出，原始輸出不可改）
--   writing_expression_items        原句（5–10 處）
--   writing_expression_variants     每處 2–4 種改寫（通常 3 種），老師可編輯、刪除、新增、挑選
--   writing_expression_learnables   可獨立學習的單字／片語／搭配詞／句型
--   writing_expression_bank_items   學生的個人寫作表達筆記（收藏時凍結一份快照）
--   writing_expression_bank_events  筆記的事件紀錄（收藏、練習、運用判斷），只能新增
--   writing_expression_recommendations  M1：老師推薦的學習清單
--   writing_expression_reviews          M1：選配 AI Reviewer 結果（教師參考，非客觀評分）
--
-- 安全模型：比照 writing_teacher_feedback ——
--   所有表對 anon / authenticated / service_role 都沒有 grant，RLS 啟用且沒有政策，
--   唯一的存取路徑是 create_writing_expression_2_rpcs.sql 的 SECURITY DEFINER 函式。
--
-- 回滾：create_writing_expression_1_tables.rollback.sql
-- =====================================================

BEGIN;
-- 新表的外鍵會短暫鎖住 writing_submissions／writing_texts／auth.users：等不到鎖就放棄，不讓登入與交作文排隊
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                  WHERE n.nspname = 'public' AND p.proname = 'is_admin') THEN
    RAISE EXCEPTION 'writing_expression_* 需要 public.is_admin()';
  END IF;
  IF to_regclass('public.writing_submissions') IS NULL OR to_regclass('public.writing_texts') IS NULL THEN
    RAISE EXCEPTION 'writing_expression_* 需要 writing_submissions 與 writing_texts';
  END IF;
END;
$$;


-- ─────────────────────────────────────────────────────
-- 一次生成
-- ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS writing_expression_sets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  -- 來源資訊（需求 12）。全部在建立時寫入，之後不可改。
  essay_id   UUID NOT NULL REFERENCES writing_submissions(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  text_id    UUID NOT NULL REFERENCES writing_texts(id) ON DELETE CASCADE,
  provider   TEXT NOT NULL DEFAULT 'deepseek',
  model      TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  schema_version TEXT NOT NULL,
  -- sha256(prompt 版本 + 模型 + 作文內容 + …)。重複生成防護與快取的鍵。
  input_hash TEXT NOT NULL CHECK (input_hash ~ '^[0-9a-f]{64}$'),
  generated_at TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL CHECK (attempts BETWEEN 1 AND 5),

  -- AI 原始輸出（已通過 TS 驗證）。永遠不改：老師的編輯寫在 items / variants。
  ai_output JSONB NOT NULL,
  -- 驗證通過但值得老師留意的事（可能捏造的專有名詞等）
  quality_flags JSONB NOT NULL DEFAULT '[]'::jsonb,

  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'PUBLISHED', 'ARCHIVED')),
  teacher_note TEXT,
  published_at TIMESTAMPTZ,
  published_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,

  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT writing_expression_sets_dedupe UNIQUE (essay_id, input_hash),
  -- 已發布 ⇔ 有發布時間。發布者可以是空值：發布的老師帳號被刪除時，外鍵會把它改成空值，
  -- 教材本身保持已發布（學生的學習不因老師帳號異動而中斷）
  CONSTRAINT writing_expression_sets_published_consistent CHECK (
    (status = 'PUBLISHED') = (published_at IS NOT NULL)
    OR status = 'ARCHIVED'
  ),
  CONSTRAINT writing_expression_sets_publisher_needs_time CHECK (published_by IS NULL OR published_at IS NOT NULL)
);

-- 一篇作文同時只能有一份已發布的教材
CREATE UNIQUE INDEX IF NOT EXISTS writing_expression_sets_one_published
  ON writing_expression_sets(essay_id) WHERE status = 'PUBLISHED';
CREATE INDEX IF NOT EXISTS writing_expression_sets_student_idx
  ON writing_expression_sets(student_id, created_at DESC);

CREATE OR REPLACE FUNCTION writing_expression_sets_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.essay_id IS DISTINCT FROM OLD.essay_id
     OR NEW.student_id IS DISTINCT FROM OLD.student_id
     OR NEW.text_id IS DISTINCT FROM OLD.text_id
     OR NEW.provider IS DISTINCT FROM OLD.provider
     OR NEW.model IS DISTINCT FROM OLD.model
     OR NEW.prompt_version IS DISTINCT FROM OLD.prompt_version
     OR NEW.schema_version IS DISTINCT FROM OLD.schema_version
     OR NEW.input_hash IS DISTINCT FROM OLD.input_hash
     OR NEW.generated_at IS DISTINCT FROM OLD.generated_at
     OR NEW.ai_output IS DISTINCT FROM OLD.ai_output
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'writing_expression_sets 的來源資訊與 AI 原始輸出不可修改' USING ERRCODE = '42501';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS writing_expression_sets_guard_trigger ON writing_expression_sets;
CREATE TRIGGER writing_expression_sets_guard_trigger
  BEFORE UPDATE ON writing_expression_sets
  FOR EACH ROW EXECUTE FUNCTION writing_expression_sets_guard();


-- ─────────────────────────────────────────────────────
-- 原句
-- ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS writing_expression_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  set_id UUID NOT NULL REFERENCES writing_expression_sets(id) ON DELETE CASCADE,
  item_ref TEXT NOT NULL CHECK (item_ref ~ '^E[0-9]+$'),
  position INTEGER NOT NULL CHECK (position >= 0),
  -- 逐字出自作文（由 TS 驗證器保證；這裡不可改）
  source_quote TEXT NOT NULL CHECK (length(btrim(source_quote)) > 0),
  why_selected_zh TEXT NOT NULL,
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  UNIQUE (set_id, item_ref)
);


-- ─────────────────────────────────────────────────────
-- 改寫
-- ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS writing_expression_variants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id UUID NOT NULL REFERENCES writing_expression_items(id) ON DELETE CASCADE,
  variant_ref TEXT NOT NULL,
  position INTEGER NOT NULL CHECK (position >= 0),

  -- AI：來自生成；TEACHER：老師自己新增的
  origin TEXT NOT NULL CHECK (origin IN ('AI', 'TEACHER')),
  -- AI 產生時的原樣。老師改過之後仍可比對「AI 原本怎麼寫」。TEACHER 新增的為 NULL
  ai_snapshot JSONB,

  rewrite_en TEXT NOT NULL CHECK (length(btrim(rewrite_en)) > 0),
  translation_zh TEXT NOT NULL,
  teaching_point_zh TEXT NOT NULL,
  upgrade_type TEXT NOT NULL CHECK (upgrade_type IN
    ('LEXICAL','COLLOCATION','STRUCTURAL','RHETORICAL','IDEA_DEVELOPMENT','CONCISION','COHERENCE')),
  level TEXT NOT NULL CHECK (level IN ('A2','B1','B2','C1')),
  usage_context_zh TEXT NOT NULL,
  preserves_meaning BOOLEAN NOT NULL,
  extends_idea BOOLEAN NOT NULL,
  meaning_change_note_zh TEXT,

  -- 老師挑選要給學生的
  is_selected BOOLEAN NOT NULL DEFAULT false,
  is_deleted  BOOLEAN NOT NULL DEFAULT false,
  edited_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  edited_at TIMESTAMPTZ,

  -- M1：這一則的品質旗標（TS 驗證器產生；只有老師看得到）
  flags JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(flags) = 'array'),
  -- M1：有擋發布的旗標 → 老師確認前不能挑選。確認時一定要寫理由
  fact_check_required BOOLEAN NOT NULL DEFAULT false,
  fact_check_cleared_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  fact_check_cleared_at TIMESTAMPTZ,
  fact_check_note TEXT,

  UNIQUE (item_id, variant_ref),
  -- 確認者可以是空值（老師帳號被刪除）；確認的時間與理由一定保留
  CHECK (fact_check_cleared_by IS NULL OR fact_check_cleared_at IS NOT NULL),
  CHECK (fact_check_cleared_at IS NULL OR length(btrim(coalesce(fact_check_note, ''))) > 0),
  CHECK (NOT (is_selected AND fact_check_required AND fact_check_cleared_at IS NULL)),
  CHECK ((origin = 'AI') = (ai_snapshot IS NOT NULL)),
  CHECK (NOT (is_selected AND is_deleted)),
  CHECK (upgrade_type <> 'IDEA_DEVELOPMENT' OR extends_idea),
  CHECK (NOT (extends_idea AND preserves_meaning)),
  CHECK (preserves_meaning OR length(btrim(coalesce(meaning_change_note_zh, ''))) > 0)
);

CREATE INDEX IF NOT EXISTS writing_expression_variants_item_idx ON writing_expression_variants(item_id);


-- ─────────────────────────────────────────────────────
-- 可獨立學習的單位
-- ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS writing_expression_learnables (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  set_id UUID NOT NULL REFERENCES writing_expression_sets(id) ON DELETE CASCADE,
  learnable_ref TEXT NOT NULL CHECK (learnable_ref ~ '^L[0-9]+$'),
  position INTEGER NOT NULL CHECK (position >= 0),
  kind TEXT NOT NULL CHECK (kind IN ('WORD','PHRASE','COLLOCATION','PATTERN','EXPRESSION')),
  text_en TEXT NOT NULL CHECK (length(btrim(text_en)) > 0),
  meaning_zh TEXT NOT NULL,
  -- M1：可遷移的學習單位
  reusable_pattern TEXT NOT NULL CHECK (length(btrim(reusable_pattern)) > 0),
  pattern_explanation_zh TEXT NOT NULL CHECK (length(btrim(pattern_explanation_zh)) > 0),
  usage_constraints TEXT[] NOT NULL CHECK (cardinality(usage_constraints) BETWEEN 1 AND 3),
  -- [{topic_zh, example_en, translation_zh}]，2–3 句、不同題目（TS 驗證器保證內容）
  transfer_examples JSONB NOT NULL CHECK (jsonb_typeof(transfer_examples) = 'array'
                                          AND jsonb_array_length(transfer_examples) BETWEEN 2 AND 3),
  source_variant_refs TEXT[] NOT NULL CHECK (cardinality(source_variant_refs) > 0),
  is_selected BOOLEAN NOT NULL DEFAULT false,
  is_deleted  BOOLEAN NOT NULL DEFAULT false,
  UNIQUE (set_id, learnable_ref),
  CHECK (NOT (is_selected AND is_deleted))
);


-- ─────────────────────────────────────────────────────
-- M1：教師推薦（必學表達）
-- ─────────────────────────────────────────────────────
-- 推薦的對象一定是「已挑選、未刪除」的改寫或學習單位：取消挑選或刪除時，函式會一併刪掉推薦。
-- 老師改的說明與例句只存在這裡，AI 原始輸出（ai_output / ai_snapshot / learnables）不受影響。
CREATE TABLE IF NOT EXISTS writing_expression_recommendations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  set_id UUID NOT NULL REFERENCES writing_expression_sets(id) ON DELETE CASCADE,
  target_type TEXT NOT NULL CHECK (target_type IN ('VARIANT', 'LEARNABLE')),
  variant_id   UUID REFERENCES writing_expression_variants(id) ON DELETE CASCADE,
  learnable_id UUID REFERENCES writing_expression_learnables(id) ON DELETE CASCADE,
  priority TEXT NOT NULL DEFAULT 'RECOMMENDED' CHECK (priority IN ('MUST_LEARN', 'RECOMMENDED')),
  position INTEGER NOT NULL CHECK (position >= 0),
  explanation_zh TEXT NOT NULL CHECK (length(btrim(explanation_zh)) BETWEEN 1 AND 400),
  -- [{example_en, translation_zh}]，最多 3 句
  examples JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(examples) = 'array' AND jsonb_array_length(examples) <= 3),
  edited BOOLEAN NOT NULL DEFAULT false,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((target_type = 'VARIANT') = (variant_id IS NOT NULL AND learnable_id IS NULL)),
  CHECK ((target_type = 'LEARNABLE') = (learnable_id IS NOT NULL AND variant_id IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS writing_expression_recommendations_variant_uq
  ON writing_expression_recommendations(variant_id) WHERE variant_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS writing_expression_recommendations_learnable_uq
  ON writing_expression_recommendations(learnable_id) WHERE learnable_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS writing_expression_recommendations_set_idx
  ON writing_expression_recommendations(set_id, position);


-- ─────────────────────────────────────────────────────
-- M1：選配 AI Reviewer（老師按下才跑；只有老師看得到；分數僅供參考）
-- ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS writing_expression_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  set_id UUID NOT NULL REFERENCES writing_expression_sets(id) ON DELETE CASCADE,
  model TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  -- 通過 validateReview 的 ReviewOutput
  review JSONB NOT NULL CHECK (jsonb_typeof(review) = 'object'),
  requested_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS writing_expression_reviews_set_idx ON writing_expression_reviews(set_id, created_at DESC);


-- ─────────────────────────────────────────────────────
-- 個人寫作表達筆記
-- ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS writing_expression_bank_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  -- 追溯：哪一份教材、哪一篇作文、哪一句原句
  set_id UUID NOT NULL REFERENCES writing_expression_sets(id) ON DELETE CASCADE,
  source_essay_id UUID NOT NULL REFERENCES writing_submissions(id) ON DELETE CASCADE,
  source_quote TEXT NOT NULL,
  -- 收藏的是「單一表達」（variant）還是「句型／搭配詞」（learnable）
  target_type TEXT NOT NULL CHECK (target_type IN ('VARIANT', 'LEARNABLE')),
  variant_id   UUID REFERENCES writing_expression_variants(id) ON DELETE SET NULL,
  learnable_id UUID REFERENCES writing_expression_learnables(id) ON DELETE SET NULL,
  -- 收藏當下的內容快照。老師之後再改教材，學生筆記裡的那一則不會跟著變
  snapshot JSONB NOT NULL,
  -- 收藏時老師是否審核過（只能收藏已發布、已挑選的內容，所以目前一律 TEACHER_APPROVED）
  review_state TEXT NOT NULL DEFAULT 'TEACHER_APPROVED' CHECK (review_state IN ('TEACHER_APPROVED')),

  status TEXT NOT NULL DEFAULT 'SAVED' CHECK (status IN ('EXPOSED','SAVED','PRACTICED','APPLIED','MASTERED')),
  personal_note TEXT,
  saved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  CHECK ((target_type = 'VARIANT') = (learnable_id IS NULL)),
  CHECK (status = 'EXPOSED' OR saved_at IS NOT NULL)
);

CREATE UNIQUE INDEX IF NOT EXISTS writing_expression_bank_items_variant_uq
  ON writing_expression_bank_items(student_id, variant_id) WHERE variant_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS writing_expression_bank_items_learnable_uq
  ON writing_expression_bank_items(student_id, learnable_id) WHERE learnable_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS writing_expression_bank_items_student_idx
  ON writing_expression_bank_items(student_id, created_at DESC);

-- 事件紀錄：收藏、練習、運用判斷、狀態變化。只能新增。
CREATE TABLE IF NOT EXISTS writing_expression_bank_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  bank_item_id UUID NOT NULL REFERENCES writing_expression_bank_items(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL CHECK (event_type IN ('SAVED','NOTE_UPDATED','PRACTICED','REVIEWED','USAGE_JUDGED','STATUS_CHANGED')),
  -- USAGE_JUDGED：在哪一篇新作文、哪一句、哪一種運用、誰判斷的、理由。
  -- 這筆判斷（payload 可能含那篇作文的句子）屬於那篇作文的資料：作文被刪除時一起刪除，
  -- 不留下指向已刪除作文的內容。筆記本身與其他事件保留。
  essay_id UUID REFERENCES writing_submissions(id) ON DELETE CASCADE,
  usage_kind TEXT CHECK (usage_kind IN ('USED_INCORRECTLY','USED_WITH_PROMPT','USED_AUTONOMOUSLY')),
  judged_by TEXT CHECK (judged_by IN ('AI','TEACHER')),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  actor_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((event_type = 'USAGE_JUDGED') = (usage_kind IS NOT NULL AND judged_by IS NOT NULL AND essay_id IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS writing_expression_bank_events_item_idx
  ON writing_expression_bank_events(bank_item_id, created_at);

-- 只能新增。不可修改、不可刪除、不可 TRUNCATE——只有下面三種「外鍵連帶」的合法情況例外，
-- 而且每一種都先確認被參照的那一列【已經不存在】，所以不能拿來直接竄改或刪除事件：
--   1. 所屬的筆記被刪除（學生帳號刪除、原作文或作文內容刪除）→ 事件跟著刪除
--   2. 運用判斷所指的作文被刪除 → 那一筆判斷跟著刪除
--   3. 操作者帳號被刪除 → 只把 actor_id 改成空值，其他欄位一個都不能變
-- SECURITY DEFINER：外鍵連帶時由哪個角色觸發都一樣能確認被參照的列是否還在。
CREATE OR REPLACE FUNCTION writing_expression_bank_events_append_only()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF NOT EXISTS (SELECT 1 FROM public.writing_expression_bank_items b WHERE b.id = OLD.bank_item_id)
       OR (OLD.essay_id IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM public.writing_submissions s WHERE s.id = OLD.essay_id)) THEN
      RETURN OLD;
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    IF OLD.actor_id IS NOT NULL AND NEW.actor_id IS NULL
       AND NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = OLD.actor_id)
       AND (NEW.id, NEW.bank_item_id, NEW.event_type, NEW.essay_id, NEW.usage_kind, NEW.judged_by, NEW.payload, NEW.created_at)
           IS NOT DISTINCT FROM
           (OLD.id, OLD.bank_item_id, OLD.event_type, OLD.essay_id, OLD.usage_kind, OLD.judged_by, OLD.payload, OLD.created_at) THEN
      RETURN NEW;
    END IF;
  END IF;
  RAISE EXCEPTION 'writing_expression_bank_events 只能新增，不可修改或刪除' USING ERRCODE = '42501';
END;
$$;

DROP TRIGGER IF EXISTS writing_expression_bank_events_append_only_trigger ON writing_expression_bank_events;
CREATE TRIGGER writing_expression_bank_events_append_only_trigger
  BEFORE UPDATE OR DELETE ON writing_expression_bank_events
  FOR EACH ROW EXECUTE FUNCTION writing_expression_bank_events_append_only();

-- 列層級觸發器擋不到 TRUNCATE，另外用陳述層級觸發器擋
DROP TRIGGER IF EXISTS writing_expression_bank_events_no_truncate_trigger ON writing_expression_bank_events;
CREATE TRIGGER writing_expression_bank_events_no_truncate_trigger
  BEFORE TRUNCATE ON writing_expression_bank_events
  FOR EACH STATEMENT EXECUTE FUNCTION writing_expression_bank_events_append_only();


-- ─────────────────────────────────────────────────────
-- 權限：誰都不給，全部走 SECURITY DEFINER 函式
-- ─────────────────────────────────────────────────────
ALTER TABLE writing_expression_sets          ENABLE ROW LEVEL SECURITY;
ALTER TABLE writing_expression_items         ENABLE ROW LEVEL SECURITY;
ALTER TABLE writing_expression_variants      ENABLE ROW LEVEL SECURITY;
ALTER TABLE writing_expression_learnables    ENABLE ROW LEVEL SECURITY;
ALTER TABLE writing_expression_bank_items    ENABLE ROW LEVEL SECURITY;
ALTER TABLE writing_expression_bank_events   ENABLE ROW LEVEL SECURITY;
ALTER TABLE writing_expression_recommendations ENABLE ROW LEVEL SECURITY;
ALTER TABLE writing_expression_reviews       ENABLE ROW LEVEL SECURITY;

-- Supabase 的 ALTER DEFAULT PRIVILEGES 會明確授權給這三個角色，必須點名收回
REVOKE ALL ON TABLE writing_expression_sets, writing_expression_items, writing_expression_variants,
                    writing_expression_learnables, writing_expression_bank_items, writing_expression_bank_events,
                    writing_expression_recommendations, writing_expression_reviews
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION writing_expression_sets_guard() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION writing_expression_bank_events_append_only() FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
