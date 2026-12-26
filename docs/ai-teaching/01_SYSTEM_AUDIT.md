# 01 — GSAT 既有系統技術盤點（AI Teaching M0 / Task A）

> 盤點日期：2026-12-26 · 分支：`claude/eloquent-franklin-tl13n6`（HEAD `fe334ab`）
> 盤點方式：**只讀程式碼**（`src/`、`api/`、`supabase/migrations/`、`supabase/tests/`、`docs/`）。
> 未連線任何資料庫、未呼叫任何外部 API、未讀取 `.env`。

## 0. 判讀前必讀的三個限制

1. **repo 裡有 migration ≠ production 已套用。** 本專案的 migration 檔名沒有時間戳，
   由人工在 Supabase SQL Editor 依序執行（標頭會寫 `🔴 先 gsat-staging 再 production` 或
   `🟢 只在 production 執行一次`）。只有 `docs/plans/writing-error-intelligence-phase1/0[5-8]-*-RECORD.md`
   等少數文件明確記錄了「已在 production 執行」。以下凡寫「已完成」，意指
   **程式碼與 schema 在 repo 中完整、前後端已接線、有 route 可進入**；production 實際套用狀態另行註明。
2. **`docs/CURRENT_PLATFORM_HANDOFF.md` 已明顯過時。** 它寫「Writing / LMS 尚未建立、應沿用 iLearn 的
   `essay_submissions`」，但 repo 之後已自建 `writing_*` 整套（見 §1–§4）。`docs/learn/speaking.md`
   也寫「AI 批改下一批」，但 `speaking_analyses` + Gemini worker 已存在（見 §11）。本文件以程式碼為準。
3. **資料庫與另一個正式 App（iLearn / LMS）共用同一個 Supabase 專案。** `public` 裡約 22 張表
   （`essay_submissions`、`assignments`、`student_tasks`、`notifications`、`user_lesson_progress`…）
   屬於 iLearn，本 repo **不讀不寫**。所有 GSAT 寫作物件刻意用 `writing_` 前綴以避開
   iLearn 同名物件（`supabase/migrations/create_writing_submissions.sql:9-21`）。

---

## 摘要表

| # | 項目 | 狀態 | 一句話依據 |
|---|---|---|---|
| 1 | 學生作文提交及歷史紀錄 | **已完成** | `writing_submissions` + append-only `writing_texts`；打字與拍照（Google Vision OCR）兩種提交；`/learn/student/writing*` 三頁；受 `writing_submission` 站台開關控制 |
| 2 | 教師批改介面 | **已完成** | `/admin/writing` 收件匣（多選批次、成本估算、檢閱完成）+ `/admin/writing/:essayId` 單篇頁（觸發 AI、選填講評、上一篇/下一篇） |
| 3 | AI 作文批改流程、Prompt、模型 | **已完成** | DeepSeek `deepseek-chat`；Stage 1 四支平行 pass + Stage 2 綜合層；Schema 驗證 + 修正重試；DB 佇列（租約、concurrency=1、每日上限 150）；prompt 內容指紋 |
| 4 | 批改結果儲存方式 | **已完成** | `writing_analyses`（版本化、trigger 凍結、學生無直接權限）+ 物化表 `writing_error_findings` + `writing_teacher_feedback` + `writing_teacher_reviews` |
| 5 | 學生/教師/家長/班級資料結構 | **部分完成** | 班級/名冊已有（`learn_classes`、`learn_class_members`）；「教師」= 單一寫死 email 的 `is_admin()`；**家長沒有任何上線中的資料結構**（`learn.guardian_links` 只存在於 docs SQL，schema 未對瀏覽器開放） |
| 6 | 學習紀錄及作業完成度 | **部分完成** | `learn_tasks` 系列（HOMEWORK / RECURRING、學生自述 vs 老師確認）+ 影片 `learn_lesson_progress`（實際觀看秒數）；**任務與作文/閱讀/字卡之間沒有自動完成連結** |
| 7 | 閱讀測驗及錯題紀錄 | **部分完成** | `reading_sessions` / `reading_attempts`（逐題、作答時間、改答次數）+ `reading_my_stats`；**沒有獨立的錯題本/錯題重練功能** |
| 8 | 字卡、收藏及 SRS | **部分完成** | 固定間隔 SRS（`vocabularyStore.ts` 與 DB 相容層 `lexical_compat_review_interval`）；「收藏」= 字卡包領取（`user_pack_claims`），**沒有逐字/逐句收藏** |
| 9 | 能力診斷相關機制 | **部分完成** | 寫作有完整的錯誤指紋（`writing_error_findings` + 學生/老師 RPC）與 23 skill / 29 高分特徵分析；**跨領域能力模型不存在**（`AbilitySnapshot.tsx` 明說無資料、家長頁全為 mock） |
| 10 | 通知、排程及 LINE 整合 | **部分完成（LINE：未完成）** | Web Push + 3 條 Vercel cron；**repo 中完全沒有 LINE 程式碼** |
| 11 | 口說系統 | **部分完成** | 題庫、錄音、上傳、Gemini 批改佇列、老師端批改頁皆有程式碼；預設對所有人關閉（`learn_feature_access`）；不寫入任何 skill mastery |

---

## 1. 學生作文提交及歷史紀錄 — **已完成**

### 資料表
| 表 | migration | 重點 |
|---|---|---|
| `writing_submissions` | `supabase/migrations/create_writing_submissions.sql:30` | `student_id → auth.users`、`title`、`essay_topic`、`essay_date`、`status ∈ {DRAFT, SUBMITTED}`、`submitted_at`；`submission_type` 後續放寬為 `text`/`image`（`require_essay_topic_2_image.sql`、`create_writing_images.sql`）。送出後由 trigger `writing_submissions_guard_immutable()`（`:76`）凍結。**刻意沒有分數欄位**（避免 AI 覆蓋老師欄位，見 `:24-28`）。 |
| `writing_texts` | `create_writing_texts.sql:37` | 正規作文文字，**append-only**（trigger `writing_texts_guard_append_only()` `:74`）；`provenance`（TYPED / OCR / OCR_CORRECTED）、`char_count` generated column、`word_count`（`add_writing_texts_word_count.sql`）。AI 引用位移以此為基準，所以永不就地修改。 |
| `writing_images` / `writing_ocr_runs` | `create_writing_images.sql:20`、`create_writing_ocr_runs.sql:23` | 拍照作文的頁面與 OCR 執行紀錄；Storage bucket 見 `create_writing_image_buckets.sql`。 |

