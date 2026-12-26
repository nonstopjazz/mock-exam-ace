# 13 — 寫作教練：本機驗收與正式站白名單上線準備

> 日期：2026-12-26・分支 `claude/eloquent-franklin-tl13n6`
> 決策：不恢復 gsat-staging、不維護獨立 staging，改採 **Local Acceptance + Production Canary**。
> 本次**沒有**執行正式資料庫 migration、沒有部署、沒有合併 main、沒有付費 AI 呼叫。
> 對正式資料庫只做了**唯讀**查詢（系統目錄，不讀任何學生資料列）。
> 操作步驟：`M1_PRODUCTION_CANARY_RUNBOOK.md`。舊的 `M1_STAGING_RUNBOOK.md` 已停用。

## 0. 結論

| 項目 | 結果 |
|---|---|
| 本機驗收（真正的 migration 與 RPC，15 篇已保存的生成結果） | **201 / 201 通過** |
| 瀏覽器實際操作（老師 → 學生 A → 學生 B → 手機） | **全部通過**，沒有 JavaScript 錯誤 |
| 其他測試 | 單元 191／58／25／26、SQL 87 條＋前後端契約、回滾、正式 build，全部通過 |
| 正式環境相容性（唯讀） | **沒有命名衝突、相依物件都存在、權限模型與本機測試相同** |
| 是否只新增必要物件 | 是：8 張表、23 支函式、3 個觸發器（2 個觸發器函式，都在新表上）、11 個索引。既有物件逐一比對完全沒變 |
| 鎖定與效能風險 | 低。正常執行約 0.15 秒；已加上 5 秒等鎖上限，等不到就整份放棄、不留半套 |
| 回滾與學習資料保護 | 可以分 5 層回滾；刪表前有「保全 → 回滾 → 放回」腳本，本機實測筆記內容完全一致 |
| 既有 AI 作文批改 | 不受影響（不改任何既有表、函式、政策；共用的 `deepseek.ts` 只多記兩個欄位） |
| 與 main 的衝突 | 沒有。main 從分支點以後沒有新 commit，分支只有新增 |

**可以進入正式站白名單上線**。第 9 節是需要你批准的事項。

本次修了兩個驗收時發現的問題：

1. **「老師修改過」標籤誤標**：老師只是挑選或推薦一則改寫，就被標成「老師修改過」。原因是挑選也會更新 `edited_at`。現在改成比對 AI 原始版本的內容，只改了前端。
2. **migration 沒有等鎖上限**：正式資料庫的 `lock_timeout` 是 0，表示會無限等待。現在兩份 migration 和兩份回滾都包在交易裡，並設 `lock_timeout = 5s`。

## 1. 本機驗收

### 1-1 怎麼看

| 方式 | 說明 |
|---|---|
| **直接打開（最簡單）** | 已建立私人的驗收頁「寫作教練・本機驗收」（Claude 的 artifact，只有你看得到，手機也能開）。連結在本次回報訊息中 |
| 在自己電腦上跑 | `npm install` 後執行 `npm run coach:preview`，瀏覽器會打開 `http://127.0.0.1:5313` |
| 重跑資料庫驗收 | 需要本機 PostgreSQL 16：`npm run coach:accept`，報告寫到 `docs/ai-teaching/acceptance/local-acceptance-report.json` |

驗收頁可以切換四種身分：

- **老師（管理員）**：15 份教材草稿 → 審核、編輯、推薦 3–10 項、預覽學習清單、產生 LINE 草稿（只複製）、發布。
- **學生 A（已授權）**：老師發布的教材 → 收藏、寫筆記 → 我的寫作筆記。
- **學生 B（未授權）**：未開放畫面，並列出本機資料庫的實測拒絕訊息。
- **未登入**：請先登入。

「重設回草稿」會把所有操作清掉。

> 驗收頁的畫面和正式頁面是同一套元件。資料來自本機臨時資料庫匯出的真實 RPC 輸出。
> 你在頁面上的操作在瀏覽器裡執行，規則和資料庫相同。
> 資料庫本身的權限與流程，由第 1-2 節的腳本用真正的 RPC 測過。
> 頁面截圖在 `docs/ai-teaching/acceptance/screenshots/`。

