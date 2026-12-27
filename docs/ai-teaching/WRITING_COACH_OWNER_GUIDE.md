# 寫作教練 —— 擁有者操作指引（M1.6 正式站白名單驗收）

> 帳號密碼**不在這份文件**，也不在 Git。見下方「測試帳號」。

## 0. 還差一步：開啟 GSAT 的功能開關（只有你能做）

這個環境沒有 Vercel 的權限，所以這一步要你本人操作，大約 2 分鐘：

1. Vercel → 專案 **mock-exam-ace**（gsat.ilearn.blog）→ **Settings → Environment Variables**
2. **Add New**：Key `VITE_FEATURE_WRITING_COACH`，Value `on`，Environment **只勾 Production**
3. **Deployments** → 最新一筆 Production → 右側「⋯」→ **Redeploy**（不需要勾 build cache）
4. **toeic-ilearn-blog、kids-ilearn-blog 兩個專案不要設定。**

部署完成後告訴我，我會檢查三個網站的 bundle（GSAT 要是 `enabled`，TOEIC/KIDS 要維持 `hidden`），並在正式網站上重跑學生端的截圖。

開關打開之前，下面的網址都會顯示「寫作教練還沒有開放」。這是正常的。

## 1. 入口在哪裡

網站選單**刻意沒有**寫作教練的入口（白名單階段不讓一般學生看到）。請用直接網址，建議加入書籤。

| 誰 | 網址 | 說明 |
|---|---|---|
| 老師（你） | https://gsat.ilearn.blog/admin/writing-coach | 教材清單；點一篇進入審核頁 |
| 學生 | https://gsat.ilearn.blog/learn/student/writing-coach | 老師發布的教材＋我的寫作筆記 |
| 授權／撤銷 | https://gsat.ilearn.blog/admin/feature-access | 後台首頁 `/admin` 的「功能開放」卡片 |

後台首頁 `/admin` 目前沒有「寫作教練」卡片，請直接輸入上面的網址。

## 2. 測試帳號

| 帳號 | 用途 | 權限 |
|---|---|---|
| `wc-canary-a@example.com` | 已授權的虛構學生 | 有寫作教練授權；名下 15 篇虛構作文 |
| `wc-canary-b@example.com` | 未授權的虛構學生 | 沒有授權；用來確認權限隔離 |

- **密碼**在這個雲端工作階段的暫存檔：`/tmp/claude-0/s/706509895601/scratchpad/wc-canary-credentials.txt`（只有你能在 Claude app 開啟）。請存進你的密碼管理工具；暫存檔在工作階段結束後會消失。
- 登入方式：https://gsat.ilearn.blog/login → 「登入」分頁 → 輸入 email 與密碼。
- `example.com` 收不到信，所以不能用「忘記密碼」。如果密碼遺失，跟我說，我會重設（只傳雜湊值，不傳明碼）。
- 這兩個帳號的顯示名稱是「【測試】寫作教練學生A／B」，作文標題都以「【寫作教練驗收】」開頭。

**老師端請用你自己的帳號登入。** 正式站的管理員判斷寫死為你的 email，所以沒有建立測試老師帳號（那要改 `is_admin()`，不在這次批准範圍內）。

## 3. 老師完整操作步驟（電腦版建議）

1. 用你的帳號登入 → 打開 `/admin/writing-coach`。
2. 教材清單會有 15 份「【寫作教練驗收】…」：
   - 2 份**已發布**：My Best Friend、My Weekend（我已用你的身分跑過一次完整流程）
   - 13 份**草稿**：留給你親自操作
3. 點一份**草稿**進入審核頁：
   1. **查看 AI 進階表達**：每一處原句下有 2–4 種改寫。旗標只有老師看得到。
   2. **修改改寫與中文說明**：點改寫旁的編輯 → 改英文、中文翻譯、教學重點 → 儲存。
   3. **挑選**要給學生的改寫；不要的可以刪除。
   4. **推薦**：在要推薦的項目按「推薦」，至少 3 項、最多 10 項；可標「必學」；可改推薦說明與例句、調整順序。
   5. **學生預覽**：推薦區的「**預覽學生的學習清單**」按鈕（老師看到的就是學生看到的同一個畫面）。
   6. **LINE 訊息草稿**：推薦區下方「LINE 訊息草稿」，只會產生文字讓你複製（「已複製，可以貼到 LINE（系統不會自動傳送）」），**不會傳送**。
   7. **發布**：可以寫一句給學生的話。發布後不能再改；要改請先「取消發布」。