### RPC / API
- 打字送出：`submit_writing_essay()`（`create_writing_texts.sql:130`），前端 `src/hooks/useEssays.ts:77`。
- 拍照：`create_writing_image_draft` / `register_writing_image` / `submit_writing_image_essay`（`create_writing_image_rpcs.sql:31/86/144`）；
  OCR 端點 `api/writing-images-process.ts`（Google Cloud Vision `DOCUMENT_TEXT_DETECTION`，`:65-67`，金鑰 `GOOGLE_VISION_API_KEY` `:325`），學生本人可呼叫。
- 草稿刪改：`api/writing-draft-edit.ts`（`src/hooks/learn/useDeleteEssayDraft.ts:24`）。
- 歷史列表：`writing_student_essay_cards()`（`create_writing_student_essay_cards.sql:70`，後由 `create_writing_score_20.sql:93`、`add_writing_texts_word_count.sql:49` 取代），前端 `src/hooks/learn/useEssayCards.ts:32`。只回傳學生可見子集（狀態、等第、分數），無 `student_id` 參數。

### 前端
- `src/App.tsx:178-180`：`/learn/student/writing`（`StudentWriting.tsx`）、`/new`（`EssayCompose.tsx`）、`/:essayId`（`EssayDetail.tsx`），
  三者都包在 `FeatureGate featureId="writing_submission"`（站台層開關）+ `ProtectedRoute` 內。
- 舊的 `/essay`（`src/pages/Essay.tsx`）是 **Mock 示範頁**（`:60-80`、`:299` 文字寫明 Mock），被 `PhaseGate requiredPhase={2}` 擋住，與新系統無關。

### 判斷依據
提交 → 不可變 → 列表 → 詳情的完整鏈都已接線；`supabase/tests/writing_phase1_test.sql`、`writing_phase1_production_verify.sql` 存在。
production 有真實資料（`06-PRODUCTION-ROLLOUT-RECORD.md` 記錄 2026-09-21 有 45 篇 COMPLETED 分析）。

---

## 2. 教師批改介面 — **已完成**（僅限單一管理員）

| 路由 | 檔案 | 功能 |
|---|---|---|
| `/admin/writing` | `src/pages/admin/WritingGrading.tsx`（725 行；路由 `src/App.tsx:225`） | 收件匣：時間/狀態篩選、多選批次排入 AI、成本估算確認框（`:144`、`:257`、`:714`）、錯誤 code badge、「繼續處理佇列」按鈕、標記檢閱完成；錯誤追蹤面板 `src/components/admin/writing/ErrorTrackingPanel.tsx` |
| `/admin/writing/:essayId` | `src/pages/admin/WritingGradingDetail.tsx`（321 行；`src/App.tsx:230`） | 看原文/照片、單篇觸發 AI（`useWritingGrading`）、看 AI 報告、選填講評（`TeacherFeedbackEditor.tsx`）、完成檢閱（`writing_set_teacher_reviewed` `:73`）、上一篇/下一篇（`useReviewQueueNav.ts`） |

Hooks：`src/hooks/learn/useWritingQueue.ts`（`writing_admin_queue`、`writing_queue_summary`、`writing_analysis_cost_estimate`、`/api/writing-queue-enqueue`）、
`useAdminWritingAnalysis.ts`（`writing_admin_analysis`）、`useTeacherFeedback.ts`、`useWritingPendingCount.ts`、`useErrorTracking.ts`。

DB 端：`writing_admin_queue()`（最新定義 `update_writing_admin_queue.sql:45` → `fix_writing_queue_order.sql:48` → `add_writing_queue_error_codes.sql:32`，含 `class_names`、`error_codes`、`worker_running`）、
`writing_admin_analysis()`（`add_writing_admin_analysis_score.sql:25`）、`writing_upsert_teacher_feedback()`（`create_writing_teacher_feedback.sql:115`）、`writing_set_teacher_reviewed()`（`create_writing_teacher_reviews.sql:99`）。

**重要產品決策（影響 M0）**：`WritingGradingDetail.tsx` 頁首註解與 `create_writing_teacher_feedback.sql:4-7`：
**AI 分析 COMPLETED 後學生立即看得到報告，老師講評不是發布關卡。** 目前系統中**不存在「AI 產出 → 老師審核 → 發布」的流程**。
「檢閱完成」（`writing_teacher_reviews`）只是老師工作流狀態，學生讀不到也不受其影響。

教師身分：所有 `/admin/*` 以 `RequireAdmin` 包住，DB 端一律 `coalesce(public.is_admin(), false)`。沒有多教師、沒有教師-學生歸屬。

---

## 3. 現有 AI 作文批改流程、Prompt 及模型 — **已完成**

### 3.1 模型與 Provider
- **DeepSeek**，endpoint `https://api.deepseek.com/chat/completions`，`DEFAULT_MODEL = "deepseek-chat"`（`api/_lib/deepseek.ts:19-21`）。
- 呼叫參數：`response_format: { type: "json_object" }`、`temperature 0.2`、`max_tokens` 預設 8000、綜合層 3000（`deepseek.ts:148-154`；`api/analyze-writing.ts:905`）。
- API key 只來自伺服器端 `process.env.DEEPSEEK_API_KEY`；錯誤訊息刻意不帶 provider 原文（`deepseek.ts:171`）。
- `writing_analyses.provider` 預設 `'deepseek'`、`model` 欄位寫入 `DEFAULT_MODEL`（`analyze-writing.ts` stage1 更新段 `~:394-416`）。
- （對照）OCR 用 Google Vision；口說用 Gemini（§11）。專案中**沒有** OpenAI / Anthropic SDK。