### 1-2 本機資料庫驗收內容（`scripts/writing-coach-local-acceptance.ts`）

每次都建立一個全新的本機 PostgreSQL 資料庫，跑完就刪掉。套用的 migration 和正式環境的組合相同：

- 班級
- **正式版**的功能開放（`learn_feature_access`），含退班修正
- 作文提交與作文內容
- 寫作教練兩份 migration

Supabase 的預設權限也照正式環境重現：新表和新函式會自動授權給 anon，必須明確撤銷。

| # | 範圍 | 檢查（節錄） |
|---|---|---|
| 1 | 結構 | 只新增 8 張表（RLS 開、沒有政策、沒有任何表權限）；anon 不能執行任何函式；authenticated 只有 13 支老師端與 5 支學生端；**既有物件的目錄快照完全沒變** |
| 2 | 授權 | 學生不能替自己開放；老師用「功能開放」同一支 RPC 授權學生 A；班級授權（學生 C） |
| 3 | 匯入 | 保留組 15 篇已保存的生成結果**全部**落地成草稿；同一篇不重複；一般登入者與伺服器金鑰都不能越權 |
| 4 | 老師 | 沒推薦不能發布；修改後 AI 原始版本仍保留；老師新增改寫；需要確認事實的改寫不能推薦，寫理由確認後才可以；15 篇各推薦 6 項（含必學）、改說明、調順序；LINE 草稿（不含 email／ID、≤ 5000 字）；發布 14 篇、留 1 篇草稿；已發布不能改 |
| 5 | 學生 A | 只看到自己已發布的 11 篇；看不到自己的草稿與別人的教材；拿不到老師專用內容（AI 原始輸出、品質旗標、事實確認、來源資訊都是空值）；收藏、重複收藏、寫筆記、改筆記；不能收藏未挑選的或別人的 |
| 6 | 隔離 | 學生 B（未授權，自己也有已發布作文）：清單、單篇、筆記、收藏全部擋下；未登入：沒有執行權限；直接查表、寫表、刪表：擋下（老師帳號也一樣）；學生 C 退班後立刻失去權限 |
| 7 | 立即關閉 | 撤銷學生 A → 立刻讀不到，資料保留；重新授權 → 筆記原封不動；緊急關閉 SQL → 學生與老師全部停用，其他功能正常；解除 → 恢復 |
| 8 | 取消發布 | 學生立刻讀不到；已收藏的筆記保留 |
| 9 | 既有資料 | 作文與作文內容逐列比對沒變；既有物件沒變；既有的作文凍結觸發器照常運作 |
| 10 | 回滾 | 保全 → 回滾（沒有殘留、既有物件與套用前相同、作文一筆沒少）→ 重新套用 → 放回（筆數相同、學生筆記內容完全相同、可以繼續收藏）；重複保全／放回會自動停止 |

> 這批輸出沒有「擋發布」的事實確認旗標。為了測這個流程，測試替 hw02 的第一則改寫注入了一個旗標，報告裡有標明。

## 2. 正式環境相容性檢查報告（唯讀）

專案：`nonstopjazz's Project`（`ytzspnjmkvrkbztnaomm`），PostgreSQL 17.6，ACTIVE_HEALTHY。

只查系統目錄與函式定義，沒有讀任何學生資料列。

