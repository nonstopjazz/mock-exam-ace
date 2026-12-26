# 14 — 寫作教練 Production Canary：第一階段（程式碼上線）紀錄與第二階段（資料庫準備）

> 日期：2026-12-26
> 第一階段：網站擁有者已批准「合併本次 Writing Coach 相關程式碼，讓 Vercel 正常部署」，功能開關維持**關閉**。
> 第二階段：**尚未批准**執行正式資料庫 migration。本文件只整理資料。
> 未批准：開啟正式站寫作教練、正式 migration、開放真實學生、付費 DeepSeek 呼叫、傳送 LINE、修改 StoryIsland。

---

## 第一階段：程式碼上線

### 1. 版本與回滾紀錄（上線前）

| 項目 | 值 |
|---|---|
| 上線前 main | `94579e9`（主題學習包第一期，#162） |
| 上線前正式部署 | GSAT（mock-exam-ace）、TOEIC（toeic-ilearn-blog）、KIDS（kids-ilearn-blog）三個 Vercel 專案都在 `94579e9`（2026-10-23） |
| 上線分支 | `claude/writing-coach-release`（從 `94579e9` 建立，只挑寫作教練相關 commit） |
| 合併方式 | Squash merge：main 上只多**一個** commit，要退回時 revert 這一個即可 |
| 開發分支 | `claude/eloquent-franklin-tl13n6` 保持不動（含影片浮水印，未上線） |

**回滾方式**（不需要動資料庫，因為這次沒有 migration）：

1. **最快**：Vercel → 各專案 → Deployments → 找 `94579e9` 那一版 → **Instant Rollback**（約 1 分鐘，三個專案各做一次）。
2. **程式碼**：在 GitHub revert 這次的 squash commit → Vercel 自動重新部署。

### 2. Commit 分離

開發分支比 main 多 22 個 commit。上線分支收錄 **20 個**，排除 **2 個**：

| 排除 | 內容 | 原因 |
|---|---|---|
| `fe334ab` | 影片課程學生浮水印（`LessonPlayer.tsx`、`VideoWatermark.tsx`） | 不是本次功能 |
| `a7fa4cd` | 99 份舊 migration 與文件的 staging 說明註解 | 不是本次功能（只有註解，staging 也已停用） |

兩個被排除的 commit 和其他 commit **沒有任何重疊的檔案**，所以排除後 20 個 commit 都能直接套用，沒有衝突、沒有手動修改。
上線分支與開發分支的差異，正好就是這兩個 commit 的內容，再加上第 3 點的原型頁調整。

收錄的 20 個 commit：AI Teaching M0（盤點、資料契約、migration 草稿、原型、評估）、Writing Coach M1（驗證器、prompt、教師推薦、資料庫、老師與學生頁）、M1.1 與驗證器修正、本機驗收與上線準備。

### 3. 管理員原型頁不出現在正式環境

`/admin/ai-teaching/expression-lab` 與 `/admin/ai-teaching/concierge-lab` 改成**只在本機開發（`vite dev`）出現**：

- `src/App.tsx`：`import.meta.env.DEV ? lazy(() => import(...)) : null`，路由只在原型頁存在時才註冊。
- 正式 build 時 `import.meta.env.DEV` 是 `false`，所以路由不存在，原型頁的程式碼**也不會被打包**。
  已檢查：正式 bundle 裡找不到原型頁的任何字串；打開這兩個網址會看到「找不到頁面」。
- 本機開發、`npm run coach:preview` 與驗收工具照常可用。

### 4. 功能開關預設關閉

- `src/config/features.ts`：`VITE_FEATURE_WRITING_COACH === 'on'` 才啟用，其他任何值（包含沒有設定）都是關閉。
- repo 裡沒有任何 `.env` 設定這個值（只有 `.env.example` 的註解說明）。
- 本次**不會**在 Vercel 設定這個值。
  ⚠️ Vercel 的環境變數我看不到，部署後請你在 Vercel 確認三個專案都**沒有** `VITE_FEATURE_WRITING_COACH`。也可以直接打開網址，看到「寫作教練還沒有開放」就代表是關閉的。