### 3.2 誰觸發 —— 只有老師
| 入口 | 檔案 | 身分 |
|---|---|---|
| 單篇「開始 AI 批改」 | `api/analyze-writing.ts:188`（`requireEssayAccess(req, essayId, { adminOnly: true })` `:201`）；前端 `src/hooks/learn/useWritingGrading.ts:35` | 登入管理員 JWT；DB 端 `writing_enqueue_analysis()` / `writing_retry_synthesis()` 再驗 `is_admin()`（`callerGate` `:127`） |
| 批次排入 | `api/writing-queue-enqueue.ts`（`requireAdmin` `:40`，`MAX_BATCH = 50` `:31`）→ RPC `writing_enqueue_analysis_batch(p_essay_ids, p_force)` | 同上 |
| 佇列推進 | `api/writing-queue-worker.ts`（只接受 `CRON_SECRET`，fail-closed `:219-229`） | service_role；**worker 永遠不建立新分析列**，只推進老師排入的工作（`workerGate` `:193`，RPC `writing_queue_ensure_analysis` / `writing_queue_begin_synthesis`） |

學生**無法**觸發 AI（學生只能觸發 OCR）。

### 3.3 兩階段執行結構（`api/analyze-writing.ts:1-45` 檔頭）
- **Stage 1（請求 A，`runStage1` `:306`）**：四支 pass 以 `Promise.all` 平行跑（`STAGE1_PASSES`）：
  1. `competency` — Writing Competency，5 類 W1–W5 × 23 skills，state ∈ `STRONG/ADEQUATE/DEVELOPING/MINIMAL/UNMEASURED`
  2. `error` — 17 個 Error Tag（`api/_lib/taxonomy.ts:232-338`，含 fallback `WRITE_ERR_GRAMMAR_OTHER`），輸出 `findings[]`（code/quote/reason/correction/primary_skill），coverage 由伺服器推導（`coverage_source: "SERVER_DERIVED"`）
  3. `high_score_h1_h3`、4. `high_score_h4_h5` — 29 個高分特徵分兩支
  - 每支 pass 狀態跨請求保存於 `writing_analyses.stage1_progress`（`PENDING/RUNNING/VALID/RETRY_REQUIRED/FAILED`），**VALID 的 pass 永不重跑**（省錢）。
  - 單次請求每支最多打 1 次（`ATTEMPTS_PER_REQUEST = 1`），跨請求累計上限 `MAX_PASS_ATTEMPTS = 3`（`:285`）。
  - 全部 VALID → `status = ANALYZED`、`synthesis_status = PENDING`。
- **Stage 2（請求 B，`runSynthesisOnly` `:725`）**：只吃 Stage 1 壓縮摘要（`compressForSynthesis`），產生 `overall_evaluation / strengths / needs_work / next_steps`（next_steps ≤ 3）。
  綜合層**禁止引用作文原文、禁止引號與成串英文**，refs 只能取自 `collectCitableRefs()` 清單（`writingPrompts.ts:545-` 的 system prompt；`validateSynthesis`）。成功 → `COMPLETED` → 呼叫 `syncErrorFindings()`（`:954`）。
- 拆兩請求的原因：v3 prompt 單次 48.5 秒，對 Vercel `maxDuration 60` / 自訂 `DEADLINE_MS = 50_000`（`:94`）沒有重試餘裕。

### 3.4 Prompt 位置與規則
`api/_lib/writingPrompts.ts`（662 行）：
- 共用規則常數：`COMPLETENESS_RULE`（每個節點都要輸出，沒證據要明確 UNMEASURED + 理由）、`EVIDENCE_RULE`（引用必須是原文**連續逐字**片段）、
  `OUTPUT_RULE`（只輸出 JSON；給學生的文字用繁中、英文原句保持英文；語氣直接對學生）、`DEGENERATE_INPUT_RULE`（非英文/複述題目/過短的處理；題目文字不是學生寫的）（`:36-95`）。
- 各 pass：`competencyMessages` `:105`、`errorMessages` `:191`、`highScoreMessages` `:357`、`synthesisMessages` `:545`。
- 節點清單一律由 `taxonomy.ts` 動態產生，不手寫；`taxonomy.ts` 本身由 `docs/learn/writing-taxonomy/*.csv` 經 `scripts/generate-writing-taxonomy.py` 產生（`taxonomy.ts:1-20`），版本 `WRITING_TAXONOMY_VERSION = "writing-v2"`（`:22`）。

### 3.5 Prompt 版本化 —— 內容指紋
- `WRITING_PROMPT_VERSION`（`writingPrompts.ts:650-662`）= `${WRITING_TAXONOMY_VERSION}-${sha256(五支 system prompt 以 \u0000 串接).slice(0,12)}`。
  **算出來的，不是手寫常數**——改任何一個字指紋就變（註解 `:612-648` 說明 2026-10-08 事件）。
- 寫入 `writing_analyses.prompt_version`（`add_writing_analyses_prompt_version.sql:72`），**只在第一次寫入、續跑不覆寫**（`analyze-writing.ts` stage1 更新段的 🛑 註解）。
- ⚠️ `writingPrompts.ts` 用 `node:crypto`，**`src/` 不可 import**（`:640-645`）。

### 3.6 JSON 輸出契約與驗證
- `api/_lib/analysisContract.ts`（1204 行，前後端共用；前端經 `src/lib/writing/analysisContract.ts` re-export）。
- 驗證函式：`validateCompetencyAnalysis` `:539`、`validateErrorAnalysis` `:663`、`validateHighScoreAnalysis` `:918`、`validateSynthesis` `:1103`。
- `ValidationIssueKind`（`:353-370`）：`MALFORMED / MISSING_NODE / UNKNOWN_NODE / DUPLICATE_NODE / INVALID_STATE / MISSING_REASON / MISSING_EVIDENCE / … / QUOTE_NOT_IN_ESSAY / FALLBACK_SELF_CONTRADICTION / SYNTHESIS_EVIDENCE`。
- `quoteAppearsInEssay()`（`:409`）：引用必須逐字出現在原文（空白正規化、忽略大小寫）——**這是防捏造的核心機制**。
- 核心原則（檔頭 `:7-19`）：**缺漏 ≠ UNMEASURED**；缺節點一律視為驗證失敗，伺服器絕不代填。