| 檢查 | 結果 |
|---|---|
| `writing_expression_*` 的表、函式 | **0 個**：沒有命名衝突 |
| `is_admin()` | 存在，SECURITY DEFINER。只有網站擁有者的 email 會回傳 true；未登入回傳 NULL（RPC 已用 `coalesce(..., false)` 處理） |
| `learn_feature_enabled()` | 存在，就是 repo 的正式版：個別授權，或所在班級啟用中且**未退班**（`left_at IS NULL`）。本機驗收用的是同一版 |
| `learn_feature_access` | 存在；目前只有 `course`、`reading`、`speaking` 的授權，**沒有任何人有 `writing_coach`**，部署後預設沒有學生看得到 |
| `writing_submissions`／`writing_texts` | 存在；用到的 6 個欄位型別都相符；主鍵都是 uuid |
| 資料量（估計列數） | `writing_submissions` 約 140、`writing_texts` 約 107、`writing_analyses` 約 192（11 MB）。量很小 |
| 既有觸發器 | `writing_submissions` 的凍結觸發器、`writing_texts` 的只能新增觸發器。migration 不碰它們 |
| 預設權限 | 新表、新函式、序列都會自動授權給 anon／authenticated／service_role，**和本機測試環境的設定相同**。migration 已逐一撤銷，本機驗收證實撤銷有效 |
| 擴充套件 | pgcrypto、uuid-ossp；`gen_random_uuid()` 是 PG17 內建 |
| 事件觸發器 | `pgrst_ddl_watch` 等：migration 完成後 API 會自動載入新函式，不需要重啟 |
| `statement_timeout`／`lock_timeout` | 2 分鐘／0（無限等待）。migration 已自己設定上限，見第 4 節 |
| Supabase migration 紀錄 | 只有 3 筆（rls2026_*）；這個專案的 migration 一向是在 SQL Editor 手動執行，寫作教練照同樣方式 |

**注意（不影響上線）**：前端判斷「是不是管理員」看的是 `app_admins` 表（目前 2 人），資料庫的 `is_admin()` 只認網站擁有者。所以另一位 `app_admins` 打得開寫作教練的老師頁，但每個操作都會被資料庫拒絕（僅限管理員）。方向是安全的。

## 3. Migration SQL 審查報告

| 項目 | `create_writing_expression_1_tables.sql` | `create_writing_expression_2_rpcs.sql` |
|---|---|---|
| 前置檢查 | 需要 `is_admin()`、`writing_submissions`、`writing_texts`，沒有就整份停止 | 需要 1 號的表與 `learn_feature_enabled()` |
| 新增物件 | 8 張表、6 個一般索引、5 個部分唯一索引、2 個觸發器函式與 3 個觸發器（只在新表上；生命週期修正見 15 號文件） | 23 支函式（13 老師端、5 學生端、2 支 service_role、3 支內部輔助） |
| 修改既有物件 | **無** | **無** |
| 權限 | 8 張表對 anon／authenticated／service_role 撤銷全部；RLS 開、沒有政策 | 學生端與老師端 → authenticated；落地生成、AI Reviewer → service_role；內部輔助 → 沒有人能直接呼叫 |
| 函式安全 | — | 全部 `SECURITY DEFINER` + `SET search_path = ''`，物件名稱都加 schema；老師端先檢查 `is_admin()`；學生端先檢查登入與 `learn_feature_enabled('writing_coach')`，只回本人、已發布、老師挑選的內容 |
| 外鍵 | → `writing_submissions`（ON DELETE CASCADE）、`writing_texts`（CASCADE）、`auth.users`（學生 CASCADE；操作者欄位不設） | — |
| 交易與鎖 | 本次加上 `BEGIN` + `SET LOCAL lock_timeout = '5s'` + `SET LOCAL statement_timeout = '60s'` + `COMMIT` | 同左 |
| 可重複執行 | `CREATE TABLE IF NOT EXISTS`、`CREATE INDEX IF NOT EXISTS`、觸發器先 DROP IF EXISTS | `CREATE OR REPLACE FUNCTION` |
| 回滾檔 | 刪 8 張表與 2 個觸發器函式（**會刪資料，先保全**） | 只刪函式，不動資料 |

本次只改了交易與等鎖上限，其他 SQL 內容沒變。改過的部分本機驗收重跑全部通過。

**外鍵的含意**：學生帳號被刪除時，他的教材與筆記一起刪除（和既有作文批改相同）。作文被刪除時，教材一起刪除。學生只能刪自己的草稿作文，不能刪已送出的作文。

## 4. 鎖定與效能

