-- =====================================================
-- 寫作教練 M2：老師在網頁上替真實作文產生進階表達
--
--   writing_expression_generation_log   每一次生成工作一列（用量紀錄＋防重複＋額度）
--   writing_expression_quota()          額度上限（要調整就改這支函式）
--   writing_expression_gen_reserve()    伺服器端以老師身分呼叫：檢查一切 → 預扣一次 DeepSeek 呼叫
--   writing_expression_gen_finish()     伺服器端：記錄結果
--   writing_expression_admin_essay_status() 老師：某篇作文的教材版本、生成狀態、今日額度
--   writing_expression_admin_get_set()  老師：讀某一個版本（重新產生後新舊版本並存）
--   writing_expression_admin_usage()    老師：DeepSeek 用量紀錄
--
-- 🛑 純新增：一張新表、七支新函式。不修改、不取代任何既有物件。
--    既有 AI 作文批改的額度（writing_daily_analysis_cap / writing_analyses）完全不受影響：
--    這裡的用量只算寫作教練自己的呼叫，兩邊各算各的。
--
-- 為什麼額度在資料庫裡算
--   「每日 10 篇、20 次、每篇 2 次」要在兩個請求同時進來時也成立。
--   reserve 在交易裡用 advisory lock 排隊，先檢查再預扣，不可能兩個請求都看到「還剩 1 次」。
--   預扣發生在呼叫 DeepSeek【之前】：呼叫失敗、逾時也算一次（錢可能已經花了），寧可保守。
--
-- 為什麼不會覆蓋老師審核過的版本
--   重新產生會建立【新的一份草稿】（新的 input_hash），舊版本一個字都不動。
--   已發布的版本繼續給學生看，直到老師明確發布新版本（既有的 admin_publish 會把舊的封存）。
--
-- 依賴：create_writing_expression_1_tables.sql、create_writing_expression_2_rpcs.sql
-- 回滾：create_writing_expression_3_generation.rollback.sql
-- =====================================================

DO $$
BEGIN
  IF to_regclass('public.writing_expression_sets') IS NULL
     OR to_regprocedure('public.writing_expression_record_generation(jsonb)') IS NULL THEN
    RAISE EXCEPTION '需要先套用 create_writing_expression_1_tables.sql 與 create_writing_expression_2_rpcs.sql';
  END IF;
END;
$$;


-- ─────────────────────────────────────────────────────
-- 生成紀錄
-- ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS writing_expression_generation_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  essay_id     UUID NOT NULL REFERENCES writing_submissions(id) ON DELETE CASCADE,
  student_id   UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  requested_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  kind   TEXT NOT NULL CHECK (kind IN ('GENERATE', 'REGENERATE')),
  --   RUNNING      某一次請求正在呼叫 DeepSeek
  --   NEEDS_RETRY  第一次沒通過驗證（或可重試的錯誤），等前端自動送出第二次請求
  --   SUCCEEDED    已落地成一份草稿教材（set_id）
  --   FAILED       終局失敗（error 說明原因）
  status TEXT NOT NULL DEFAULT 'RUNNING' CHECK (status IN ('RUNNING', 'NEEDS_RETRY', 'SUCCEEDED', 'FAILED')),
  -- 已預扣的 DeepSeek 呼叫次數（每篇每日最多 2 次，額度以這個欄位計算）
  calls INTEGER NOT NULL DEFAULT 0 CHECK (calls BETWEEN 0 AND 5),
  -- 台灣時間的日期：額度的「今天」
  usage_day DATE NOT NULL DEFAULT ((now() AT TIME ZONE 'Asia/Taipei')::date),
  set_id UUID REFERENCES writing_expression_sets(id) ON DELETE SET NULL,
  error TEXT,
  -- 第一次驗證失敗時，第二次修正需要的上下文（模型上一次的輸出與缺漏清單）。
  -- 工作結束就清空，不長期保存。
  retry_context JSONB,
  prompt_tokens     INTEGER NOT NULL DEFAULT 0,
  completion_tokens INTEGER NOT NULL DEFAULT 0,
  prompt_version TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS writing_expression_generation_log_day_idx
  ON writing_expression_generation_log(usage_day);
CREATE INDEX IF NOT EXISTS writing_expression_generation_log_essay_idx
  ON writing_expression_generation_log(essay_id, created_at DESC);
-- 同一篇作文同時只能有一個進行中的工作（RUNNING 或等待第二次）
CREATE UNIQUE INDEX IF NOT EXISTS writing_expression_generation_log_one_active
  ON writing_expression_generation_log(essay_id) WHERE status IN ('RUNNING', 'NEEDS_RETRY');