### 3.7 重試、失敗、遙測
- `runValidatedPass()`（`deepseek.ts:274`）：呼叫 → 驗證 → 失敗時把 `ValidationIssue[]` 透過 `repairInstruction()`（`:244`）連同上一次原始輸出一起餵回去（修正而非重寫）。
  在 Stage 1 中，修正改在**下一次請求**進行（`lastRaw` / `lastIssues` 存在 `stage1_progress`，`runPass` `:556-565`）。
- HTTP 429/5xx、無內容、非 JSON 視為可重試；中斷（含自家期限 `DeadlineExceeded`）不重試（`deepseek.ts:332-365`）。
- 逐次遙測 `AttemptRecord`（latency、TTFB、tokens、responseChars、issues）寫入 `stage1_telemetry` / `synthesis_telemetry`（`add_writing_analyses_telemetry.sql:44-45`）。
- 失敗收尾 `markFailed()`（`:961`）：`status = FAILED`、`failed_pass`、`error_detail`、`validation_issues`，已 VALID 的 pass 保留在 progress 可沿用。

### 3.8 佇列、冪等、成本護欄
- **佇列就是 `writing_analyses` 本身**，加上租約欄位 `lease_expires_at / lease_worker_id / queue_batch_id / queue_attempts`（`add_writing_queue_lease.sql:36-39`）。
- `writing_queue_claim()`（`create_writing_queue_rpcs.sql:235`）：`pg_advisory_xact_lock(778811)` + 活租約檢查 → **concurrency = 1**；租約過期且 `queue_attempts >= 3` 收成 FAILED。只有 service_role 可執行（`:382-383`）。
- Worker 自我串接：`api/_lib/workerKick.ts`（帶 `CRON_SECRET`、3 秒放手、`MAX_CHAIN_DEPTH = 500`），**不依賴 per-minute cron**。
- 冪等：唯一索引 `writing_analyses_one_active_per_essay`（`create_writing_analyses.sql:190-192`，同一篇只允許一筆 QUEUED/ANALYZING/ANALYZED）；`writing_enqueue_analysis()` 對飛行中的工作回傳既有 id；批次預設跳過 COMPLETED，需 `p_force := true` 才重跑（`create_writing_queue_rpcs.sql:92-109`）。
- 成本護欄（`create_writing_cost_guardrails.sql`）：
  - A 事前估算 `writing_analysis_cost_estimate()`（`:118`），用歷史 telemetry 的實測 token；單價**不寫死**，由 `VITE_DEEPSEEK_PRICE_INPUT_PER_M` / `_OUTPUT_PER_M` 前端環境變數換算（`docs/learn/writing-queue.md:76-77,185`）。
  - B 每日上限 `writing_daily_analysis_cap()` = **150 篇/天**（`:201-206`，台灣時間 `learn_today()`），**只能改函式、不接受參數**；`writing_enqueue_analysis_batch` 逐篇檢查（`:256-332`）。

### 3.9 結果如何流到學生
`writing_student_analysis(p_essay_id)`（`create_writing_analyses.sql:366-433`，SECURITY DEFINER、非本人回 NULL）→ `src/hooks/learn/useWritingReport.ts:79` →
`src/pages/learn/EssayDetail.tsx:221` 的 `<WritingReportView>`（`src/components/learn/writing/report/WritingReportView.tsx`，修正差異用 `src/lib/writing/correctionDiff.ts`）。
四軸通過驗證即回傳；綜合層只在 `COMPLETED` 時回傳。不回傳 provider/model/error_detail/validation_issues。**沒有老師審核關卡。**

---

## 4. 作文批改結果的儲存方式 — **已完成**

### `writing_analyses`（`create_writing_analyses.sql:117-173` + 後續 ADD COLUMN）
| 欄位群 | 欄位 |
|---|---|
| 身分/版本 | `id`、`essay_id`、`analysis_version`（重跑永遠是新列）、`taxonomy_version`、`prompt_version`、`provider`、`model` |
| 狀態 | `status ∈ {QUEUED, ANALYZING, ANALYZED, COMPLETED, FAILED}`、`synthesis_status`、`requested_by`、`requested_at/started_at/analyzed_at/completed_at/failed_at` |
| 結果 JSONB | `competency_analysis`、`error_analysis`、`high_score_feature_analysis`、`overall_evaluation`、`strengths`、`needs_work`、`next_steps` |
| 診斷 | `error_detail`、`failed_pass`、`validation_issues`、`attempt_count`、`stage1_progress`、`stage1_telemetry`、`synthesis_telemetry`、租約四欄 |

- **不可變規則**：trigger `writing_analyses_guard_immutable()`（`:208-320`）——COMPLETED / FAILED 列完全凍結；ANALYZED 後三軸凍結；綜合層只能在 ANALYZED 期間寫。
- **權限**：`REVOKE ALL FROM anon, authenticated, service_role` 後只 `GRANT SELECT, INSERT, UPDATE TO service_role`（無 DELETE/TRUNCATE），RLS 只有 service_role 政策（`:322-349`）。學生/老師一律經 SECURITY DEFINER RPC 讀取。

### `writing_error_findings`（`create_writing_error_findings.sql:40-`）
`error_analysis.findings` 的**物化視圖**（一列一個 finding：`analysis_id, essay_id, analysis_version, finding_index, student_id, error_code(CHECK 17 碼), quote, reason, correction, primary_skill…`）。
只放每篇「最高的 COMPLETED 版次」，可隨時整表清空重建（`writing_backfill_error_findings()`，`create_writing_error_findings_sync.sql:206`）。
同步：`writing_sync_error_findings()`（`:157`）由 `api/analyze-writing.ts:954` 在 COMPLETED 後呼叫（A9），失敗只記 log 不讓分析失敗（`:806-860` 註解：`supabase.rpc()` 不會 throw）。
⚠️ `08-A8-A9-ROLLOUT-RECORD.md` 記錄 2026-09-21 時 **A9「程式已 commit、尚未部署」**；之後是否部署，本次**無法確認**。