| 風險 | 評估 |
|---|---|
| 新表上的外鍵 | 建立外鍵時，會短暫鎖住被參照的 `writing_submissions`、`writing_texts`、`auth.users`（SHARE ROW EXCLUSIVE）。鎖住期間，這三張表的新增與修改要等待，包括登入時更新 `auth.users`。表本身是新的、空的，實際只鎖幾毫秒 |
| 等鎖排隊 | 如果剛好有一個寫入這三張表的長交易，migration 會等它，後面的登入與交作文又排在 migration 後面。**已加上 5 秒等鎖上限**：本機實測在 `writing_submissions` 被鎖住時，5.0 秒後放棄，整份不留任何物件，可以稍後再跑 |
| 執行時間 | 本機兩份合計約 **0.15 秒** |
| 表重寫、長時間鎖既有表 | 無（沒有 ALTER 既有表、沒有在既有表上建索引） |
| 執行期效能 | 學生端每次呼叫多一次 `learn_feature_enabled()`（有索引）；教材查詢都走新表的索引；目前量級（每篇約 25 則改寫）可以忽略 |
| 建議時段 | 學生比較少的時段（例如平日深夜） |

## 5. 備份、復原與回滾計畫

### 5-1 上線前

1. 在 Supabase 後台 **Database → Backups** 確認最近一次自動備份存在。這要由你確認，SQL 看不到備份狀態。
2. migration 只新增物件，不改既有資料，所以回滾**不需要**用到整庫還原。整庫還原只留作最後手段：它會把整個網站退回備份時間點，備份之後的所有資料都會不見。

### 5-2 回滾分層（由輕到重）

| 層 | 做法 | 生效 | 影響 | 資料 |
|---|---|---|---|---|
| 0 | 撤銷個別學生的 `writing_coach` 授權（「功能開放」後台） | 立刻 | 只有那位學生 | 保留 |
| 1 | 撤銷全部學生的授權（後台逐一取消，或執行緊急 SQL：`DELETE FROM learn_feature_access WHERE feature = 'writing_coach'`） | 立刻 | 所有學生；老師頁仍可用 | 保留 |
| 2 | **緊急關閉**：`supabase/ops/writing_expression_emergency_off.sql`（撤銷 18 支 RPC 的執行權限） | 立刻 | 學生與老師都不能用；網站其他功能正常 | 保留。恢復用 `_emergency_on.sql` |
| 3 | 關掉前端開關：Vercel Production 刪除 `VITE_FEATURE_WRITING_COACH` 後重新部署，或在 Vercel 用 Instant Rollback 退回上一版 | 約 1–3 分鐘 | 路由消失，打開網址只看到「還沒開放」 | 保留 |
| 4 | 移除資料庫物件：**先執行 `supabase/ops/writing_expression_preserve.sql`**，再執行 `create_writing_expression_2_rpcs.rollback.sql`、`_1_tables.rollback.sql` | 立刻 | 功能完全移除 | 已複製到 `writing_expression_backup` schema |
| 5 | 之後要恢復：重新執行兩份 migration，再執行 `supabase/ops/writing_expression_restore.sql` | 立刻 | — | 放回原樣 |

### 5-3 回滾時怎麼保護新產生的學習資料

- 0–3 層都**不刪任何資料**：教材、推薦、學生收藏、筆記、練習紀錄原封不動。恢復後學生看到的一模一樣（本機驗收第 7、8 節實測）。
- 第 4 層會 DROP TABLE，所以一定要先跑**保全腳本**：
  - 8 張表完整複製到獨立的 `writing_expression_backup` schema，在同一個交易內完成，並核對筆數。
  - 學生與 API 都讀不到這個 schema。
  - 已經有備份時會停止，不覆蓋舊備份。
- 放回腳本只在新表是空的時候執行，並核對筆數。原作文已被刪除時會先停止，讓人決定怎麼處理。自動編號會接續，之後新增不會撞號。
- 學生收藏時存的是**快照**：老師取消發布或修改教材，都不會改變學生已收藏的筆記。

## 6. 其他影響檢查

### 6-1 既有 AI 作文批改

- 寫作教練的表、函式、路由都和作文批改分開：`/admin/writing-coach`、`/learn/student/writing-coach` 對比批改的 `/admin/writing`、`/learn/student/writing`。
- 不讀也不寫 `writing_analyses`、`writing_teacher_feedback`、`writing_teacher_reviews` 等批改資料表。只讀取 `writing_submissions`、`writing_texts` 的標題、題目、內文與學生。
- 共用的 `api/_lib/deepseek.ts` 只多記兩個欄位（實際服務的模型名稱、system fingerprint），批改的請求與結果不變。
- 寫作教練沒有新增 Vercel 函式，`api/` 仍是 12 支；`api/_lib/expression*` 沒有被任何現有函式匯入。
- 本機驗收第 9 節：整個流程跑完，作文與作文內容逐列比對沒變；既有觸發器照常運作。