4. **查看學生收藏紀錄**：打開已發布的 My Best Friend 或 My Weekend，在「**學生後續學習**」區塊看測試學生 A 收藏了哪些項目（目前 My Best Friend 推薦 4 項、已收藏 2 項）。

## 4. 學生完整操作步驟（手機、電腦都可以）

1. 用 `wc-canary-a@example.com` 登入 → 打開 `/learn/student/writing-coach`。
2. 「老師發布的教材」分頁：點一份教材。
3. 最上面是**老師推薦的學習清單**：「必學」排最前面，下面是老師的說明與出自你的原句。
4. 「逐句看升級寫法」：每一處按「**看解釋**」展開，看中文翻譯、為什麼更好、什麼時候用。
5. 「可以帶到下一篇作文的表達」：句型和搭配詞，附**跨主題例句**。
6. 按「**收藏**」把片語或句型存進筆記；按「**寫筆記**」可以收藏時順便寫自己的筆記。
7. 右上角「**我的寫作筆記**」：看所有收藏、學習狀態、自己的筆記。
8. 換 `wc-canary-b@example.com` 登入同一個網址：應該看到「寫作教練還沒有對你開放，請聯絡老師。」

截圖：`docs/ai-teaching/screenshots/m1.6/`（目前是 main 程式碼開啟開關、連正式資料庫的本機建置；開關上線後會換成正式網站的截圖）。

## 5. 授權或撤銷指定學生

**後台操作（建議）**：`/admin/feature-access` → 寫作教練 → 搜尋學生 → 個別開放／取消。白名單階段請用**個別授權**，不要用整班授權，方便單獨關閉。

撤銷**立即生效**（驗收時實測：學生下一次操作就被拒絕，不需要重新登入）。學生已收藏的筆記會保留，重新授權後都還在。

**SQL（Supabase SQL Editor，緊急時）**：

```sql
-- 撤銷某一位學生
DELETE FROM public.learn_feature_access
 WHERE feature = 'writing_coach'
   AND student_id = (SELECT id FROM auth.users WHERE email = '學生的 email');

-- 所有學生立刻停用（老師不受影響）
DELETE FROM public.learn_feature_access WHERE feature = 'writing_coach';

-- 學生與老師全部停用：執行 supabase/ops/writing_expression_emergency_off.sql
-- 恢復：supabase/ops/writing_expression_emergency_on.sql（驗收時實測過：停用與恢復各一次）
```

## 6. 清除全部測試資料

刪除兩個測試帳號就會連帶刪除它們的全部資料：作文、作文內容、教材、筆記、筆記紀錄、授權。已在正式資料庫用「交易後撤回」的方式演練過，只會刪到測試資料。

```sql
BEGIN;
-- 1. 刪除測試帳號（連帶刪除 15 篇作文、15 份教材、筆記與授權）
DELETE FROM auth.users
 WHERE email IN ('wc-canary-a@example.com', 'wc-canary-b@example.com')
   AND raw_user_meta_data->>'wc_canary' = 'true';
-- 2. public.users 沒有跟著 auth.users 連帶刪除，要另外刪
DELETE FROM public.users WHERE email IN ('wc-canary-a@example.com', 'wc-canary-b@example.com');
-- 3. 確認：三個數字都要是 0
SELECT (SELECT count(*) FROM auth.users WHERE email LIKE 'wc-canary-%@example.com') AS accounts,
       (SELECT count(*) FROM public.writing_submissions WHERE title LIKE '【寫作教練驗收】%') AS essays,
       (SELECT count(*) FROM public.writing_expression_sets) AS coach_sets;
COMMIT;
```

`coach_sets` 是 0 的前提是沒有真實學生的教材。開放真實學生之後，只看前兩個數字即可。

## 7. 關閉功能開關（回到隱藏）

Vercel → mock-exam-ace → Environment Variables → 刪除 `VITE_FEATURE_WRITING_COACH` → Redeploy。資料都會保留。
