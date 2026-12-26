# 寫作教練 —— 正式站白名單上線步驟（Production Canary Runbook）

> 取代 `M1_STAGING_RUNBOOK.md`。2026-12-26 決定不維護 staging，改為本機驗收＋正式站白名單測試。
> 背景、檢查報告與風險：`13_PRODUCTION_CANARY_READINESS.md`。
> 🛑 每一步都要網站擁有者批准後才執行。正式專案：`ytzspnjmkvrkbztnaomm`（nonstopjazz's Project）。

## 0. 上線前

- [ ] **用 main 上的最新版 SQL**：`create_writing_expression_1_tables.sql` 的 SHA-256 必須是 `9f1c345caa250e8279606d0bc0a8e399bddd8de9f72642b0ef56257dce2c725c`（刪除相容性修正版，見 15 號文件）
- [ ] 生命週期驗收通過：`npm run coach:lifecycle`
- [ ] **網站擁有者本人**在 Supabase 後台確認最近一次可用備份

- [ ] 本機驗收通過：`npm run coach:accept`，目前結果 201/201
- [ ] Supabase 後台 **Database → Backups**：確認最近一次自動備份存在
- [ ] 選學生少的時段（建議平日深夜）
- [ ] 準備 1 個**測試學生帳號**（不是真實學生）

## 1. 前置檢查（唯讀）

SQL Editor 執行，五欄都要是 `true`：

```sql
SELECT
  to_regprocedure('public.is_admin()')                  IS NOT NULL AS has_is_admin,
  to_regclass('public.writing_submissions')             IS NOT NULL AS has_submissions,
  to_regclass('public.writing_texts')                   IS NOT NULL AS has_texts,
  to_regprocedure('public.learn_feature_enabled(text)') IS NOT NULL AS has_feature_gate,
  to_regclass('public.writing_expression_sets')         IS NULL     AS not_yet_installed;
```

2026-12-26 唯讀檢查時五欄都符合。

## 2. 執行 migration（依序）

1. SQL Editor 貼上並執行 `supabase/migrations/create_writing_expression_1_tables.sql`
2. SQL Editor 貼上並執行 `supabase/migrations/create_writing_expression_2_rpcs.sql`

兩份都包在交易裡，等鎖最多 5 秒。缺東西或等不到鎖時整份放棄，不會留下半套。

出現 `canceling statement due to lock timeout`：代表剛好有長交易，什麼都沒建立，過幾分鐘再執行同一份即可。

## 3. 執行後檢查（唯讀）

```sql
-- 3-1 八張表、RLS 全開、沒有政策
SELECT count(*) FILTER (WHERE relrowsecurity) AS rls_on, count(*) AS tables
  FROM pg_class WHERE relname LIKE 'writing_expression_%' AND relkind = 'r';           -- 8, 8
SELECT count(*) FROM pg_policies WHERE tablename LIKE 'writing_expression_%';          -- 0

-- 3-2 表沒有任何權限
SELECT count(*) FROM information_schema.role_table_grants
 WHERE table_name LIKE 'writing_expression_%'
   AND grantee IN ('anon','authenticated','service_role','PUBLIC');                    -- 0

-- 3-3 函式權限
SELECT
  count(*) FILTER (WHERE has_function_privilege('anon', p.oid, 'EXECUTE'))          AS anon_exec,   -- 0
  count(*) FILTER (WHERE has_function_privilege('authenticated', p.oid, 'EXECUTE')) AS auth_exec,   -- 18
  count(*)                                                                         AS functions    -- 25
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'public' AND p.proname LIKE 'writing_expression_%';
```

不符合時：照第 7 節第 4 層回滾（剛建立、沒有資料，不需要保全），回報後再處理。

## 4. 前端

1. 合併到 main（需要批准）。Vercel 自動部署，這時**還沒有**設定開關。
   - [ ] 網站正常、登入正常
   - [ ] 既有作文批改：交一篇測試作文 → 後台看得到 → 批改照常
   - [ ] 打開 `/learn/student/writing-coach` → 「寫作教練還沒有開放」