-- 與其他寫作教練資料表相同：開 RLS、不給任何 policy、不給任何 grant。
-- 只能透過下面的 SECURITY DEFINER 函式存取。
ALTER TABLE writing_expression_generation_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON writing_expression_generation_log FROM PUBLIC, anon, authenticated;


-- ─────────────────────────────────────────────────────
-- 額度
-- ─────────────────────────────────────────────────────
/**
 * 每日額度（台灣時間）。要調整就 CREATE OR REPLACE 這支函式，不接受呼叫端傳入。
 *   daily_essays     每日最多幾篇作文
 *   daily_calls      每日最多幾次 DeepSeek 呼叫
 *   per_essay_calls  每篇作文每日最多幾次呼叫（一次生成＝原始＋必要時一次修正）
 * 三個數字都設成 0 就等於停用生成（既有教材照常可以審核與發布）。
 */
CREATE OR REPLACE FUNCTION writing_expression_quota()
RETURNS JSONB
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$ SELECT '{"daily_essays": 10, "daily_calls": 20, "per_essay_calls": 2}'::jsonb; $$;

REVOKE ALL ON FUNCTION writing_expression_quota() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION writing_expression_quota() TO service_role;

/** 今天（台灣時間）的用量。內部使用。 */
CREATE OR REPLACE FUNCTION writing_expression_usage_today()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'day', (now() AT TIME ZONE 'Asia/Taipei')::date,
    'essays', count(DISTINCT g.essay_id) FILTER (WHERE g.calls > 0),
    'calls', coalesce(sum(g.calls), 0),
    'limits', public.writing_expression_quota())
    FROM public.writing_expression_generation_log g
   WHERE g.usage_day = (now() AT TIME ZONE 'Asia/Taipei')::date;
$$;

REVOKE ALL ON FUNCTION writing_expression_usage_today() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION writing_expression_usage_today() TO service_role;


-- ─────────────────────────────────────────────────────
-- 伺服器端：預扣（呼叫 DeepSeek 之前）
-- ─────────────────────────────────────────────────────
/**
 * 由 /api/analyze-writing（mode "expression"）在確認呼叫者是管理員之後、呼叫 DeepSeek 之前執行。
 * 用【呼叫者身分】執行（與 writing_enqueue_analysis_batch 相同）：資料庫的 is_admin() 再擋一次，
 * 應用層擋下來不算數，兩層都要成立。requested_by 取 auth.uid()，不相信呼叫端。
 * 管理員直接呼叫它只會預扣自己的額度，拿不到任何 AI 輸出；結果只能由 service_role 寫入（gen_finish）。
 *
 * p_kind      'GENERATE'（第一次）或 'REGENERATE'（老師確認重新產生）
 * p_job_id    NULL＝開始新工作；給值＝接續一個 NEEDS_RETRY 的工作（第二次呼叫）
 *
 * 回傳 { ok: true, job_id, attempt, retry_context, student_id }
 *   或 { ok: false, code, message, ... }  ——code 讓前端顯示對應的狀態，不是例外。
 *   code：NOT_FOUND / NOT_SUBMITTED / NO_TEXT / EXISTS / NOTHING_TO_REGENERATE / IN_PROGRESS /
 *         QUOTA_ESSAYS / QUOTA_CALLS / QUOTA_PER_ESSAY / JOB_INVALID
 */
