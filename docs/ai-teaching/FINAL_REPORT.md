# AI Teaching M0 · 最終報告

> Writing Coach & Teaching Concierge
> Branch `claude/eloquent-franklin-tl13n6`｜**未合併 main、未開 PR、未部署、未執行 migration、未呼叫 DeepSeek、未傳送 LINE**

---

## 1. 一句話總結

**作文進階表達法（P0）已完成：資料契約、Prompt、產生流程、資料庫、老師與學生介面原型、測試，可以直接打開來點。**
表達筆記（Task D）完成資料設計、原型與測試；教師 AI 秘書（Task E）完成規格、可測試的審核狀態機與審核介面原型；長期學習診斷（Task F）完成架構設計。
全部用虛構資料，沒有碰任何真實學生資料。

---

## 2. 已完成／未完成

| 任務 | 已完成 | 未完成（以及原因） |
|---|---|---|
| **A 系統盤點** (P0) | `01_SYSTEM_AUDIT.md`：11 個面向，每項標已完成／部分完成並附檔案行號 | 無法確認部分 migration 是否已上 production（只能讀 repo） |
| **B 研究** (P1) | `02_DEEPTUTOR_DSH_STUDY.md`：逐項 A/B/C/D 評等、授權分析 | — |
| **C 進階表達法** (P0) | 7 種類型、5–10 處 × 3–5 版本、學習單位萃取、JSON Schema、Prompt、驗證器（擋捏造／機械換字）、重試／去重／快取、provenance、migration、老師審核（檢視／編輯／刪除／新增／選擇／發布／複製 LINE／後續學習）、學生頁面（版本／展開解釋／收藏表達／收藏句型／寫筆記／比較） | **真實 API 端點**（避免觸發 Vercel 部署）；**用真模型量測品質與成本**（需你批准付費 API）；**接進既有作文報告頁** |
| **D 表達筆記** (P1) | 五個狀態、四種運用情況、兩層判斷（候選 ≠ 學會）、可追溯快照與 append-only 事件、原型、測試 | 運用判斷的 AI prompt；老師確認介面；練習題型 |
| **E 教師 AI 秘書** (P1) | 12 項能力對照現況、L1/L2/L3 規則、規則檢查、草稿→審核→（不）傳送 狀態機、審核佇列原型 | 任何傳送；家長相關能力（家長資料尚未暴露給 app） |
| **F 長期學習診斷** (P2) | 三層架構、現有 L1 盤點、L2/L3 資料表草案、7 項規格功能的現況與位置 | 依規格只做設計 |

---

## 3. 重要技術發現

1. **學生目前看到 AI 批改是「完成即可見」，沒有老師發布這一步。** 進階表達法是教材，所以另做了 DRAFT → PUBLISHED 流程。
2. **`is_admin()` 是寫死的單一 email，沒有多位老師的概念**；班級表沒有 `teacher_id`。
3. **LINE 程式碼完全不存在**；通知只有 Web Push（單字提醒、老師待批改摘要）。
4. **家長資料（`learn.guardian_links`）只在設計文件，沒有暴露給 app**；`/learn/parent` 是 mock。
5. **規格 Task F 提到的 7 項功能中，只有「寫作錯誤指紋」已存在**。Capability Map、12 週處方、知識漏洞、微型補救、錯題變形、介入成效**都還沒有**。
6. 閱讀作答資料很完整（作答時間、改答次數、第一個答案），但**沒有錯題本**。
7. 字卡有**三套並存的進度表**，SRS 是固定間隔（非 SM-2）。
8. **repo 接 Vercel，push 會產生 preview 部署** → 本次刻意不新增 `api/*.ts` 端點，只放 `api/_lib/` 函式庫。
9. DeepTutor（Apache-2.0）的可選依賴 PyMuPDF 是 **AGPL**；deepseek-harness **預設上傳對話內容**。兩者都不適合直接引入，只借設計。

---

## 4. 可重用的現有功能

| 現有 | 怎麼重用 |
|---|---|
| `api/_lib/deepseek.ts` 的 `callDeepSeek`、`DeepSeekError(retriable)` | 進階表達法直接呼叫 |
| `writingPrompts.ts` 的 prompt 內容指紋版本化 | 照抄：`EXPRESSION_PROMPT_VERSION` |
| `analysisContract.ts` 的 `quoteAppearsInEssay` | 擋捏造原句；未來運用判斷也用 |
| 驗證失敗 → 把問題回饋給模型重試（repair） | 照抄 |
| `create_writing_teacher_feedback.sql` 的安全模板 | 新的 6 張表、14 個函式完全照這個模板 |
| 每日上限 `writing_daily_analysis_cap()`、advisory lock、worker 自我串接 | 正式端點的設計依據 |
| 寫作錯誤指紋 RPC | Concierge 能力 3、6 與 L2 `RECURRING_ERROR` 的資料來源 |
| `learn_task_assignees` | Concierge 能力 2 |
| shadcn/ui + 設計 token（gsat-ui-design skill） | 所有原型畫面，沒有新增任何顏色 |
| `tests/preview` 的 vite harness 做法 | 新的 `vite.ai-teaching.config.ts` |