### 6-2 GSAT、TOEIC、KIDS

- 三個網站是同一份程式碼，用 `VITE_APP_PRODUCT` 切換。寫作教練的開關 `VITE_FEATURE_WRITING_COACH` 和產品無關。
- **只在 GSAT 的 Vercel 專案設定這個開關**。TOEIC、KIDS 不設定，就不會出現路由。
- 資料庫是共用的：新函式在三個網站都存在，但每一次呼叫都要管理員或 `writing_coach` 授權，不受網站影響。
- 分支對共用程式碼的其他改動：
  - `src/App.tsx` 新增路由
  - `src/config/features.ts`、`gatedFeatures.ts` 新增開關與授權代號
  - 寫作教練專用元件
  - 影片課程的學生浮水印（`LessonPlayer.tsx`，之前完成的另一項工作，同樣在這個分支上，見第 9 節）
  - 十幾份舊 migration 的檔頭註解（staging 說明），只是註解

### 6-3 正式分支與 M1 分支

> 更新（第一階段）：實際上線改用只含寫作教練的上線分支，影片浮水印不上線，兩個原型頁只在本機開發出現。見 `14_CANARY_STAGE1_RELEASE_AND_DB_PREP.md`。

- `origin/main` 是分支的祖先；main 從分支點以後**沒有**新 commit，合併時不會有衝突。
- 分支比 main 多 21 個 commit，全部是新增或註解。合併後部署的內容如下：
  - 寫作教練：開關**關閉**時路由只顯示「還沒開放」，不呼叫任何 RPC。
  - 兩個管理員專用的原型頁 `/admin/ai-teaching/expression-lab`、`/admin/ai-teaching/concierge-lab`：只用虛構資料，不連資料庫，不受開關控制，只有管理員打得開。
  - 影片課程浮水印。

## 7. 正式站白名單上線方案與功能開關操作

### 7-1 三道閘（對應你的 8 點要求）

| 要求 | 怎麼做到 |
|---|---|
| 1. 保留功能開關 | 前端：`VITE_FEATURE_WRITING_COACH=on` 才有路由；資料庫：`writing_coach` 授權 |
| 2. 預設不開放 | 開關預設關；正式資料庫目前沒有任何 `writing_coach` 授權 |
| 3. 只有管理員與個別授權的測試帳號 | 老師端：`is_admin()`（只有網站擁有者）；學生端：`learn_feature_access` 個別授權（不要用整班授權） |
| 4. 不能靠直接網址或 API 繞過 | 網址：未授權只看到「還沒有對你開放」；API：每一支學生端 RPC 在資料庫裡再檢查一次，資料表本身沒有任何權限（本機驗收第 6 節） |
| 5. 每個請求驗證身分與權限 | 18 支 RPC 都先檢查登入、管理員或授權；只回本人的資料 |
| 6. 不影響既有批改 | 第 6-1 節 |
| 7. 出問題可以立刻關，不必關整個網站 | 第 5-2 節第 0–3 層 |
| 8. 先由你驗收，再開放 5–10 位學生 | 第 8 節 |

### 7-2 功能開關操作說明

| 我想要… | 做法 |
|---|---|
| 開放給某位學生 | 管理員後台「功能開放」→ 功能選「寫作教練」→ 搜尋學生 → 開放。立刻生效 |
| 關掉某位學生 | 同一頁 → 取消。立刻生效，資料保留 |
| 所有學生立刻停用 | 「功能開放」逐一取消；或在 SQL Editor 執行 `DELETE FROM public.learn_feature_access WHERE feature = 'writing_coach';` |
| 所有人（含老師）立刻停用 | SQL Editor 執行 `supabase/ops/writing_expression_emergency_off.sql`；恢復用 `_emergency_on.sql` |
| 網站上完全看不到 | Vercel → GSAT 專案 → Settings → Environment Variables → 刪除 Production 的 `VITE_FEATURE_WRITING_COACH` → Redeploy（約 1–3 分鐘）。或 Deployments → 上一版 → Instant Rollback |
| 重新打開 | 反向操作；資料都還在 |