CREATE OR REPLACE FUNCTION writing_expression_gen_reserve(
  p_essay_id UUID,
  p_kind TEXT,
  p_job_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_sub     RECORD;
  v_job     RECORD;
  v_q       JSONB := public.writing_expression_quota();
  v_day     DATE := (now() AT TIME ZONE 'Asia/Taipei')::date;
  v_calls   INTEGER;
  v_essays  INTEGER;
  v_mine    INTEGER;
  v_id      UUID;
  v_attempt INTEGER;
  v_uid UUID := auth.uid();
BEGIN
  IF coalesce(public.is_admin(), false) IS NOT TRUE OR v_uid IS NULL THEN
    RAISE EXCEPTION '只有管理員可以產生進階表達' USING ERRCODE = '42501';
  END IF;
  IF p_kind NOT IN ('GENERATE', 'REGENERATE') THEN
    RAISE EXCEPTION 'p_kind 必須是 GENERATE 或 REGENERATE' USING ERRCODE = '22023';
  END IF;

  -- 所有預扣排隊執行：額度檢查與預扣之間不可能插進另一個請求
  PERFORM pg_advisory_xact_lock(hashtext('writing_expression_gen_reserve'));

  SELECT s.id, s.student_id, s.status INTO v_sub FROM public.writing_submissions s WHERE s.id = p_essay_id;
  IF v_sub.id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '找不到這篇作文');
  END IF;
  IF v_sub.status <> 'SUBMITTED' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_SUBMITTED', 'message', '學生還沒有送出這篇作文');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = v_sub.student_id) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '找不到這篇作文的學生帳號');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.writing_texts t WHERE t.essay_id = p_essay_id AND length(btrim(t.content)) > 0) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NO_TEXT', 'message', '這篇作文還沒有文字內容（照片作文需要先完成文字辨識）');
  END IF;

  -- 逾時殘留：RUNNING 超過 3 分鐘＝那一次請求已經不在了（函式上限 60 秒）
  UPDATE public.writing_expression_generation_log
     SET status = 'FAILED', error = '上一次產生沒有正常結束（逾時）', retry_context = NULL,
         updated_at = now(), finished_at = now()
   WHERE essay_id = p_essay_id AND status = 'RUNNING' AND updated_at < now() - interval '3 minutes';
  -- 等第二次的工作放太久（超過 30 分鐘，例如老師關掉頁面）：結束它，可以重新開始
  UPDATE public.writing_expression_generation_log
     SET status = 'FAILED', error = '第一次產生沒有通過檢查，而且沒有接續完成', retry_context = NULL,
         updated_at = now(), finished_at = now()
   WHERE essay_id = p_essay_id AND status = 'NEEDS_RETRY' AND updated_at < now() - interval '30 minutes';

  IF p_job_id IS NULL THEN
    IF EXISTS (SELECT 1 FROM public.writing_expression_generation_log g
                WHERE g.essay_id = p_essay_id AND g.status IN ('RUNNING', 'NEEDS_RETRY')) THEN
      RETURN jsonb_build_object('ok', false, 'code', 'IN_PROGRESS', 'message', '這篇作文正在產生進階表達，請稍候');
    END IF;
    IF p_kind = 'GENERATE' AND EXISTS (
         SELECT 1 FROM public.writing_expression_sets es WHERE es.essay_id = p_essay_id AND es.status <> 'ARCHIVED') THEN
      RETURN jsonb_build_object('ok', false, 'code', 'EXISTS', 'message', '這篇作文已經有進階表達，請直接查看');
    END IF;
    IF p_kind = 'REGENERATE' AND NOT EXISTS (
         SELECT 1 FROM public.writing_expression_sets es WHERE es.essay_id = p_essay_id) THEN
      RETURN jsonb_build_object('ok', false, 'code', 'NOTHING_TO_REGENERATE', 'message', '這篇作文還沒有進階表達，請使用「產生進階表達」');
    END IF;
  ELSE
    SELECT g.* INTO v_job FROM public.writing_expression_generation_log g WHERE g.id = p_job_id FOR UPDATE;
    IF v_job.id IS NULL OR v_job.essay_id <> p_essay_id OR v_job.status <> 'NEEDS_RETRY' THEN
      RETURN jsonb_build_object('ok', false, 'code', 'JOB_INVALID', 'message', '這次產生已經結束，請重新開始');
    END IF;
  END IF;

  -- 額度（台灣時間的今天）
  SELECT coalesce(sum(g.calls), 0),
         count(DISTINCT g.essay_id) FILTER (WHERE g.calls > 0),
         coalesce(sum(g.calls) FILTER (WHERE g.essay_id = p_essay_id), 0)
    INTO v_calls, v_essays, v_mine
    FROM public.writing_expression_generation_log g WHERE g.usage_day = v_day;

  IF v_mine + 1 > (v_q->>'per_essay_calls')::int THEN
    RETURN jsonb_build_object('ok', false, 'code', 'QUOTA_PER_ESSAY',
      'message', format('這篇作文今天已經用了 %s 次（每篇每日上限 %s 次），明天再試', v_mine, v_q->>'per_essay_calls'));
  END IF;
  IF v_calls + 1 > (v_q->>'daily_calls')::int THEN
    RETURN jsonb_build_object('ok', false, 'code', 'QUOTA_CALLS',
      'message', format('今天的 DeepSeek 呼叫已達上限（%s 次），明天再試', v_q->>'daily_calls'));
  END IF;
  IF v_mine = 0 AND v_essays + 1 > (v_q->>'daily_essays')::int THEN
    RETURN jsonb_build_object('ok', false, 'code', 'QUOTA_ESSAYS',
      'message', format('今天已經替 %s 篇作文產生過（每日上限 %s 篇），明天再試', v_essays, v_q->>'daily_essays'));
  END IF;

  IF p_job_id IS NULL THEN
    INSERT INTO public.writing_expression_generation_log (essay_id, student_id, requested_by, kind, status, calls, usage_day)
    VALUES (p_essay_id, v_sub.student_id, v_uid, p_kind, 'RUNNING', 1, v_day)
    RETURNING id INTO v_id;
    v_attempt := 1;
    RETURN jsonb_build_object('ok', true, 'job_id', v_id, 'attempt', v_attempt, 'retry_context', NULL,
                              'student_id', v_sub.student_id, 'kind', p_kind);
  END IF;

  -- 接續：第二次呼叫。跨日接續時，這一次算在今天（usage_day 不改，額度檢查已用今天的數字）
  IF v_job.calls >= (v_q->>'per_essay_calls')::int THEN
    RETURN jsonb_build_object('ok', false, 'code', 'QUOTA_PER_ESSAY', 'message', '這次產生已經用完可以呼叫的次數');
  END IF;
  UPDATE public.writing_expression_generation_log
     SET status = 'RUNNING', calls = calls + 1, updated_at = now()
   WHERE id = p_job_id
  RETURNING calls INTO v_attempt;
  RETURN jsonb_build_object('ok', true, 'job_id', p_job_id, 'attempt', v_attempt, 'retry_context', v_job.retry_context,
                            'student_id', v_sub.student_id, 'kind', v_job.kind);