### 其他
- `writing_teacher_feedback`（`create_writing_teacher_feedback.sql:46`）：一篇一則當前講評（`essay_id UNIQUE`），**所有角色零 grant**，只能經 `writing_upsert_teacher_feedback` / `writing_teacher_feedback_for` 存取。
- `writing_teacher_reviews`（`create_writing_teacher_reviews.sql:56`）：老師「處理完了」布林事實，學生讀不到。
- 分數：`writing_score_*()` 由 Axis 1 state 推導 20 分制（`create_writing_score_20.sql:31`、`add_writing_state_minimal.sql:77`），**不存總分**。

---

## 5. 學生、教師、家長、班級資料結構 — **部分完成**

| 角色/概念 | 現況 | 證據 |
|---|---|---|
| 使用者根 | `auth.users.id` | 所有 `student_id` FK 指向 `auth.users` |
| 個人資料 | `user_profiles`（`display_name, product(gsat/toeic/kids), grade, school`）；**沒有 role 欄位** | `create_user_profiles_table.sql:7-30` |
| 教師/管理員 | `is_admin()` = **寫死比對單一 email**（SECURITY DEFINER） | `create_user_profiles_table.sql:156-170`；`docs/CURRENT_PLATFORM_HANDOFF.md §19.2`。staging 需另行改指向測試帳號 |
| 班級 | `learn_classes`（`name, next_class_date, status, note`，**沒有 teacher_id**；一對一 vs 團班由在籍人數推導） | `create_learn_classes_tasks.sql:69-85` |
| 班級成員 | `learn_class_members`（`class_id, student_id, joined_at, left_at` 軟移除） | `:94-117`；`fix_class_membership_left_at.sql` |
| 功能開放 | `learn_feature_access`（feature × class 或 student） | `create_learn_feature_access.sql:52` |
| 課程權限 | `learn_course_access`、`premium_memberships` | `create_learn_courses.sql:147`、`add_premium_memberships.sql:6` |
| **家長** | **repo migrations 中不存在**。`learn.guardian_links`（pending/active/revoked）只在 `docs/learn/learn-identity-spine.sql:115-132`；handoff 稱 `learn` schema 已上 production 但**未加入 Exposed schemas**，src/api 零引用 | `grep learn\.` 無結果 |
| 舊 `public.users` | 屬 iLearn，已隔離（quarantined） | handoff §1、`IDENTITY_ARCHITECTURE_CHECKPOINT.md` |

所有班級表**零 grant + RLS 無政策**，唯一入口是 `learn_admin_*`（`is_admin()`）與 `learn_student_*`（`auth.uid()`、無 student_id 參數）函式。

---

## 6. 學習紀錄及作業完成度 — **部分完成**

- **任務**（`create_learn_classes_tasks.sql`）：`learn_tasks`（`HOMEWORK` 有 `due_type` NEXT_CLASS/CUSTOM_DATE/NONE；`RECURRING` 有 DAILY/WEEKLY + `target_per_period`）、
  `learn_task_assignees`（`student_reported` vs `teacher_status ∈ {DONE, PARTIAL, NOT_DONE}` + `teacher_percent/note`，**學生自述 ≠ 老師確認**）、`learn_task_logs`（常態練習一天一列打卡）、`archived_at`（`add_learn_tasks_archived_at.sql:35`）。
- RPC：`learn_student_tasks`、`learn_student_report_task`、`learn_student_log_recurring`、`learn_student_task_history`、`learn_admin_upsert_task`、`learn_admin_check_task(_bulk)`、`learn_admin_class_detail`…；前端 `src/pages/learn/StudentTasks.tsx`、`src/pages/admin/ClassDetail.tsx`、`src/hooks/learn/useStudentTasks.ts`。
- **影片課程**：`learn_lesson_progress`（`completed_at`、`last_position_seconds`、`watched_seconds` 實際觀看秒數、課程端 `require_watch`）（`create_learn_courses.sql:169`、`add_learn_lesson_watch_tracking.sql:40-44`），RPC `learn_lesson_progress_set`、`learn_watch_complete_ratio`。
- **缺口**：`learn_task_assignees` 註解寫「（Phase 2 的）系統自動」完成來源**尚未實作**；`writing_submissions` 沒有 `task_id`/`assignment_id`，作文/閱讀/字卡練習不會自動勾選作業。
- `/learn/teacher/session`（`TeacherSessionWorkspace.tsx`）是 **mock 原型**，`RequireAdmin` 鎖住（`src/App.tsx:165-167`）。
- 舊 iLearn 的 `assignments` / `student_tasks` / `user_lesson_progress` 存在於共用 DB，本 repo 不使用。

---

## 7. 閱讀測驗及錯題紀錄 — **部分完成**

- 題庫：`reading_passages`、`reading_passage_paragraphs`、`reading_passage_vocab`（FK 到 lexical）、`reading_questions`、`reading_question_keys`（答案分表）、`reading_question_skills`（`emphasis`、`target`）、`reading_import_batches`。
- 作答：`reading_sessions`（每次練習一列，`IN_PROGRESS/SUBMITTED/ABANDONED`）、`reading_attempts`（`selected_answer, is_correct`（伺服器比對）, `response_time_ms, answer_change_count, first_answer`，append-only）（`create_reading_sessions.sql:23-80`）。兩表零 grant。
- RPC：`reading_start_session`、`reading_get_passage`（選項洗牌 `reading_option_permutation`）、`reading_submit_answer`、`reading_finish_session`、`reading_my_stats`（per construct / per skill 正確率、猶豫指標、session 歷史；`create_reading_shuffle_5_stats.sql`）。
- 前端：`/learn/student/reading*`（`ReadingHome/ReadingPractice/ReadingStats.tsx`），受 `StudentFeatureGate feature="reading"`（`src/App.tsx:187-191`）。
- **缺口**：錯題資料（`is_correct = false`）完整存在，但**沒有錯題本頁、錯題重練、錯題變形**功能。模擬考 `exam_user_answers`（`src/pages/ExamResult.tsx`）屬保留的 `/exam` 領域，不可混用。

