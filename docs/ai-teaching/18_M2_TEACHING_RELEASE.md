# 寫作教練 M2：正式教學使用（網頁上產生進階表達）

> 2026-12-27 上線。這份文件同時是**操作指引**（第 1–6 節）與**上線紀錄**（第 7 節以後）。

## 1. 從哪個頁面操作

> **M2.1（2026-12-27）起，寫作教練整合進既有的單篇作文頁**，不再是另外進入的獨立功能。

| 要做的事 | 頁面 |
|---|---|
| 產生、審核、推薦、發布 | **作文收件匣** https://gsat.ilearn.blog/admin/writing → 點一篇作文 → 「**進階表達法**」頁籤（「作文批改」頁籤的 AI 批改下面也有同一張產生卡片） |
| 所有教材總覽、DeepSeek 用量 | https://gsat.ilearn.blog/admin/writing-coach |
| 開放／取消學生 | https://gsat.ilearn.blog/admin/feature-access →「寫作教練」 |
| 學生查看教材 | 學生自己的作文頁 →「**進階表達法**」頁籤（我的作文 → 點任何一篇已送出的作文） |
| 學生複習收藏 | 我的作文 →「**我的寫作筆記**」分頁 |

舊網址（`/admin/writing-coach/:essayId`、`/learn/student/writing-coach`、`/learn/student/writing-coach/:essayId`）仍可使用，會自動轉到上面的位置。

## 2. 替既有學生作文產生進階教材

1. 作文收件匣 → 點學生的作文（已經送出的舊作文也可以；不用學生重新送出，也不用重新 AI 批改）。
2. 切到「**進階表達法**」頁籤，按「**產生進階表達**」（或在「作文批改」頁籤 AI 批改下面的同一張卡片按）。
3. 卡片會顯示進度：「DeepSeek 正在閱讀作文…」，通常 20–30 秒。第一次結果沒通過品質檢查時，會自動顯示「正在自動修正…」再跑一次（這一篇最多 2 次呼叫）。**請留在這一頁直到完成。**
4. 完成後審核區直接出現在同一個頁籤的下方（在「作文批改」頁籤產生的話，按「**前往審核**」會切過來）。
5. 已經有教材的作文不會重複產生；「作文批改」頁籤的卡片顯示「**查看進階表達**」。
6. 需要重新產生時按「重新產生」→ 確認視窗說明「會建立新的草稿，已審核或發布的版本不會被修改或覆蓋」→「確認重新產生」。

會被擋下的情況（卡片會顯示原因，不會呼叫 DeepSeek）：
- 學生還沒送出（草稿）、照片作文還沒有文字內容
- 已經有教材
- 同一篇正在產生中
- 超過額度：每日 10 篇、每日 20 次、每篇每日 2 次（台灣時間，午夜重置）

如果 AI 批改做過，批改指出的錯誤原句會一起交給模型，讓它專心做「表達升級」而不是重複文法講解；沒做過批改也可以產生。

## 3. 審核及發布

都在作文批改頁的「進階表達法」頁籤，按鈕與 M1.6 驗收時相同（詳細見 `WRITING_COACH_OWNER_GUIDE.md` 第 3 節）：

1. 查看 AI 的改寫（每處原句 2–4 種）；**有疑慮的直接修改或刪除**。
2. 挑選要給學生的改寫。
3. 推薦 3–10 項，最重要的標「必學」。
4. 「預覽學生的學習清單」確認學生會看到什麼。
5. 「LINE 訊息草稿」只產生文字讓你複製，**系統不會傳送**。
6. 發布（可寫一句給學生的話）。

**版本**：重新產生過的作文，頁籤裡會顯示「這篇作文有 N 個版本」，可以切換。新草稿發布時，舊的已發布版本會自動封存（學生改看新版本）；在你發布之前，學生一直看到舊版本。學生已收藏的筆記不受影響。

## 4. 讓學生查看

1. https://gsat.ilearn.blog/admin/feature-access →「寫作教練」→ 搜尋學生 → **個別開放**。
2. 學生**不需要任何新網址**：打開「我的作文」→ 點自己已送出的作文 → 多了「**進階表達法**」頁籤（原本的作文、分數、講評、批改報告都在「作文與批改」頁籤，內容不變）。
3. 你發布教材後：「我的作文」卡片上出現「**新的進階表達**」，作文頁的頁籤上出現「**新教材**」；學生打開後提示消失（記在學生的裝置上）。
4. 已開放但還沒有教材的作文，頁籤顯示「老師還在準備這篇作文的進階表達」。
5. 學生收藏的用字、片語、句型集中在「我的作文」→「**我的寫作筆記**」，每一則可以點回來源作文。
6. 學生**只會看到**：自己的作文、已發布的教材、你挑選的內容。草稿、未挑選的改寫、AI 旗標、老師專用說明都看不到。
7. **沒有開放的學生**：作文頁和原本完全一樣，沒有頁籤、沒有筆記分頁；資料庫的權限檢查照舊。

## 5. 查看 DeepSeek 用量

https://gsat.ilearn.blog/admin/writing-coach 最上方：