### 5. 尚未執行 migration 時網站不會出錯

- 開關關閉時，兩個寫作教練網址只顯示「寫作教練還沒有開放」，**不呼叫任何 RPC**。正式 build 冒煙測試確認 `writing_expression` 的請求數為 0。
- 寫作教練的元件只有在路由啟用後才會執行；沒有任何其他頁面、選單、儀表板讀取 `writing_expression_*`。
- 「功能開放」後台的下拉選單會多一個「寫作教練」。在 migration 之前授權只會多一筆授權資料，不會出錯，但**目前請先不要授權**。
- `api/` 沒有新增函式（仍是 12 支），也沒有任何 API 匯入寫作教練程式碼。

### 6. 既有功能影響

修改到的既有檔案只有 7 個，其他 130 個都是新檔案：

| 檔案 | 改動 | 影響 |
|---|---|---|
| `src/App.tsx` | 新增寫作教練路由（開關控制）與原型頁路由（只限本機開發） | 既有路由沒有改 |
| `src/config/features.ts` | 新增 `writing_coach` 開關 | 既有開關沒有改 |
| `src/config/gatedFeatures.ts` | 新增 `writing_coach` 授權代號 | 「功能開放」多一個選項 |
| `api/_lib/deepseek.ts` | 多記兩個欄位（實際模型名稱、system fingerprint） | 作文批改的請求與結果不變 |
| `package.json` | 只新增 npm scripts | **沒有新增任何套件**，`package-lock.json` 沒變 |
| `.env.example`、`.gitignore` | 說明文字、忽略驗收 build 資料夾 | 無 |

對照你列的項目：

| 項目 | 結論 | 依據 |
|---|---|---|
| 登入及會員 | 不受影響 | 沒有改認證、`AuthContext`、`RequireAdmin`、`ProtectedRoute` |
| 作文提交 | 不受影響 | 作文頁、路由、資料表都沒改；`verify:writing-*`、`verify:essay-delete-order`、`verify:image-replace` 全部通過 |
| AI 作文批改 | 不受影響 | `api/analyze-writing.ts`、佇列 worker 沒改；`deepseek.ts` 只多記欄位；`verify:writing-contract`、`verify:writing-passes`、`verify:writing-sync-call`、`verify:correction-diff`、`verify:my-errors` 全部通過 |
| 教師管理 | 不受影響 | 既有後台頁沒改；e2e `course-admin` 通過 |
| 字卡及閱讀測驗 | 不受影響 | e2e `vocab-double-click`、`reading` 通過；`verify:reading-*`、`verify:word-progress-key` 通過 |
| 金流及訂閱 | 不受影響 | 沒有任何金流、訂閱相關檔案被修改 |

### 7. GSAT、TOEIC、KIDS 隔離

- 三個 Vercel 專案（mock-exam-ace／toeic-ilearn-blog／kids-ilearn-blog）都從同一個 repo 的 main 部署，**合併後三個網站都會重新部署**。
- 寫作教練開關與產品無關，三個網站都沒有設定 → 三個網站都是關閉。
- 用三種 `VITE_APP_PRODUCT` 分別做正式 build 並實際打開，結果相同：寫作教練顯示「還沒有開放」、原型頁找不到、0 個寫作教練請求、0 個 JavaScript 錯誤。
- 之後開啟時**只設定 GSAT 專案**。

### 8. 測試結果（上線分支）

| 測試 | 結果 |
|---|---|
| 正式 build | ✅ |
| 部署前檢查 `preflight:vercel` | ✅ |
| 既有 `verify:*`（16 項：首頁、任務、作文契約與批改、刪除順序、圖片、批改差異、字卡、我的錯誤、閱讀 5 項） | ✅ 全部通過 |
| 寫作教練 `verify:expression-*`、`verify:concierge` | ✅ 191／25／58／26 |
| Playwright e2e（假 Supabase：課程後台、閱讀、字卡） | ✅ 29／29 |
| 正式 build 冒煙測試 × 3 產品 | ✅ |
| TypeScript | 20 個錯誤，和 main **完全相同**（既有問題，與本次無關） |
| 本機資料庫驗收 `coach:accept` | ✅ 201／201（開發分支，SQL 內容相同） |

