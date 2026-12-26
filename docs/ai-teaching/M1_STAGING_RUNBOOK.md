# Writing Coach M1 — staging 執行步驟與回滾計畫

> ⚠️ **已停用（2026-12-26）**：決定不維護 gsat-staging，改為本機驗收＋正式站白名單測試。請改看 `M1_PRODUCTION_CANARY_RUNBOOK.md` 與 `13_PRODUCTION_CANARY_READINESS.md`。本文件只留作紀錄。

> 🛑 **本文件只涵蓋 gsat-staging。** production migration 尚未經網站擁有者同意，**不要執行**。
> 🛑 執行本文件任何一步之前，請先取得網站擁有者的確認（M1 規格：「未經我確認，不執行正式環境 migration」；staging 也一樣先問）。
> 本次（M1 開發期間）**沒有**對 staging 或 production 執行任何 SQL。

gsat-staging：ref `cwymrzcovgobfqxtithn`，在 Supabase 免費組織，可能已自動暫停（見 `docs/STAGING.md`）。

---

## 0. 會動到什麼

| 類別 | 內容 |
|---|---|
| 新增資料表（8） | `writing_expression_sets`、`_items`、`_variants`、`_learnables`、`_bank_items`、`_bank_events`、`_recommendations`、`_reviews` |
| 新增函式 | `writing_expression_*`（service_role：`record_generation`、`record_review`；老師：`admin_*`；學生：`student_*`） |
| 既有物件 | **不修改**。只讀 `writing_submissions`、`writing_texts`，呼叫 `is_admin()`、`learn_feature_enabled()` |
| 權限 | 8 張表對 anon / authenticated / service_role 全部沒有 grant、RLS 開啟、沒有政策；唯一入口是 SECURITY DEFINER 函式 |
| 前端 | 建置時 `VITE_FEATURE_WRITING_COACH=on` 才出現 `/admin/writing-coach`、`/learn/student/writing-coach` |

## 1. 前置條件（先確認，缺一不可）

在 staging 的 SQL Editor 執行：

```sql
SELECT
  to_regprocedure('public.is_admin()')                       IS NOT NULL AS has_is_admin,
  to_regclass('public.writing_submissions')                  IS NOT NULL AS has_submissions,
  to_regclass('public.writing_texts')                        IS NOT NULL AS has_texts,
  to_regprocedure('public.learn_feature_enabled(text)')      IS NOT NULL AS has_feature_gate,
  to_regclass('public.writing_expression_sets')              IS NULL     AS not_yet_installed;
```

五欄都要是 `true`。`has_feature_gate` 為 false → 先套用 `create_learn_classes_tasks.sql`、`create_learn_feature_access.sql`（它們有自己的 staging 流程）。

## 2. 執行（依序）

1. Supabase 後台 → 切到免費組織 → gsat-staging；若 Paused，按 Restore 並等待完成。
2. SQL Editor 貼上並執行 `supabase/migrations/create_writing_expression_1_tables.sql`。
3. SQL Editor 貼上並執行 `supabase/migrations/create_writing_expression_2_rpcs.sql`。

兩份檔案開頭都有前置檢查，缺東西會直接 `RAISE EXCEPTION`，不會留下半套。

## 3. 執行後驗證（唯讀）

```sql
-- 3-1 八張表存在、RLS 開啟
SELECT relname, relrowsecurity FROM pg_class
 WHERE relname LIKE 'writing_expression_%' AND relkind = 'r' ORDER BY relname;      -- 8 列，全部 true

-- 3-2 表沒有任何 grant（Supabase 的預設授權必須已被收回）
SELECT table_name, grantee, privilege_type FROM information_schema.role_table_grants
 WHERE table_name LIKE 'writing_expression_%'
   AND grantee IN ('anon','authenticated','service_role','PUBLIC');                -- 0 列

-- 3-3 函式權限
SELECT p.proname,
       has_function_privilege('anon', p.oid, 'EXECUTE')          AS anon,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authed,
       has_function_privilege('service_role', p.oid, 'EXECUTE')  AS service
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'public' AND p.proname LIKE 'writing_expression_%' ORDER BY 1;
```

3-3 的預期：

| 函式 | anon | authenticated | service_role |
|---|---|---|---|
| `admin_*`、`student_*` | false | true（函式內再檢查管理員／本人／功能旗標） | — |
| `record_generation`、`record_review` | false | false | true |
| `set_json`、`assert_draft`、`require_feature`、兩個觸發器函式 | false | false | false |

## 4. 功能驗證（staging，虛構資料，不呼叫 AI）