END;
$$;

REVOKE ALL ON FUNCTION writing_expression_gen_reserve(UUID, TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION writing_expression_gen_reserve(UUID, TEXT, UUID) TO authenticated;


-- ─────────────────────────────────────────────────────
-- 伺服器端：記錄結果
-- ─────────────────────────────────────────────────────
/**
 * p_status        'SUCCEEDED' / 'NEEDS_RETRY' / 'FAILED'
 * p_set_id        SUCCEEDED 時必填：落地的教材
 * p_retry_context NEEDS_RETRY 時給第二次用；其他狀態一律清空
 */
CREATE OR REPLACE FUNCTION writing_expression_gen_finish(
  p_job_id UUID,
  p_status TEXT,
  p_set_id UUID DEFAULT NULL,
  p_error TEXT DEFAULT NULL,
  p_retry_context JSONB DEFAULT NULL,
  p_prompt_tokens INTEGER DEFAULT 0,
  p_completion_tokens INTEGER DEFAULT 0,
  p_prompt_version TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_essay UUID;
BEGIN
  IF p_status NOT IN ('SUCCEEDED', 'NEEDS_RETRY', 'FAILED') THEN
    RAISE EXCEPTION 'p_status 不正確' USING ERRCODE = '22023';
  END IF;
  SELECT g.essay_id INTO v_essay FROM public.writing_expression_generation_log g
   WHERE g.id = p_job_id AND g.status = 'RUNNING' FOR UPDATE;
  IF v_essay IS NULL THEN
    RAISE EXCEPTION '這個生成工作不在進行中' USING ERRCODE = '55000';
  END IF;
  IF p_status = 'SUCCEEDED' AND NOT EXISTS (
       SELECT 1 FROM public.writing_expression_sets es WHERE es.id = p_set_id AND es.essay_id = v_essay) THEN
    RAISE EXCEPTION 'set_id 不屬於這篇作文' USING ERRCODE = '22023';
  END IF;

  UPDATE public.writing_expression_generation_log
     SET status = p_status,
         set_id = CASE WHEN p_status = 'SUCCEEDED' THEN p_set_id ELSE NULL END,
         error = CASE WHEN p_status = 'SUCCEEDED' THEN NULL ELSE left(p_error, 500) END,
         retry_context = CASE WHEN p_status = 'NEEDS_RETRY' THEN p_retry_context ELSE NULL END,
         prompt_tokens = prompt_tokens + greatest(coalesce(p_prompt_tokens, 0), 0),
         completion_tokens = completion_tokens + greatest(coalesce(p_completion_tokens, 0), 0),
         prompt_version = coalesce(p_prompt_version, prompt_version),
         updated_at = now(),
         finished_at = CASE WHEN p_status = 'NEEDS_RETRY' THEN NULL ELSE now() END
   WHERE id = p_job_id;
  RETURN jsonb_build_object('job_id', p_job_id, 'status', p_status);
END;
$$;

REVOKE ALL ON FUNCTION writing_expression_gen_finish(UUID, TEXT, UUID, TEXT, JSONB, INTEGER, INTEGER, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION writing_expression_gen_finish(UUID, TEXT, UUID, TEXT, JSONB, INTEGER, INTEGER, TEXT) TO service_role;


-- ─────────────────────────────────────────────────────
-- 老師：某篇作文的狀態（作文批改頁的按鈕用）
-- ─────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION writing_expression_admin_essay_status(p_essay_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF coalesce(public.is_admin(), false) IS NOT TRUE THEN
    RAISE EXCEPTION 'writing_expression_admin_essay_status：僅限管理員' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object(
    'essay_id', p_essay_id,
    'sets', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
          'set_id', es.id, 'status', es.status, 'created_at', es.created_at, 'published_at', es.published_at,
          'recommendations', (SELECT count(*) FROM public.writing_expression_recommendations r WHERE r.set_id = es.id))
        ORDER BY es.created_at DESC)
        FROM public.writing_expression_sets es WHERE es.essay_id = p_essay_id), '[]'::jsonb),
    'job', (
      SELECT jsonb_build_object('job_id', g.id, 'kind', g.kind, 'status', g.status, 'calls', g.calls,
                                'error', g.error, 'set_id', g.set_id, 'updated_at', g.updated_at,
                                'stale', g.status = 'RUNNING' AND g.updated_at < now() - interval '3 minutes')
        FROM public.writing_expression_generation_log g
       WHERE g.essay_id = p_essay_id ORDER BY g.created_at DESC LIMIT 1),
    'usage_today', public.writing_expression_usage_today());