### 9. 合併與部署後檢查（2026-12-26 完成）

| 項目 | 結果 |
|---|---|
| PR | nonstopjazz/mock-exam-ace#163：三個 Vercel Preview ✅、GitHub e2e ✅、可直接合併 |
| 合併 | Squash → main `1e396c5` |
| 正式部署 | GSAT、TOEIC、KIDS 三個 Production 都部署 `1e396c5`，狀態 success |
| 正式站使用的程式碼 | 三個網站的 bundle 都是新版本；寫作教練開關編譯結果是 `status:"hidden"`（代表 Vercel 沒有設定開關）；原型頁的程式碼不在 bundle 裡 |
| 正式站實際打開（不登入，三個網站結果相同） | 首頁、`/login`、`/exams` 正常；`/practice/vocabulary`、`/learn/student/writing` 未登入時導到登入頁（原本的行為）；兩個寫作教練網址顯示「寫作教練還沒有開放」；兩個原型頁顯示找不到頁面 |
| JavaScript 錯誤／5xx 回應／寫作教練請求 | 0／0／0 |
| 12 支 API（未登入 GET） | 全部回 401 或 405（拒絕未登入或不支援的方法），沒有 5xx |
| 正式資料庫（唯讀） | 寫作教練的表 0、函式 0、授權 0：沒有任何變更 |

**檢查不到、需要你登入確認的部分**：我沒有正式站帳號，不能登入，所以以下項目只能從「程式碼沒有修改」推論，請你本人確認：

- 會員登入
- 交一篇作文
- AI 批改結果
- 老師後台
- 字卡與閱讀練習
- 付款與訂閱頁面

---

## 第二階段：正式資料庫準備（未執行）

> 更新：獨立審查發現刪除相容性問題，1 號 migration 已修正，SHA-256 與觸發器數量已更新。見 `15_DB_LIFECYCLE_COMPATIBILITY.md`。

### 10. 備份

| 項目 | 狀態 |
|---|---|
| 方案 | Supabase **Pro**（組織 nonstopjazz）：每日自動備份，保留 7 天 |
| WAL 歸檔（唯讀查詢 `pg_stat_archiver`） | 開啟；已歸檔 5,954 段、**0 次失敗**；最近一次 2026-12-26 15:14 UTC。代表備份管線正在運作 |
| **最近一次可用備份的確切時間** | ⚠️ 我的工具查不到，SQL 看不到備份清單。**請你在 Supabase 後台 → Database → Backups 確認**，執行 migration 前一天內要有一份 |
| 時間點還原（PITR） | 是 Pro 的付費加購項目，是否已開啟同樣請在後台確認。沒有也不影響本次計畫 |

### 11. 復原方式

| 情況 | 做法 |
|---|---|
| migration 本身要退回（一般情況） | **不需要整庫還原**：執行兩份 `.rollback.sql`。有學生資料時，先執行 `supabase/ops/writing_expression_preserve.sql` |
| 移除後又要恢復 | 重新執行兩份 migration，再執行 `supabase/ops/writing_expression_restore.sql` |
| 最後手段：整庫還原 | Supabase 後台 → Database → Backups → Restore。⚠️ 整個網站會退回備份時間點，之後所有作文、批改、作答資料都會消失，還原期間網站無法使用。本次 migration 只新增物件，**預期不會用到** |

### 12. Migration 完整 SQL

完整 SQL 就是 repo 裡的檔案（合併後在 main 上），執行時整份複製貼上，不要修改：