---

## 5. 修改的程式碼

**M0 共 39 個檔案，只有 2 個是既有檔案的修改**：

| 既有檔案 | 改了什麼 |
|---|---|
| `src/App.tsx` | +14 行：2 個 import、2 條 `RequireAdmin` 包住的原型路由 |
| `package.json` | 4 個 `verify:*` 指令 |

新增（依層次）：

- **共用邏輯** `api/_lib/`：`expressionContract.ts`、`expressionPrompts.ts`、`expressionUpgrade.ts`、`expressionBank.ts`、`conciergeContract.ts`
- **前端入口與原型資料層** `src/lib/ai-teaching/`：契約轉出、`expressionLabStore.ts`、`lineDraft.ts`、兩份 mock
- **畫面** `src/components/ai-teaching/expression/`（4 個）、`src/pages/admin/ExpressionLab.tsx`、`ConciergeLab.tsx`
- **資料庫** `supabase/migrations/create_writing_expression_{1_tables,2_rpcs}.sql` + 兩個 rollback（🛑 檔頭標「尚未經過審核，不要執行」）
- **測試** `scripts/verify-{expression-upgrade,expression-bank,expression-lab,concierge}.ts`、`supabase/tests/writing_expression_test.sql` + `run-expression-upgrade.sh`、`tests/ai-teaching/*` + `vite.ai-teaching.config.ts`
- **文件** `docs/ai-teaching/`：8 份文件、JSON Schema、10 張截圖

既有的批改流程、`writing_analyses`、認證、金流、訂閱：**一行都沒動**。StoryIsland：**沒碰**。

---

## 6. 架構決策與原因

| 決策 | 原因 |
|---|---|
| 進階表達法用**獨立資料表**，不寫進 `writing_analyses` | 規格要求不覆寫既有批改；兩者生命週期不同（批改自動可見，教材需發布） |
| **老師發布後學生才看得到** | 改寫是教材，AI 可能出錯；把關點放在老師 |
| AI 原始輸出**不可修改**，老師編輯另存 | 可追溯、可比對 AI 與老師差異，未來可用來改 prompt |
| 驗證器在**程式碼**裡擋，不只寫在 prompt | 模型不一定聽話；捏造原句、機械換字、虛構數字要確定性地擋掉 |
| 共用邏輯放 `api/_lib/`，前端 re-export | Vercel function 不能 import `src/`；沿用既有慣例 |
| 模型呼叫可注入（`caller`） | 完整流程能在不花錢的情況下測試 |
| **字面比對只產生候選，不改狀態** | 規格明確要求：不能只根據文字比對判定精熟 |
| 學生收藏時**凍結快照** | 老師之後改教材，學生筆記不會莫名其妙改變 |
| 狀態只升不降，用錯記成事件 | 一次失誤不抹殺過去的正確使用；老師仍看得到 |
| Concierge **所有等級都要核准**，`SEND` 程式上直接拒絕 | 沒有傳送管道；比起靠介面藏按鈕，在狀態機擋更可靠 |
| 核准只對一個版本有效 | 借鏡 deepseek-harness：防止「核准後偷改內容」 |
| 不新增 `api/*.ts` 端點 | push 會觸發 Vercel preview 部署，規格禁止部署 |
| 原型頁進正式路由但包 `RequireAdmin` | 你可以在 preview 部署上直接用管理員帳號打開；一般使用者進不去 |

---

## 7. 測試結果

| 測試 | 指令 | 結果 |
|---|---|---|
| 契約／驗證器／產生流程（假模型，含重試、修復、快取、去重）／prompt／schema 一致性／真模型回歸案例 | `npm run verify:expression-upgrade` | **87 / 87** |
| 表達筆記（候選偵測、狀態機、四種運用、時間順序） | `npm run verify:expression-bank` | **25 / 25** |
| 原型資料層與 LINE 草稿 | `npm run verify:expression-lab` | **19 / 19** |
| Concierge（等級、規則、狀態機、SEND 拒絕、紀錄） | `npm run verify:concierge` | **26 / 26** |
| SQL：權限、RLS、發布流程、學生隔離、append-only、rollback | `bash supabase/tests/run-expression-upgrade.sh`（本機拋棄式 Postgres 16） | **44 / 44**，rollback 無殘留 |
| UI 流程（老師→發布→LINE→學生→收藏→筆記→運用分析→審核佇列；手機寬度；console 錯誤） | `node tests/ai-teaching/validate.mjs` | **19 / 19** |
| ESLint（所有新檔案） | — | 無錯誤 |
| `npm run build` | — | 成功 |
| `tsc` | — | 新檔案 0 錯誤；既有檔案 20 個錯誤與本次無關（改動前後相同） |