END;
$$;

REVOKE ALL ON FUNCTION writing_expression_admin_essay_status(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION writing_expression_admin_essay_status(UUID) TO authenticated, service_role;


-- ─────────────────────────────────────────────────────
-- 老師：讀指定的版本（重新產生後，新草稿與已發布的舊版本並存）
-- ─────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION writing_expression_admin_get_set(p_set_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF coalesce(public.is_admin(), false) IS NOT TRUE THEN
    RAISE EXCEPTION 'writing_expression_admin_get_set：僅限管理員' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.writing_expression_sets es WHERE es.id = p_set_id) THEN
    RETURN NULL;
  END IF;
  RETURN public.writing_expression_set_json(p_set_id, false);
END;
$$;

REVOKE ALL ON FUNCTION writing_expression_admin_get_set(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION writing_expression_admin_get_set(UUID) TO authenticated, service_role;


-- ─────────────────────────────────────────────────────
-- 老師：用量紀錄
-- ─────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION writing_expression_admin_usage(p_days INTEGER DEFAULT 14)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_from DATE := (now() AT TIME ZONE 'Asia/Taipei')::date - (least(greatest(coalesce(p_days, 14), 1), 90) - 1);
BEGIN
  IF coalesce(public.is_admin(), false) IS NOT TRUE THEN
    RAISE EXCEPTION 'writing_expression_admin_usage：僅限管理員' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object(
    'today', public.writing_expression_usage_today(),
    'days', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
          'day', d.usage_day, 'essays', d.essays, 'calls', d.calls, 'succeeded', d.succeeded, 'failed', d.failed,
          'prompt_tokens', d.pt, 'completion_tokens', d.ct) ORDER BY d.usage_day DESC)
        FROM (SELECT g.usage_day,
                     count(DISTINCT g.essay_id) FILTER (WHERE g.calls > 0) AS essays,
                     sum(g.calls) AS calls,
                     count(*) FILTER (WHERE g.status = 'SUCCEEDED') AS succeeded,
                     count(*) FILTER (WHERE g.status = 'FAILED') AS failed,
                     sum(g.prompt_tokens) AS pt, sum(g.completion_tokens) AS ct
                FROM public.writing_expression_generation_log g
               WHERE g.usage_day >= v_from
               GROUP BY g.usage_day) d), '[]'::jsonb),
    'recent', coalesce((
      SELECT jsonb_agg(x ORDER BY x->>'created_at' DESC) FROM (
        SELECT jsonb_build_object(
            'job_id', g.id, 'essay_id', g.essay_id, 'essay_title', s.title, 'kind', g.kind, 'status', g.status,
            'calls', g.calls, 'prompt_tokens', g.prompt_tokens, 'completion_tokens', g.completion_tokens,
            'error', g.error, 'set_id', g.set_id, 'created_at', g.created_at, 'finished_at', g.finished_at) AS x
          FROM public.writing_expression_generation_log g
          JOIN public.writing_submissions s ON s.id = g.essay_id
         WHERE g.usage_day >= v_from
         ORDER BY g.created_at DESC
         LIMIT 50) q), '[]'::jsonb));
END;
$$;

REVOKE ALL ON FUNCTION writing_expression_admin_usage(INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION writing_expression_admin_usage(INTEGER) TO authenticated, service_role;