---

## 8. 字卡、收藏及 SRS — **部分完成**

- 詞庫：`level_words`（Level 1–6 canonical）→ 新 `lexical_items` / `lexical_legacy_map` / `lexical_relations` / `lexical_pack_items`（`create_lexical_*.sql`）；字卡包 `packs` / `pack_items` / `user_pack_claims`（token 兌換）。
- 進度（三套並存）：`user_word_progress`（Unix ms，`create_user_word_progress_table.sql:7`，RPC `get_all_word_progress` / `upsert_word_progress`）、`pack_item_progress`（`src/hooks/usePackItemProgress.ts:49,192`）、`student_lexical_mastery` + `lexical_attempts`（`create_lexical_progress.sql:23,78`，RPC `record_lexical_attempt`，前端 `src/lib/lexical/attempts.ts:95`，已被 SRSReview/Flashcards/QuickQuiz/FillBlank/MatchGame 使用）。
- **SRS 演算法**：固定間隔階梯 0 / 10 分 / 1 / 3 / 7 / 14 / 30 天（`src/store/vocabularyStore.ts:7-16`），DB 相容層 `lexical_compat_review_interval()` 與升降規則（`create_lexical_rpcs.sql:29-57`）逐條對應。非 SM-2。每日上限 `DAILY_REVIEW_LIMIT = 20`。
- 「收藏」：`/practice/vocabulary/collections`、`MyVocabulary.tsx` 的「字卡收藏」= **已領取的字卡包**；**沒有逐字、逐片語、逐句收藏表**。
- `/learn/student` 的 `GrammarSnapshot.tsx` 使用 `grammarMock.ts`，畫面明示為模擬資料（`:32`）。

---

## 9. 能力診斷相關機制 — **部分完成（寫作領域完整，其餘未完成）**

- **寫作錯誤指紋（已完成）**：
  - 老師：`writing_admin_error_overview / _error_students / _student_errors / _error_findings`（`create_writing_error_query_rpcs.sql:123/203/292/400`，後由 `add_writing_error_tracking_search_and_history.sql` 擴充姓名搜尋與含離班學生）；UI `ErrorTrackingPanel.tsx`。production 執行紀錄：`07-QUERY-RPC-ROLLOUT-RECORD.md`。
  - 學生：`writing_my_error_overview`（依出現作文數排序，無 student_id 參數；`create_writing_my_errors_1_overview.sql:38`）、`writing_my_error_findings`（`..._2_findings.sql:27`）；UI `MyErrorsPanel.tsx`、儀表板 `CommonMistakes.tsx`（前三名）。
- **寫作能力分析（每篇）**：23 skills state + 29 高分特徵 + 20 分制分數——但**只存在於每篇的 JSONB**，沒有跨篇的 skill mastery 表。
- **未完成**：`AbilitySnapshot.tsx` 明說「系統目前沒有任何持久化的多維能力模型」；`/learn/parent`（`ParentDashboard.tsx`）全 mock 並鎖在 RequireAdmin（`src/App.tsx:161-163`）；口說分數刻意不寫入 skill mastery（`create_speaking_analyses.sql` 檔頭）。設計文件：`docs/learn/LEARNING_DOMAIN_MODEL.md`（Evidence / Mastery Model 尚為規格）。
- 原則（多處註解重複）：**UNMEASURED ≠ WEAK**；「本篇未發現此類錯誤」≠ 已精熟（`analysisContract.ts:146-160`）。

---

## 10. 既有通知、排程及 LINE 整合 — **部分完成；LINE 未完成**

| 機制 | 檔案 | 說明 |
|---|---|---|
| Vercel cron | `vercel.json` | `/api/send-daily-reminders` `0 12 * * *`（台灣 20:00）、`/api/writing-images-cleanup` `20 19 * * *`、`/api/speaking-cleanup` `40 19 * * *` |
| 單字每日提醒 | `api/send-daily-reminders.ts` | Web Push（`web-push`，VAPID），讀 `push_subscriptions`、`user_stats`，依連續天數產生文案（`:13-35`）；`CRON_SECRET` 常數時間比對 |
| 老師待批改提醒 | `api/send-writing-review-reminders.ts`、`api/_lib/writingReviewReminder.ts` | 由每日提醒順帶觸發（`send-daily-reminders.ts:221`）；RPC `writing_pending_digest`、`writing_reminder_push_targets`（`create_writing_pending_digest.sql:169,202`），收件人 email 由環境變數傳入；支援 `?dryRun=1` |
| 推播訂閱 | `push_subscriptions` | `create_push_subscriptions_table.sql:5` |
| 站內通知表 | **無**（`notifications` 屬 iLearn，本 repo 零引用） | grep 結果 |
| **LINE** | **完全不存在** | `grep -i "LINE_\|api.line.me\|linebot\|@line/"` 於 `api/ src/ supabase/ scripts/ package.json` 零命中 |

排程限制：Vercel 方案 cron 頻率有限，所以作文/口說佇列改用 worker 自我串接（`workerKick.ts`）而不是每分鐘 cron。

---

## 11. 口說系統目前開發狀態 — **部分完成**