> `VITE_FEATURE_WRITING_COACH` 是建置時的開關，改了要重新部署才生效。要「立刻」停用，請用授權或緊急 SQL。

## 8. 正式站白名單測試計畫

| 階段 | 誰 | 內容 | 通過條件 | 出問題 |
|---|---|---|---|---|
| A. 上線前 | 你 | 確認備份；選學生少的時段 | — | — |
| B. 資料庫 | 你批准後執行 | 執行兩份 migration；跑 runbook 的唯讀檢查（8 張表、權限矩陣） | 檢查全部符合 | 第 4 層回滾（剛建立，沒有資料） |
| C. 前端 | 你批准後執行 | 合併 main（開關關閉）→ 確認網站正常、作文批改正常 → 設定開關 → 重新部署 | 一般學生看不到；批改照常 | 刪開關／Instant Rollback |
| D. 你本人驗收 | 你＋1 個測試學生帳號（不是真實學生） | 用 canary 腳本把已保存的虛構教材匯入測試帳號（不花錢，作文設為草稿，不進批改佇列）→ 老師流程 → 授權測試帳號 → 學生流程 → 用另一個未授權帳號確認看不到 | runbook 檢查表全部打勾 | 第 0–3 層 |
| E. 小規模試用 | 5–10 位學生 | 你挑學生 → 「功能開放」個別授權 → 用真實作文產生教材（**付費，需另外批准預算**）→ 老師審核、發布 → 收集回饋 | 一週內沒有權限問題；學生能完成收藏與筆記；老師審核時間可以接受 | 撤銷授權 |
| F. 擴大 | 之後再議 | — | — | — |

每一個階段結束都回報給你，等你同意才進下一階段。

## 9. 待你批准的事項

| # | 事項 | 誰執行 | 備註 |
|---|---|---|---|
| 1 | **合併 M1 分支到 main**（Vercel 會自動部署正式站；寫作教練開關**關閉**） | 你批准後由我提 PR，你合併 | 會一起上線：影片課程浮水印、兩個管理員原型頁（第 6-3 節）。若只想上寫作教練，我可以另外整理 |
| 2 | **在正式資料庫執行兩份 migration** | 你在 SQL Editor 執行，或批准我用 Supabase 連接器執行 | 先確認備份；學生少的時段；執行後跑唯讀檢查 |
| 3 | **Vercel Production（只限 GSAT 專案）設定 `VITE_FEATURE_WRITING_COACH=on` 並重新部署** | 你 | TOEIC、KIDS 不設定 |
| 4 | **指定 1 個測試學生帳號**（不是真實學生），授權 `writing_coach` | 你 | — |
| 5 | **把已保存的虛構教材匯入測試帳號** | 你用 `scripts/writing-coach-canary.ts import-saved` 在本機執行（需要 service role key，不要貼在對話中）；或批准我透過 Supabase 連接器執行同樣的寫入 | 不呼叫 AI、不花錢；作文為草稿，不進批改佇列 |
| 6 | **你本人驗收通過後，開放 5–10 位學生** | 你在「功能開放」逐一授權 | 請用個別授權，不要整班授權 |
| 7 | **真實作文產生教材的付費額度** | 你決定 | 每篇最多 2 次 DeepSeek 呼叫；例如 10 位學生各 1 篇 ≈ 最多 20 次。目前**未批准** |
| 8 | 接受「請老師確認」旗標的工作量（每篇平均約 2 個，見 12 號文件第 3 節） | 你 | 可在階段 D 實際體驗後再決定 |
| 9 | LINE 仍只產生草稿、由老師複製 | — | 維持不變，不需要批准 |

**仍然不做的事**：沒有你的批准，不執行正式 migration、不部署、不合併 main、不新增付費 AI 呼叫、不傳送 LINE、不更動正式認證、金流與訂閱。