1. **準備帳號**：staging 上一個管理員帳號、兩個測試學生帳號 A、B（不要用真實學生）。
2. **授權**：後台「功能開放」頁（`FeatureAccessAdmin`）選「寫作教練」→ 個別開放給學生 A。B **不要**開。
3. **產生示範教材**（不呼叫 AI、不花錢）：
   ```bash
   SUPABASE_URL=https://cwymrzcovgobfqxtithn.supabase.co SUPABASE_SERVICE_ROLE_KEY=<staging service key> \
     npx tsx scripts/writing-coach-staging.ts seed --student <學生 A 的 UUID> --execute
   ```
   腳本只接受 staging 的網址；指向其他專案會拒絕（exit 3）。不加 `--execute` 只印計畫。
4. **Preview 部署**：Vercel Preview 環境變數加 `VITE_FEATURE_WRITING_COACH=on`，Preview 的 Supabase 指向 staging。**不要**在 Production 環境設定這個變數。
5. **老師流程**（管理員登入 Preview）：`/admin/writing-coach` → 打開示範作文 →
   - 確認「原文沒有的專有名詞」那則無法挑選，寫理由確認後才可以
   - 推薦 3 項以上、標 1 項必學、改一項的說明與例句 → 預覽學習清單 → 產生 LINE 草稿（只複製，不傳送）→ 發布
6. **學生 A**：`/learn/student/writing-coach` → 看到教材 → 學習清單有「必學／老師推薦」標記、老師改過的說明 → 收藏 → 「我的寫作筆記」看到收藏與推薦標記。
7. **隔離檢查**：
   - 學生 B 打開同一個網址 → 「寫作教練還沒有對你開放」；在瀏覽器 console 直接呼叫 `supabase.rpc('writing_expression_student_list')` → 錯誤「寫作教練尚未開放」。
   - 替學生 B 開放後，B 的清單是空的；用 A 的 essay_id 呼叫 `writing_expression_student_get` → `null`。
   - 學生 A 呼叫任何 `writing_expression_admin_*` → 「僅限管理員」。
   - 學生 A 的 `student_get` 回傳中，`provenance`、`quality_flags`、`review`、每則改寫的 `flags`／`ai_snapshot`／`fact_check_note` 都是 `null`。

這些行為在本機 PostgreSQL 已經測過（`bash supabase/tests/run-expression-upgrade.sh`：87 條 SQL 測試 + 12 條前後端契約測試），staging 這一步是確認 Supabase 真實環境（預設授權、auth.uid()）一致。

## 5. 回滾計畫

依影響由小到大，**能停在哪一層就停在哪一層**：

| 層級 | 做法 | 影響 | 資料 |
|---|---|---|---|
| 1. 關掉畫面 | Vercel 移除 `VITE_FEATURE_WRITING_COACH`（或設成其他值）並重新部署 | 兩個路由消失 | 不動 |
| 2. 關掉學生存取 | 「功能開放」頁撤銷所有 `writing_coach` 授權 | 學生端每一支 RPC 都會拒絕（資料庫層），老師仍可用 | 不動 |
| 3. 移除函式 | 執行 `create_writing_expression_2_rpcs.rollback.sql` | 沒有任何入口可讀寫這些表 | 不動 |
| 4. 移除資料表 | 先備份（見下），再執行 `create_writing_expression_1_tables.rollback.sql` | 完全移除 | ⚠️ **刪除所有教材與學生筆記** |

層級 4 之前的備份（staging 只有測試資料，通常可略；production 一定要做）：

```sql
-- 在 SQL Editor 匯出成 CSV，或用 pg_dump 只匯出這 8 張表
-- pg_dump --data-only --table='public.writing_expression_*' <連線字串> > writing_expression_backup.sql
```

回滾後確認：

```sql
SELECT count(*) FROM pg_class WHERE relname LIKE 'writing_expression_%';           -- 層級 4 之後應為 0
SELECT count(*) FROM pg_proc WHERE proname LIKE 'writing_expression_%';            -- 層級 3 之後應為 0
```

本機已驗證回滾腳本可以乾淨執行、不留殘留物件（`run-expression-upgrade.sh` 最後一步）。

## 6. production（尚未授權）

staging 驗證通過、網站擁有者明確同意之後，才另外排程 production。屆時：
1. 同樣的前置條件檢查；
2. **先做層級 4 的備份流程演練**；
3. 執行兩份 migration；
4. 執行第 3 節的驗證；
5. production 的 `VITE_FEATURE_WRITING_COACH` **維持關閉**，等老師確認教材品質再逐人開放。