- 資料表：`speaking_prompts`（IELTS Part 1/2/3 形狀，`create_speaking_prompts.sql:46`，seed `seed_speaking_prompts.sql`）、`speaking_recordings`（`create_speaking_recordings.sql:32`，90 天保存）、`speaking_analyses`（`create_speaking_analyses.sql:51`：transcript、S1–S4 四項 0–9 band、overall、中英回饋）。私有 bucket `speaking-recordings`（`create_speaking_bucket.sql`）。
- RPC：`speaking_start_practice`、`speaking_register_recording`、`speaking_my_practices`（含批改結果，`create_speaking_grading_rpcs.sql:589`）、`speaking_enqueue_grading_batch`、`speaking_grading_claim`（advisory lock 778812）、`speaking_grading_complete/fail`、`speaking_daily_grading_cap`、`speaking_admin_grading_queue`…
- AI：`api/_lib/geminiSpeaking.ts`——**Gemini** 直接聽音訊，`MODELS = ["gemini-2.5-flash", "gemini-2.5-flash", "gemini-2.0-flash"]`（`:14`），金鑰 `GEMINI_API_KEY`；`api/speaking-queue-enqueue.ts`（`requireAdmin`）、`api/speaking-queue-worker.ts`（`CRON_SECRET`、`DEADLINE_MS 45_000`）。
- 前端：學生 `/learn/student/speaking`（`StudentFeatureGate feature="speaking"`，`src/App.tsx:192`）；老師 `/admin/speaking`（題庫）、`/admin/speaking/grading`（`SpeakingGrading.tsx`）。
- 判定「部分完成」的理由：程式碼鏈完整，但 (a) 預設對所有人關閉；(b) `docs/learn/speaking.md` 仍寫「AI 批改下一批」，文件與程式不同步，**production 是否已套用 `create_speaking_analyses.sql` / `create_speaking_grading_rpcs.sql` 無法確認**；
  (c) 只有 band 分數，沒有 19 skills 的 rubric evidence，刻意不寫入能力模型。依任務指示，口說待既有功能完成後再整合。

---

## 對 AI Teaching M0 最重要的發現

### A. 「Writing Expression Upgrade」模組應重用的既有零件

| 要做的事 | 重用的檔案 | 怎麼用 |
|---|---|---|
| 呼叫 DeepSeek + Schema 驗證 + 修正重試 | `api/_lib/deepseek.ts`（`callDeepSeek` `:128`、`runValidatedPass` `:274`、`repairInstruction` `:244`、`DeadlineExceeded` `:51`、`AttemptRecord/PassTelemetry`） | 直接重用；新寫一支 `validateExpressionUpgrade(raw, essayText)` 回傳 `PassValidation<T>`。注意 `repairInstruction` 的文案目前偏向 canonical node，可能需要一支通用版 |
| 驗證器型別與防捏造 | `api/_lib/analysisContract.ts`（`ValidationIssue`、`PassValidation`、`isValidationOk` `:395`、**`quoteAppearsInEssay` `:409`**） | 每一處「原句」都必須通過 `quoteAppearsInEssay`，等同 Task C 第 8 點「不捏造學生原文」的機械檢查。新契約應放在 `api/_lib/`（**不可放 `src/lib/`**，Vercel function import 到 `api/` 外會載入失敗，見 `taxonomy.ts:9-15`），前端用 `src/lib/writing/*.ts` 的 `export * from "../../../api/_lib/..."` 模式 re-export |
| Prompt 共用規則 | `api/_lib/writingPrompts.ts` 的 `EVIDENCE_RULE` / `OUTPUT_RULE` / `DEGENERATE_INPUT_RULE` / `essayBlock()`（`:36-103`） | 引用與輸出語氣規則可沿用；目前未 export，新模組需 export 或複製到新的 `expressionPrompts.ts` |
| Prompt 版本 | `WRITING_PROMPT_VERSION` 指紋做法（`writingPrompts.ts:650`） | 新模組自建 `EXPRESSION_PROMPT_VERSION = <schema版本>-<sha256(system prompt)>`；**不要**把新 prompt 加進既有指紋（會讓所有作文分析的 prompt_version 改變） |
| 授權 | `api/_lib/essayAuth.ts`（`requireEssayAccess(req, essayId, { adminOnly })` `:156`、`requireAdmin` `:106`、`isDenied`） | 老師觸發生成用 `adminOnly: true`；學生收藏寫入應走 DB RPC（`auth.uid()`），不必經 API |
| 佇列/worker（若需批次） | `api/writing-queue-worker.ts`、`api/_lib/workerKick.ts`（`kickWorker(depth, path)` 已支援不同 path）、`create_writing_queue_rpcs.sql`（`writing_queue_claim` 的 advisory lock + 租約模式）、口說版 `speaking_grading_claim`（較簡單的單次呼叫範本） | M0 單篇生成可先走同步端點（≤50 秒）；批次版照抄口說佇列（單次呼叫、四值狀態機），用**新的 advisory lock key**（778811 作文、778812 口說已占用） |
| 成本護欄 | `create_writing_cost_guardrails.sql`（`writing_daily_analysis_cap` 寫死函式、`writing_analysis_cost_estimate` 以 telemetry 估算） | 新模組需要自己的每日上限函式與估算；單價沿用 `VITE_DEEPSEEK_PRICE_*` |
| 來源資料 | `writing_texts`（append-only，取「目前文字」= 該 essay 最新一列）、`writing_analyses`（`id`, `analysis_version`, `prompt_version`）、`writing_error_findings`（已物化的錯誤，可避免重複挑選純文法錯） | 新表以 `essay_id + source_analysis_id + source_text_id` 追溯；原句以字串 + 驗證保存 |
| 不覆蓋原批改 | `writing_analyses` COMPLETED 列被 trigger 凍結（`create_writing_analyses.sql:208-320`） | 新結果**必須另開新表**（例如 `writing_expression_upgrades`），結構上就不可能覆蓋原批改 |
| RLS / 權限樣板 | `create_writing_teacher_feedback.sql`（零 grant + RLS 無政策 + SECURITY DEFINER 函式 + `is_admin()` 寫入、學生只讀自己）；`create_writing_my_errors_1_overview.sql`（學生 RPC 無 student_id 參數） | 「教師審核 → 發布 → 學生可見」：學生讀取 RPC 只回傳 `published` 且屬於 `auth.uid()` 的項目；收藏表學生只能透過 RPC 寫自己的列 |
| 老師端頁面 | `src/pages/admin/WritingGradingDetail.tsx`（單篇頁：essay + analysis + 觸發 + 編輯器 + 檢閱）、`src/components/learn/writing/report/TeacherFeedbackEditor.tsx`、`src/hooks/learn/useWritingGrading.ts`、`useAdminWritingAnalysis.ts` | 在單篇批改頁新增一個「進階表達」區塊或子頁 `/admin/writing/:essayId/expressions`，路由包 `RequireAdmin` |
| 學生端顯示 | `src/pages/learn/EssayDetail.tsx:221`（`WritingReportView` 下方）、`src/hooks/learn/useWritingReport.ts`、`src/lib/writing/correctionDiff.ts`（`diffCorrection` `:76`，原句 vs 改寫的差異標示） | 進階表達區塊放在報告之後；只在老師發布後出現 |
| 學生儀表板入口 | `src/components/learn/student/CommonMistakes.tsx`（「沒有資料整區不出現」慣例） | 個人表達筆記入口照此慣例 |
| 設計系統 | `.claude` skill `gsat-ui-design`；`src/components/learn/student/shared.tsx`（`SURFACE`、`TYPE`）、`reportShared.tsx` | 前端實作前必須先載入該 skill |
| 測試 | `scripts/verify-writing-contract.ts`、`verify-writing-passes.ts`、`verify-writing-sync-call.ts`（`npm run verify:*`）、`supabase/tests/*.sql` + `_local_harness.sql`（本機 PostgreSQL，測試內自建假的 `is_admin()`） | 新契約與 Mock 輸出用 `tsx` 腳本驗證；SQL 用本機 harness，不碰 staging/production |