- 今日：`呼叫次數/20`、`作文篇數/10`
- 「最近 14 天紀錄」：每天的篇數、呼叫次數、成功／失敗、Token（輸入／輸出），以及最近 50 次產生的作文、結果與失敗原因。

每次作文批改頁的卡片上也會顯示今日用量。

**調整上限**（Supabase SQL Editor，把數字改成想要的值）：

```sql
CREATE OR REPLACE FUNCTION public.writing_expression_quota()
RETURNS JSONB LANGUAGE sql IMMUTABLE SET search_path = ''
AS $$ SELECT '{"daily_essays": 10, "daily_calls": 20, "per_essay_calls": 2}'::jsonb; $$;
```

既有 AI 作文批改的每日上限（150 篇）是另一套，完全不受影響。

## 6. 停用功能

由輕到重：

| 目的 | 做法 | 影響 |
|---|---|---|
| 只停止產生（不再花錢） | 上面的 SQL 把三個數字都改成 `0` | 卡片顯示「已達上限」；審核、發布、學生查看照常 |
| 某位學生不能看 | `/admin/feature-access` 取消該學生 | 立即生效；筆記保留 |
| 所有學生不能看 | `DELETE FROM public.learn_feature_access WHERE feature = 'writing_coach';` | 老師端照常 |
| 全部停用（含產生、老師審核、學生） | Supabase SQL Editor 執行 `supabase/ops/writing_expression_emergency_off.sql` | 資料全部保留；恢復執行 `writing_expression_emergency_on.sql` |
| 網站上完全隱藏 | Vercel → mock-exam-ace → 刪除 `VITE_FEATURE_WRITING_COACH` → Redeploy | 卡片、頁面都消失，伺服器也拒絕產生；資料保留 |

---

## 7. 上線內容

| 項目 | 內容 |
|---|---|
| 程式 | PR（見第 10 節）合併 main，Vercel 自動部署 |
| API | 沒有新增函式（仍是 12/12）。`/api/analyze-writing` 多一個 `mode: "expression"`，邏輯在獨立模組 `api/_lib/expressionGeneration.ts`，不讀寫 `writing_analyses`、不佔用批改額度 |
| 資料庫 | `create_writing_expression_3_generation.sql`：1 張新表（生成紀錄）＋ 7 支新函式。純新增，沒有修改任何既有物件 |
| 前端 | 作文批改頁卡片、審核頁版本切換、教材清單的用量卡片 |
| Prompt／驗證器 | 沿用已驗收的 v3（`expr-v2-616294ae89e5`）與最新驗證器，未修改 |

### 伺服器端的檢查（每一次請求，依序）

1. JWT 有效、呼叫者是管理員、作文存在（`requireEssayAccess({ adminOnly })`，與 AI 批改相同）
2. 網站有開寫作教練（伺服器環境變數 `VITE_FEATURE_WRITING_COACH=on`；TOEIC、KIDS 一律拒絕）
3. 資料庫 `writing_expression_gen_reserve()` 以老師身分執行，`is_admin()` 再擋一次；並在同一個交易裡檢查：作文已送出、學生帳號存在、有文字內容、沒有進行中的工作、沒有既有教材（除非是確認過的重新產生）、三項額度；通過才預扣一次
4. 才呼叫 DeepSeek（金鑰只在伺服器端）
5. 驗證通過才存成**草稿**；結果只能由 service role 寫入

### 送給 DeepSeek 的內容

只有作文題目、題目說明、作文內容、AI 批改指出的錯誤原句。**不送**學生 id、email、姓名、學校等帳號資料。作文裡如果出現 email、電話、或學生帳號上的姓名，送出前換成 `[email]`、`[電話]`、`[姓名]`（審核頁的原句也會顯示佔位字）。這與既有 AI 作文批改送出的內容範圍相同（批改本來就把作文全文送給 DeepSeek）。

### 時間限制的設計

一次 DeepSeek 呼叫 16–31 秒（holdout 實測），兩次會超過 Vercel 60 秒上限，所以一個請求只呼叫一次；第一次沒通過時，伺服器回「需要修正」，前端自動送出第二個請求（帶著上一次的輸出與缺漏清單請模型修正）。holdout 15 篇第一次就全部通過。

## 8. 測試結果

| 測試 | 結果 |
|---|---|
| 資料層 `scripts/writing-coach-generation-db.ts`（本機 PostgreSQL）：權限、作文檢查、重複防護、接續、每篇／每日／篇數額度、跨日、逾時回收、重新產生不動已發布版本、用量、CASCADE、回滾與重複套用 | ✅ 全部通過 |
| 伺服器流程 `scripts/writing-coach-generation-api.ts`（正式的 `runExpressionGeneration` ＋ 本機資料庫＋假模型，不呼叫 DeepSeek）：第一次成功、修正後成功、兩次失敗、可重試錯誤、EXISTS、重新產生、學生被拒、沒有開關被拒、去識別化、錯誤原句、token 紀錄 | ✅ 全部通過 |
| 既有：M0／M1 資料層 87 條、回滾、lifecycle 65/65、validator 191、bank 25、lab 58 | ✅ 沒有退步 |
| `tsc`（api）、eslint（變更的檔案）、`preflight:vercel`（函式 12/12、授權關卡） | ✅ |
| 正式 build（開關開、開關關） | ✅；開關關的 build 中 `writing_coach` 為 `hidden`，卡片不會出現 |
| 畫面（本機 build ＋ 模擬資料，電腦／手機）：見 `screenshots/m2/` | ✅ 沒有頁面錯誤、手機沒有水平捲動 |