**真模型評估（經你批准後補做，2026-12-26）**：15 篇虛構作文跑 DeepSeek，詳見 `07_DEEPSEEK_EVAL.md`。
第一輪：驗證器有一條規則太嚴（學習單位的詞形比對），已修正；強作文常出現平行替換。
第二輪（依你的指示：中高程度改用進階用字、片語、高級句型）：第一次就過 0/15 → **13/15**、兩次內 **15/15**；強作文的 C1 版本 0 → 10；
新增擋「拼出來的捏造數量」。每篇約 0.9–1 萬 token；單次呼叫平均 23 秒。

**沒有測到的**：真實 Supabase 上的 migration；真實學生資料。

---

## 8. 原型截圖

在 `docs/ai-teaching/screenshots/`：

| 檔案 | 內容 |
|---|---|
| `01-teacher-draft.png` | 老師端初始草稿（學生看不到） |
| `02-teacher-edit-select.png` | 編輯後顯示「AI 原本」、刪除淡化、已挑選高亮 |
| `03-line-draft.png` | LINE 訊息草稿 Dialog |
| `04-student-view.png` | 學生端：版本、展開解釋、收藏、學習單位 |
| `05-student-compare.png` | 比較版本表格 |
| `06-expression-bank.png` | 表達筆記（來源追溯、個人註記、狀態） |
| `07-usage-analysis.png` | 新作文運用分析（四種情況） |
| `08-mobile-student.png`、`09-mobile-teacher.png` | 手機 390px |
| `10-concierge-queue.png` | 教師 AI 秘書訊息審核佇列 |

**自己打開來點**（不用登入）：

```bash
npx vite --config vite.ai-teaching.config.ts
```

然後開 `http://127.0.0.1:5312/preview.html`（進階表達法）或 `http://127.0.0.1:5312/preview.html?page=concierge`（審核佇列）。
或在 Vercel preview 部署上用管理員帳號開 `/admin/ai-teaching/expression-lab`、`/admin/ai-teaching/concierge-lab`。

---

## 9. Git

Branch：`claude/eloquent-franklin-tl13n6`（已 push；**未合併、未開 PR**）

| Commit | 內容 |
|---|---|
| `a7fa4cd` | （本次任務之前）staging 說明 |
| `fe334ab` | （本次任務之前）影片浮水印 |
| `e0e9d83` | 盤點、研究、進階表達法契約與測試 |
| `3f83d3c` | migration（未執行）與本機 SQL 測試 |
| `9a397b7` | 進階表達法原型頁 |
| `de914aa` | Concierge 契約與審核佇列；文件 03、04 |
| `7a30ab6` | 文件 05、06、PROGRESS、FINAL_REPORT |

⚠️ 這個 branch 也包含前兩個與 M0 無關的 commit（staging 說明、浮水印）。若要分開合併，可以只挑 M0 的 commit。

---

## 10. 待你批准的事項

| # | 事項 | 我的建議 |
|---|---|---|
| 1 | **執行兩個 expression migration**（先 staging） | 先看 `03` 第 6 節與 SQL 檔，確認後在 staging 跑 |
| 2 | ~~呼叫 DeepSeek 跑虛構作文、改 prompt 再跑~~ **已完成**（見 07 第 6 節）。第二輪 prompt 可作為正式版起點 | — |
| 3 | **新增 API 端點**（會產生 Vercel preview 部署） | 先做老師手動按鈕 + feature flag，預設關閉 |
| 4 | **每日上限**（建議進階表達法 50 篇/日起步） | |
| 5 | **精熟門檻**：兩篇不同作文 + 至少一次老師確認 | |
| 6 | 學生是否看得到 C1 版本 | 建議預設不挑，老師可選 |
| 7 | 家長訊息永遠需要老師逐則審核（L3） | 建議永遠如此 |
| 8 | LINE Messaging API 串接（付費、需綁定流程、隱私告知） | 獨立專案，等家長綁定後再做 |
| 9 | 原型路由要不要留在正式 build（目前包在 RequireAdmin 裡，含虛構資料） | 上線前移除或改成接真資料 |

---

## 11. 下一階段建議（M1）

1. **品質實測**（需批准 #2）：真模型跑虛構作文 → 人工評分 → 調 prompt。
2. **上 staging**（需批准 #1、#3）：migration + 老師手動按鈕端點 + feature flag。
3. **把原型資料層換成 RPC**：`expressionLabStore` 每個函式對一個 RPC，畫面不用改。
4. **接進既有作文報告頁**：老師批改頁加「產生進階表達」，學生作文頁加「進階表達」分頁。
5. **運用判斷**：新作文批改後先跑免費的候選偵測，有候選才呼叫 AI，老師確認。
6. **Concierge 先做給老師的**：每日關注名單、課前情報（不需要 LINE、不需要家長）。
7. **`learning_facts` 先只放寫作**（錯誤指紋 + 表達運用），為 Capability Map 打底。