### B. 風險與限制

1. **目前不存在「AI → 老師審核 → 發布」流程**：作文 AI 報告 COMPLETED 即對學生可見（產品決策 2026-09-06）。Expression Upgrade 要求「確認後才發布」，必須是**新模組自己的狀態機**（draft → teacher_edited → published），不可改動既有報告的可見性規則。
2. **`is_admin()` 是寫死的單一 email**：沒有多教師、沒有教師-學生歸屬，`learn_classes` 沒有 teacher_id。Teaching Concierge 的「教師」暫時只能等於這位管理員；staging 必須改指向測試帳號且**絕不可回寫 production**（handoff §19.2）。
3. **家長身分不存在於可用 schema**：家長週報、家長 LINE 訊息草稿目前沒有收件對象資料結構；`learn.guardian_links` 未暴露給 PostgREST，啟用前需擁有者決策（handoff D1/D2）。
4. **沒有 LINE 任何程式碼、帳號設定或環境變數**：M0 只能做草稿/審核 UI 與資料契約。
5. **Migration 慣例必須遵守**（從既有標頭歸納）：
   - 標頭標明 `🔴 先 gsat-staging 再 production`／`🟢 只在 production 執行一次`、依賴順序、回滾檔名；每支 migration 都有 `.rollback.sql`。
   - 開頭 `DO $$ … RAISE EXCEPTION` 檢查相依物件（`is_admin`、前置表）存在，大聲失敗。
   - `REVOKE ALL … FROM anon, authenticated, service_role` **必須指名角色**（Supabase `ALTER DEFAULT PRIVILEGES` 會自動授權，`REVOKE FROM PUBLIC` 收不掉；`create_writing_analyses.sql:326-337`）。
   - SECURITY DEFINER + `SET search_path = ''`、物件全名 `public.xxx`；學生 RPC 不接受 `student_id` 參數。
   - 「一個檔案一支函式」（2026-09-24 雙函式 migration 在 SQL Editor 整份執行失敗，`create_writing_my_errors_1_overview.sql:5-8`）。
   - 所有寫作物件 `writing_` 前綴、政策名 `Writing:` 開頭（避免與 iLearn 同名物件碰撞）。
   - `CREATE OR REPLACE` 既有函式時須以**最新版本**為基底（A8 曾差點退掉 `left_at` 修正，`08-A8-A9-ROLLOUT-RECORD.md`）。
6. **部署順序風險**：`analyze-writing.ts:393-416` 的 stage1 狀態更新**沒有檢查 `error`**；若程式先部署、`prompt_version` 等欄位尚未套用，該更新會靜默失敗。新模組應「migration 先、程式後」，並且**每一個 `supabase.rpc()` / `.update()` 都檢查 `{ error }`**（`analyze-writing.ts:806-830` 🛑 註解：`rpc()` 不會 throw）。
7. **repo 連著 Vercel**：commit 到 `api/` 可能一步就部署（handoff §1.2）；新端點須 fail-closed（缺 `DEEPSEEK_API_KEY` / `CRON_SECRET` 時拒絕），且 M0 不可合併到 main。
8. **Vercel 限制**：function `maxDuration 60`、自訂期限 50 秒、request body 約 4.5 MB；`api/` 檔案不能 import `api/` 以外的模組；`src/` 不可 import 使用 `node:crypto` 的模組。TypeScript `strict: false`，判別聯集需用明確 type guard（`analysisContract.ts:390-397`）。
9. **成本**：作文分析已有 150 篇/日上限且以 telemetry 估價；Expression Upgrade 每篇再多 1 次以上 DeepSeek 呼叫（5–10 處 × 3–5 改寫，輸出量大，可能需拆 pass 或限制 `max_tokens`），需要**獨立的每日上限與重複生成防護**（唯一索引：同一 `essay_id + source_analysis_id + prompt_version` 只允許一筆非 FAILED 結果）。M0 不得呼叫真實 API。
10. **既有原則要延續**：🛑 UNMEASURED ≠ WEAK；「看過/收藏」≠「精熟」（Task D 的 MASTERED 不能由字串比對判定，與 `analysisContract.ts:146-160` 的 SERVER_DERIVED 精神一致）；mock 資料一律鎖在 `RequireAdmin` 後面且畫面明示（`src/App.tsx:161-167`）。
11. **文件漂移**：`CURRENT_PLATFORM_HANDOFF.md`、`docs/learn/speaking.md` 與程式碼不一致，後續規格應以本盤點與程式碼為準，並在 PROGRESS 記錄。
