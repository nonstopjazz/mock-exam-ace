# 04 · 個人寫作表達筆記（Personal Writing Expression Bank）

> M0 範圍：資料設計、狀態機、原型、測試。
> 程式：`api/_lib/expressionBank.ts`（純函式）、資料表 `writing_expression_bank_items` / `writing_expression_bank_events`（migration 未執行）。
> 原型：Expression Lab 的「表達筆記」與「新作文運用分析」分頁。截圖 `06-expression-bank.png`、`07-usage-analysis.png`。

---

## 1. 核心立場：**字面出現 ≠ 學會**

學生在新作文裡寫出 `a valuable tool for`，可能是：

1. 真的學會了，自己想到要用；
2. 老師在作業說明裡提示過；
3. 用了但用錯（`Not only they help…` 沒有倒裝）；
4. 剛好原本就會、跟這次教材無關；
5. 直接從上一篇抄過來。

只用字串比對會把 1–5 全部算成「學會」。所以設計成**兩層**：

```
第一層：detectUsageCandidates()   ← 程式，便宜、可重跑
        只回答「這句話可能用到了」，輸出 候選句 + 比對方式 (EXACT / FRAGMENTS / LOOSE)
        ↓
第二層：UsageJudgement            ← AI 判斷 + 老師確認（M0 用寫死的示範判斷）
        回答「用對了嗎？是自主的嗎？」，必須附中文理由
        ↓
只有第二層會改變學習狀態
```

畫面上明確標示「有候選但尚未判斷——不會改變學習狀態」。

---

## 2. 五個學習狀態

| 狀態 | 中文 | 怎麼進入 | 誰能推進 |
|---|---|---|---|
| `EXPOSED` | 已接觸 | 教材發布、學生打開過 | 系統 |
| `SAVED` | 已收藏 | 學生按收藏 | 學生 |
| `PRACTICED` | 已練習 | 完成一次練習（M0 原型：按「我練習過了」） | 學生 |
| `APPLIED` | 自主運用 | 一篇**新**作文中有一次「自主正確使用」的判斷 | 判斷（AI/老師） |
| `MASTERED` | 已精熟 | **兩篇不同作文**都自主正確使用，且**至少一次由老師確認** | 判斷，且需老師 |

規則（`deriveStatus` / `applyBankEvent`）：

- **狀態只升不降**（「用錯一次」不會把精熟打回去，而是記成事件，讓老師看到）。
- 學生自己的動作（收藏、練習）**最多只能到 PRACTICED**。
- 能算進 APPLIED/MASTERED 的「自主使用」必須同時符合：
  - 不是出現在**來源作文**本身（那是教材的出處，不是運用）；
  - 有判斷理由；
  - 作文提交時間 **≥ 收藏時間**（收藏之前就會用，不算這次學會的）。
- `MASTERY_RULE = { minDistinctEssays: 2, minTeacherConfirmed: 1 }`——設成常數，門檻要調整只改一處。**這個門檻需要你決定**（見 FINAL_REPORT 待批准事項）。

這個設計借鏡 DeepTutor 的 Mastery Path：它把每次作答標成「獨立 / 有提示」，且一次答對最多算 0.5、兩次最多 0.8。我們的版本更保守（要求跨作文 + 老師確認），因為作文的「用對」比選擇題難判斷得多。

---

## 3. 四種運用情況（題目要求要區分）

| 代碼 | 中文 | 例子（mock 第二篇作文〈The Value of Club Activities〉） |
|---|---|---|
| `SEEN_ONLY` | 曾經看過 | 收藏了 `stay in touch with`，新作文沒用到 |
| `USED_INCORRECTLY` | 用了但不正確 | `Not only they help us…`（缺倒裝）；`instead of study`（應為 studying） |
| `USED_WITH_PROMPT` | 在提示下使用 | `double-edged sword`（示範：假設作業說明有提示） |
| `USED_AUTONOMOUSLY` | 自主正確使用 | `a valuable tool for`、`so nervous that`、`Used wisely, …` |

`usageKindFor(ref, essayId, judgements)` 在沒有判斷時一律回傳 `SEEN_ONLY`——**寧可少算，不要多算**。

「提示下使用」怎麼知道？正式版需要知道作業說明的內容。目前的作文題目資料（`writing_texts`）有題目與說明文字，
判斷時可以把它一起給 AI。**M0 沒有做這一段**，是寫死的示範。

---

## 4. 可追溯性

每一則筆記都存：

| 欄位 | 用途 |
|---|---|
| `target_type` + `target_id` | 指回哪一則改寫或學習單位 |
| `snapshot` (JSONB) | **收藏當下**的內容凍結。老師之後再改教材，學生筆記不會跟著變 |
| `source_essay_id` + 原句 | 出自哪篇作文的哪一句 |
| `saved_at` | 判斷「是不是收藏後才學會」的基準 |
| `review_state = TEACHER_APPROVED` | 只有老師發布過的內容才收得進來（RPC 檢查） |
| `personal_note` | 學生自己的註記 |
| `writing_expression_bank_events` | **只能新增**（append-only trigger）：SAVED / NOTE_UPDATED / PRACTICED / REVIEWED / USAGE_JUDGED / STATUS_CHANGED |

`USAGE_JUDGED` 事件必須帶 `usage_kind`、`judged_by`、`essay_id`（CHECK 約束），所以每一次狀態升級都查得到是哪篇作文、誰判斷的。

重複收藏：partial unique index（學生 + 改寫、學生 + 學習單位）→ RPC 回傳既有那一筆，不會重複。
取消發布：學生已收藏的筆記保留（快照已凍結），但教材頁看不到了。

---

## 5. 測試

| 測試 | 結果 |
|---|---|
| `npm run verify:expression-bank`（候選偵測、狀態機、四種情況、時間順序、來源作文排除） | 25/25 |
| `npm run verify:expression-lab`（收藏快照、重複收藏、練習上限） | 19/19 |
| SQL：學生只能收藏已發布已挑選的內容、不能收別人的、事件 append-only | 包含在 44 項中 |
| Playwright：收藏 → 筆記出現 → 個人註記顯示 → 運用分析四種情況都出現 | 通過 |

---

## 6. 還沒做（下一階段）

1. **運用判斷的 AI prompt**：輸入＝學生收藏的 learnables + 新作文 + 作業說明 + 候選句；輸出＝每個候選的 `usage` + `reason_zh`。驗證：候選句必須逐字在新作文中（沿用 `quoteAppearsInEssay`）。
2. **老師確認介面**：在批改頁看到「這篇作文用到了 3 個之前學過的表達」→ 一鍵確認或改判。
3. **練習**：目前只有「我練習過了」按鈕。可以接既有的 SRS／填空題型，但既有 SRS 是固定間隔（見 01 盤點），要不要共用需要決定。
4. **觸發時機**：建議在新作文批改完成後，由 worker 自動跑第一層候選偵測（免費），只有有候選時才呼叫 AI 判斷（省錢）。