2. Vercel → **GSAT 專案** → Settings → Environment Variables → 新增 `VITE_FEATURE_WRITING_COACH` = `on`，**只勾 Production**（TOEIC、KIDS 專案不要設）→ Redeploy。

## 5. 你本人驗收（測試帳號）

1. 匯入虛構教材到測試帳號（不呼叫 AI、不花錢；先不加 `--execute` 看計畫）：
   ```bash
   SUPABASE_URL=https://ytzspnjmkvrkbztnaomm.supabase.co SUPABASE_SERVICE_ROLE_KEY=<不要貼在對話中> \
   WRITING_COACH_PRODUCTION_APPROVED=yes \
     npx tsx scripts/writing-coach-canary.ts import-saved \
       --student <測試帳號 UUID> --confirm-email <測試帳號 email> --confirm-project ytzspnjmkvrkbztnaomm \
       --ids hw01,hm02,hs01 --execute
   ```
   作文狀態為草稿，不會進入作文批改的待批改佇列，只有測試帳號自己看得到。標題前面有「【寫作教練驗收】」。
2. 檢查表：
   - [ ] `/admin/writing-coach` 看到 3 份草稿
   - [ ] 審核頁：推薦 3 項以上、標 1 項必學、改說明、預覽學習清單、產生 LINE 草稿（只複製）→ 發布
   - [ ] 只挑選、沒改內容的改寫不會標「老師修改過」
   - [ ] 「功能開放」→ 寫作教練 → 個別開放給測試帳號
   - [ ] 用測試帳號登入 `/learn/student/writing-coach`：看到教材 → 收藏 → 寫筆記 → 我的寫作筆記
   - [ ] 用另一個**沒有授權**的帳號打開同一個網址：「還沒有對你開放」
   - [ ] 在該帳號的瀏覽器 console 執行 `supabase.rpc('writing_expression_student_list')` → 錯誤
   - [ ] 取消測試帳號的授權 → 重新整理 → 立刻看不到；再開放 → 筆記都還在
   - [ ] 既有作文批改仍正常

## 6. 開放 5–10 位學生

1. 「功能開放」→ 寫作教練 → 逐一**個別**開放（不要用整班授權，方便個別關閉）。
2. 真實作文產生教材：**付費，需要另外批准額度**。每篇最多 2 次 DeepSeek 呼叫，一次一篇：
   ```bash
   … WRITING_COACH_PRODUCTION_APPROVED=yes WRITING_COACH_GENERATE_APPROVED=yes DEEPSEEK_API_KEY=<不要貼在對話中> \
     npx tsx scripts/writing-coach-canary.ts generate --essay <作文 UUID> --confirm-project ytzspnjmkvrkbztnaomm --execute
   ```
3. 老師審核、發布 → 把網址 `/learn/student/writing-coach` 傳給學生（網站選單沒有入口，這是刻意的）。

## 7. 停用與回滾

| 層 | 做法 | 資料 |
|---|---|---|
| 0 | 「功能開放」取消個別學生 | 保留 |
| 1 | `DELETE FROM public.learn_feature_access WHERE feature = 'writing_coach';`（所有學生立刻停用） | 保留 |
| 2 | `supabase/ops/writing_expression_emergency_off.sql`（學生與老師都停用）；恢復：`_emergency_on.sql` | 保留 |
| 3 | Vercel 刪除 `VITE_FEATURE_WRITING_COACH` → Redeploy，或 Instant Rollback | 保留 |
| 4 | **先** `supabase/ops/writing_expression_preserve.sql` → `create_writing_expression_2_rpcs.rollback.sql` → `create_writing_expression_1_tables.rollback.sql` | 已複製到 `writing_expression_backup` |
| 5 | 恢復：重新執行兩份 migration → `supabase/ops/writing_expression_restore.sql` | 放回原樣 |

第 4 層以前都不會刪任何資料。第 4 層一定要先保全。保全成功、確認不再需要之後，才手動 `DROP SCHEMA writing_expression_backup CASCADE`。