## 9. 正式資料庫 migration 紀錄

- 時間：2026-12-27 01:11 UTC（台北 09:11）起
- 檔案 SHA-256：`89585b0c168e7e11555bc5290e39559a2a6af5e0b6d8fd12dc30c20ea681cbd0`；回滾 `99ae93abe73c7a12ae8d584eabee40ace59bbc087b57ac9fc373397de5ffbebf`
- 套用前：無名稱衝突；依賴物件都在；既有 public 函式 193 支，指紋 `0738529d05d43e316e84b721914bb1df`
- 套用：第一次送出時誤刪了函式內的註解行（行為相同），隨即以原檔逐字重新套用（全部是 `IF NOT EXISTS`／`CREATE OR REPLACE`）。7 支新函式本體指紋 `0f485b8e9776f78c43d082eec45c2b3d`，與本機從檔案套用的結果**一致**
- 套用後：既有 193 支函式指紋不變（`0738529d…`）；寫作教練函式 25 → 32；新表 RLS 開、0 policy、anon／authenticated 0 授權、4 個索引；生成紀錄 0 筆；既有教材 15 份不變
- 權限（正式 API，以測試學生 A 登入實測）：`admin_essay_status`／`admin_usage`／`admin_get_set` 403、`gen_reserve` 403「只有管理員可以產生進階表達」、`gen_finish` 403、`quota` 403、直接讀新表 403；未登入 401
- 緊急停用腳本已加入 M2 的 4 支函式（本機實測：off → 老師無法產生；on → 恢復）

## 9.1 M2.1：整合進作文頁（2026-12-27）

- 學生：作文頁新增「作文與批改」／「進階表達法」頁籤；「我的作文」新增「我的寫作筆記」分頁、卡片上的新教材提示。
- 老師：作文批改頁新增「作文批改」／「進階表達法」頁籤；審核區（原 `/admin/writing-coach/:essayId`）整個搬進頁籤。
- 沒有資料庫變更、沒有新 API、沒有新 RPC；重用 `StudentExpressionView`、`TeacherExpressionReview`、`ExpressionBankPanel`、`ExpressionGenerateCard` 與既有 RPC。
- 原本的作文頁與批改頁內容逐字搬進第一個頁籤（自動比對：與上一版完全相同）。
- 「新教材」提示記在瀏覽器 localStorage（不新增資料表）。
- 測試（本機 build ＋ 模擬資料，`screenshots/m2.1/`）：已開放學生的頁籤、新教材提示、打開後消失、收藏、沒有教材的空白狀態、草稿沒有頁籤、筆記分頁與回到來源作文、舊網址轉址；**未開放學生沒有頁籤、沒有呼叫任何 `writing_expression_*` RPC**；老師在兩個頁籤產生、切換、重新產生與版本切換、舊網址轉址；沒開寫作教練的 build（TOEIC、KIDS 的設定）頁面完全不變、連授權查詢都不打；手機無水平捲動、無頁面錯誤。既有測試全部通過。

- 上線：https://github.com/nonstopjazz/mock-exam-ace/pull/166 （`4bdef28`）；修正 https://github.com/nonstopjazz/mock-exam-ace/pull/167 （`fb8c68b`：已有發布教材的作文也顯示頁籤——示範作文是以草稿狀態匯入的）。e2e 與三個 Vercel 部署皆 ✅。
- 正式站實測（2026-12-27，只用虛構測試帳號、只讀）：
  - 測試學生 A（已開放）：My Best Friend 作文頁有「進階表達法」頁籤與「新教材」提示；頁籤內有老師推薦的學習清單、逐句升級；未發布教材的草稿作文沒有頁籤；「我的寫作筆記」分頁正常；舊網址 `/learn/student/writing-coach` 轉到 `/learn/student/writing?tab=notes`；沒有頁面錯誤。
  - 測試學生 B（未開放）：作文頁沒有任何頁籤、「我的作文」沒有筆記分頁、**沒有呼叫任何 `writing_expression_*` RPC**。
  - gsat `enabled`、toeic／kids `hidden`，三站首頁 200。

## 10. 部署與上線後檢查

見 PR 與第 11 節（合併後補上）。

## 11. 尚未驗證、需要擁有者第一次操作確認

- **真實的 DeepSeek 產生**：這個環境不能用你的管理員帳號登入，所以「按下按鈕 → 呼叫 DeepSeek → 存成草稿」的完整路徑，第一次會由你親自執行。伺服器流程已用同一套程式＋假模型完整測過；DeepSeek 呼叫本身與 holdout 驗收使用相同的 prompt、參數與驗證器。
- 建議第一次挑一篇已完成 AI 批改的作文，確認卡片、用量紀錄、審核頁都正常，再開放學生。