| 檔案 | 行數 | SHA-256（前 16 碼） |
|---|---|---|
| `supabase/migrations/create_writing_expression_1_tables.sql` | 400 | `9f1c345caa250e82`（生命週期修正後，見 15 號文件；舊版 `f5272a68027dc3e1` 作廢） |
| `supabase/migrations/create_writing_expression_2_rpcs.sql` | 1052 | `1660b53258ccf667` |
| `supabase/migrations/create_writing_expression_1_tables.rollback.sql` | 25 | `23cb6784972f3413` |
| `supabase/migrations/create_writing_expression_2_rpcs.rollback.sql` | 38 | `88840362883c8e8b` |
| `supabase/ops/writing_expression_preserve.sql` | 72 | `2e0f96ae5ab3bb66` |
| `supabase/ops/writing_expression_restore.sql` | 70 | `d1b2283d963cf000` |
| `supabase/ops/writing_expression_emergency_off.sql` | 30 | `be90db81ac6dcd44` |
| `supabase/ops/writing_expression_emergency_on.sql` | 26 | `8bf6f34725667584` |

執行前可以在本機用 `sha256sum` 核對，確保貼上的是同一份。

每份 migration 的結構：

1. 前置檢查（缺東西就停止）
2. `BEGIN; SET LOCAL lock_timeout = '5s'; SET LOCAL statement_timeout = '60s';`
3. 建立物件
4. 撤銷 Supabase 預設授權，再只授權需要的角色
5. `COMMIT;`

### 13. 新增物件清單

以下由本機全新資料庫套用 migration 後，直接從系統目錄讀出。

**資料表（8 張，全部 RLS 開啟、0 條政策、對 anon／authenticated／service_role 沒有任何表權限）**

| 表 | 用途 |
|---|---|
| `writing_expression_sets` | 一篇作文的一份教材（草稿／已發布、AI 來源資訊） |
| `writing_expression_items` | 原文中要升級的句子 |
| `writing_expression_variants` | 每個句子的改寫版本（保留 AI 原始版本） |
| `writing_expression_learnables` | 可遷移的學習單位（片語、句型） |
| `writing_expression_recommendations` | 老師推薦（必學／建議、順序、說明） |
| `writing_expression_reviews` | AI Reviewer 結果（選配，目前沒有使用） |
| `writing_expression_bank_items` | 學生的寫作筆記（收藏快照＋筆記） |
| `writing_expression_bank_events` | 筆記的事件紀錄（只能新增） |

另有 1 個序列 `writing_expression_bank_events_id_seq`。

**函式（25 支）**

| 類別 | 函式 | 誰能執行 |
|---|---|---|
| 老師端（13） | `admin_list`、`admin_get`、`admin_update_variant`、`admin_add_variant`、`admin_mark`、`admin_clear_fact_check`、`admin_recommend`、`admin_update_recommendation`、`admin_unrecommend`、`admin_move_recommendation`、`admin_publish`、`admin_unpublish`、`admin_followup` | authenticated（函式內再檢查 `is_admin()`，只有網站擁有者通過） |
| 學生端（5） | `student_list`、`student_get`、`student_save`、`student_update_note`、`student_bank` | authenticated（函式內再檢查登入與 `writing_coach` 授權，只回本人、已發布的內容） |
| 伺服器（2） | `record_generation`、`record_review` | 只有 service_role |
| 內部（3） | `set_json`、`assert_draft`、`require_feature` | 沒有人能直接呼叫 |
| 觸發器函式（2） | `sets_guard`、`bank_events_append_only` | 沒有人能直接呼叫 |

（以上名稱都省略了前綴 `writing_expression_`。）

- 18 支可以呼叫的函式全部是 `SECURITY DEFINER` + `SET search_path = ''`。
- service_role 預設也有老師端與學生端的執行權限，但函式內的檢查會拒絕（本機驗收已測）。
- anon（未登入）**不能執行任何一支**。

**觸發器（3 個，都在新表上）**：`writing_expression_sets_guard_trigger`（來源資訊與 AI 原始輸出不能改）、`writing_expression_bank_events_append_only_trigger`（事件不能修改或刪除，外鍵連帶的合法刪除除外）、`writing_expression_bank_events_no_truncate_trigger`（不能 TRUNCATE）。

**索引（23 個，都在新表上）**：8 個主鍵、3 個唯一限制、6 個一般索引、6 個唯一索引（其中 5 個是部分索引，例如「每篇作文只能有一份已發布教材」）。

**外鍵（24 個）**：

- 新表之間互相參照。
- 參照既有表：`writing_submissions`（作文刪除時一起刪除）、`writing_texts`（同左）。
- 參照 `auth.users`：學生的資料（教材、筆記）在學生帳號刪除時一起刪除；操作者欄位（發布者、修改者、確認者、推薦者、操作者）在帳號刪除時改成空值，內容保留。詳見 15 號文件。

**RLS**：8 張表都開啟、沒有政策。表示除了透過上面的函式，任何角色（包含已登入的學生）都不能直接讀寫。

### 14. 是否更動既有資料或物件

**不會。**

- 不 ALTER、不 DROP、不 UPDATE、不 DELETE 任何既有表、函式、政策或資料。
- 只有在新表上建立外鍵時，會短暫鎖住 `writing_submissions`、`writing_texts`、`auth.users`（約幾毫秒）。期間這三張表的寫入要等待，讀取不受影響。
- 本機驗收每次都比對套用前後的既有物件快照，並逐列比對作文資料：完全相同。

### 15. Migration 失敗時

| 情況 | 結果 | 處理 |
|---|---|---|
| 前置檢查失敗 | 什麼都沒建立 | 回報，不重試 |
| `canceling statement due to lock timeout` | 整份交易取消，什麼都沒建立（本機實測） | 過幾分鐘再執行同一份 |
| 1 號成功、2 號失敗 | 只有 8 張空表，沒有任何人能存取（表沒有權限、沒有函式），網站不受影響 | 回報原因；修正後重跑 2 號，或執行 1 號的 rollback（表是空的，不需要保全） |
| 其他錯誤 | 整份交易取消 | 把錯誤訊息回報，不要手動補 SQL |
| 執行後驗證不符 | — | 停止，不開開關；執行兩份 rollback（剛建立，沒有資料） |

### 16. Migration 成功後的驗證 SQL（唯讀）

```sql
-- 16-1 八張表、RLS 全開、沒有政策
SELECT count(*) AS tables, count(*) FILTER (WHERE relrowsecurity) AS rls_on
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname LIKE 'writing_expression_%';   -- 8, 8
SELECT count(*) AS policies FROM pg_policies WHERE tablename LIKE 'writing_expression_%';   -- 0

-- 16-2 表沒有任何權限
SELECT count(*) AS table_grants FROM information_schema.role_table_grants
 WHERE table_name LIKE 'writing_expression_%'
   AND grantee IN ('anon', 'authenticated', 'service_role', 'PUBLIC');                       -- 0

-- 16-3 函式權限
SELECT count(*)                                                                         AS functions,   -- 25
       count(*) FILTER (WHERE has_function_privilege('anon', p.oid, 'EXECUTE'))          AS anon_exec,   -- 0
       count(*) FILTER (WHERE has_function_privilege('authenticated', p.oid, 'EXECUTE')) AS auth_exec,   -- 18
       count(*) FILTER (WHERE has_function_privilege('service_role', p.oid, 'EXECUTE'))  AS svc_exec,    -- 20
       count(*) FILTER (WHERE p.prosecdef AND p.proconfig::text NOT LIKE '%search_path=%') AS definer_without_search_path   -- 0
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'public' AND p.proname LIKE 'writing_expression_%';

-- 16-4 觸發器、索引
SELECT count(*) AS triggers FROM pg_trigger
 WHERE NOT tgisinternal AND tgrelid::regclass::text LIKE '%writing_expression_%';           -- 3
SELECT count(*) AS indexes FROM pg_index x JOIN pg_class t ON t.oid = x.indrelid
 WHERE t.relname LIKE 'writing_expression_%';                                               -- 23

-- 16-5 既有資料沒被動到（和執行前的數字比對）
SELECT (SELECT count(*) FROM public.writing_submissions) AS submissions,
       (SELECT count(*) FROM public.writing_texts)       AS texts;

-- 16-6 還沒有任何人被開放
SELECT count(*) AS writing_coach_grants FROM public.learn_feature_access WHERE feature = 'writing_coach';   -- 0
```

16-5 請在執行 migration **之前**也跑一次，兩次數字要相同。
