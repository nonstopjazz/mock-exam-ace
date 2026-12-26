# GSAT Writing Coach M1 — Controlled Integration & Teaching Quality 最終報告

> 分支：`claude/eloquent-franklin-tl13n6`（未合併 main）
> 日期：2026-12-26
> 進度紀錄：`M1_PROGRESS.md`；staging 步驟與回滾：`M1_STAGING_RUNBOOK.md`

## 0. 一句話

staging 需要的三段流程都已完成並測過：**老師審核 → 學生學習 → 收藏到寫作筆記**。驗收重點是「學到能帶走的英文」，因此 M1 加了：可遷移的學習單位、教師推薦／必學、學生學習清單。
目前**還沒有**用新 prompt（v3）實際呼叫過 DeepSeek，所以教學品質的改善只在程式規則與虛構資料上驗證過，見第 6 節。

**這次沒有做的事**：沒有在 staging 或 production 執行 migration、沒有部署、沒有傳送 LINE、沒有新的付費 API 呼叫、沒有合併 main、沒有修改 StoryIsland、沒有改既有作文批改流程。

---

## 1. 教學品質改善（規格一）

| 要求 | 做法 | 位置 |
|---|---|---|
| 1. 保留 A2/B1/B2/C1 分級 | prompt 的程度政策保留（A2→B1 為主；B1 每處至少一個 B2；B2+ 可用 C1） | `api/_lib/expressionPrompts.ts` |
| 2. 不犧牲自然度 | prompt 新增「第一優先：自然」段落；倒裝、分裂句、句尾 which **各最多 2 則**，程式檢查超過就退回（`DEVICE_OVERUSE`） | `expressionChecks.ts` `deviceCounts` |
| 3. 不強求五版 | 每處 **2–4 個，通常 3 個**；1 個或 5 個都退回 | `VARIANT_COUNT`、`VARIANT_TARGET` |
| 4. 不放無意義平行替換、純文法修正 | 新檢查：`CORRECTION_ONLY`（只差 ≤3 個功能詞且標點骨架相同）、`PARALLEL_SWAP`（think/believe、avoid/reject、danger/risk 等 17 組同程度換字）→ 退回 | `isCorrectionOnly`、`parallelSwapIn` |
| 5. 語意強度檢查 | 五個面向：**可能性與確定性、數量及範圍、情緒程度、因果關係、論述強度**。改寫加強了確定性或論述強度、卻標「保留原意」→ 退回；其他面向 → 給老師看的旗標（附證據，例：「原句『maybe』→ 改寫『undoubtedly』」） | `semanticShifts` |
| 6. 原文沒有的數據不可直接發布 | 阿拉伯數字、拼出來的數量（thousands of…）、研究／統計／專家說法（according to research、studies show…）——**不論是否標「意思有調整」一律退回**（`UNSUPPORTED_DATA`）。原文沒有的專有名詞 → **擋發布旗標**：老師寫理由確認前，資料庫不允許挑選、推薦、發布 | 驗證器 + SQL CHECK |
| 7. 不過度依賴倒裝、分裂句、which | 同第 2 項 | |

**近似重複**（兩個版本只差 ≤2 個字）→ 給老師的旗標，不退回（擋了會讓模型為了湊數而改得更怪）。

### 檢查規則的校正

用第二輪存下的 **745 則不重複改寫**校正（不花錢），逐條看命中的句子、修掉誤判後的命中數：

| 規則 | 命中 | 備註 |
|---|---|---|
| 只是改錯（退回） | 13 | 例：w04 `she can't return it` → `she could not return it` |
| 同程度換字（退回） | 3 | 例：s01 `avoid` → `reject` |
| 近似重複（旗標） | 23 | |
| 確定性或論述強度變強、卻標保留原意（退回） | 5 | 加 `undoubtedly`／`definitely`、`I think` → `I firmly believe` |
| 拿掉 I think（軟訊號，只標旗標） | 16 | 個人喜好句拿掉 I think 常常沒問題，所以不退回 |
| 範圍變大（旗標） | 23 | 加了 all / every / always / never…（已排除 every day、all kinds of 等慣用語） |
| 情緒變強（旗標） | 13 | 例：`very worried` → `beside himself with worry` |
| 因果新增（旗標） | 17 | 原句已有 so / then / if 的不算 |

校正時修掉的誤判：`all kinds of`、`every single`、`very moved → deeply touched`（原句已有 very）、`so → therefore`、`study`（動詞）被當成「研究」、`Such changes would` 被當成倒裝、分詞構句被當成「只是改錯」。

**限制**：這些是字面規則，抓不到「不自然」「沒有變好」「意思偷偷變了」——這正是 AI Reviewer 要補的（第 4 節）。

---

## 2. 可遷移的學習單位（規格二）

學習單位新增四個欄位（schema `expr-v2`）：

| 欄位 | 內容 | 程式檢查 |
|---|---|---|
| `reusable_pattern` | 可套用的句型，例：`N + is like a double-edged sword` | 必填；固定字最多 10 個；固定部分必須出自某個改寫 |
| `pattern_explanation_zh` | 繁中說明為什麼好用 | 必填、中文 |
| `usage_constraints` | 1–3 條使用限制，例：「後面最好補一句說明利與弊各是什麼」 | 1–3 條、中文 |
| `transfer_examples` | **2–3 句、不同題目**的例句（附題目與翻譯） | 題目不可重複；例句要用到這個句型；**不可和原作文共用 4 個字以上的片段**；不可有研究／統計說法 |

學習單位本身（`text_en`）最多 6 個固定字，超過就退回（`LEARNABLE_TOO_LONG`）——避免「綁在原作文上的長句」。

例（虛構示範資料）：

```
N + is like a double-edged sword   雙面刃（有利也有弊）
  ・常用 be like / can be a double-edged sword
  ・後面最好補一句說明利與弊各是什麼
  ［網路購物］Online shopping is a double-edged sword for young people.
  ［運動明星］Fame can be a double-edged sword for young athletes.
```

---

## 3. 教師推薦功能（規格三）

| 要求 | 完成 |
|---|---|
| 標記必學表達 | 每個推薦項目可切換「必學／老師推薦」；學生清單必學排最前面 |
| 選擇 3–10 項 | 少於 3 項不能發布、第 11 項推薦會被拒絕（前端與資料庫兩層） |
| 修改中文說明與例句 | 老師版說明與例句（最多 3 句）存在推薦這一層；**AI 原始輸出不變**，畫面標示「老師改過說明」 |
| 產生學生專屬學習清單 | `learningList()`：老師預覽與學生頁用同一個函式；每項顯示句型、意思、說明、使用限制、換題目的例句、「出自你的原句」 |
| 產生可複製的 LINE 草稿 | 只複製、不傳送；稱呼由老師輸入（預設「同學」）；**不含學號、email、分數、作文全文**；超過 5000 字自動截斷 |
| 學生清楚辨認推薦項目 | 學習清單、逐句改寫、學習單位、寫作筆記四個地方都有「必學／老師推薦」標記 |
| 收藏到個人寫作筆記 | 收藏時凍結快照，**包含老師版說明、例句與推薦等級**；老師之後再改，筆記裡那一則不變 |

截圖：`docs/ai-teaching/screenshots/02a-teacher-recommend.png`、`02b-learning-list-preview.png`、`04a-student-learning-list.png`、`12-coach-admin-review.png`、`13-coach-student.png`、`14-coach-student-notebook-mobile.png`。

---

## 4. AI Reviewer（規格四，選配）

**已完成**：契約、prompt、研究腳本、人工標註。**尚未執行**（會花錢，需要你同意）。

- 五個面向與權重：自然度 30%、可遷移性 25%、升級幅度 20%、語意忠實 15%、程度適切 10%。每個面向 1–5 分，加權分數**由程式計算**（模型自己算加權常算錯）。
- 每則改寫：分數、問題種類（12 種，例：不自然、沒有變好、同程度換字、語意強度改變、硬套高級句型、無根據的事實）、建議（保留／修改／刪除）、一句中文說明。
- 畫面上一律附註：「**AI 分數僅供教師參考，不是客觀精準的教學評分；請以您的專業判斷為準。**」
- **不會自動對每篇作文執行**：資料庫只有 service_role 能寫入結果（`record_review`）；學生端完全拿不到。

### 用 15 篇第二輪結果做的研究設計

我逐篇讀了第二輪的最終輸出，人工標了 **28 則已知問題、26 則好版本**（`scripts/eval/reviewer-ground-truth.ts`，每則都用原文片段比對防止標錯）。

**先量程式規則能抓到多少（免費）：**

| 問題種類 | 程式規則抓到 |
|---|---|
| 語意強度改變 | 9 / 9 |
| 只是改錯 | 3 / 3 |
| 近似重複 | 1 / 1 |
| 同程度換字 | 2 / 4 |
| **不自然** | **0 / 6** |
| **沒有變好** | **0 / 4** |
| **意思偷偷變了** | **0 / 4** |
| 合計 | 18 / 28 |
| 好版本被誤標 | 1 / 26（w01 拿掉 I think，屬於只標旗標、不退回的軟訊號） |

結論：程式規則已經能處理「字面上看得出來」的問題；**剩下的 10 則（不自然、沒變好、意思變了）只有 Reviewer 有機會抓到**。要知道 Reviewer 實際抓得到幾則，需要跑一次：

```bash
REVIEWER_RUN_APPROVED=yes npm run eval:expression-reviewer -- --run
```

估計 **15 次呼叫，輸入約 3.4 萬、輸出約 3.7 萬 token**（粗估，實際以 DeepSeek 回傳為準）。結果會寫到 `docs/ai-teaching/eval/reviewer-<日期>/`，並與人工標註比對（抓到率、好版本誤判率、各問題種類）。

---

## 5. 測試報告（規格五）

### 5-1 第二輪 32 次呼叫的組成

| 類別 | 次數 | 說明 |
|---|---|---|
| 首次生成 | 15 | 15 篇各一次，prompt `expr-v1-1b54e83b3a9a`（倒數第二版） |
| 驗證失敗後的修正重試 | 8 | 同一輪、同一版 prompt，帶缺漏清單重試 |
| prompt 改版後重跑 | 8 | 第一輪未通過的 5 篇（m03、m04、s01、s02、s03）改用最終版 `expr-v1-47ae5327bee4`：首次 5 + 修正 3 |
| 其他測試呼叫 | 1 | 驗證器修改後，s03 單篇確認一次 |
| **合計** | **32** | 輸入 129,679、輸出 177,970 token |

### 5-2 逐篇

| 作文 | 呼叫次數（首次／修正／換版重跑／其他） | 輸入 token | 輸出 token | 成功那次的生成時間 | 最終採用的 prompt | 當時驗證結果 |
|---|---|---|---|---|---|---|
| w01 | 1（1／0／0／0） | 2,373 | 7,121 | 23.2 秒 | `expr-v1-1b54e83b3a9a` | 通過 |
| w02 | 1（1／0／0／0） | 2,349 | 5,969 | 17.4 秒 | `expr-v1-1b54e83b3a9a` | 通過 |
| w03 | 2（1／1／0／0） | 10,325 | 12,412 | 13.4 秒 | `expr-v1-1b54e83b3a9a` | 通過 |
| w04 | 1（1／0／0／0） | 2,351 | 5,954 | 18.4 秒 | `expr-v1-1b54e83b3a9a` | 通過 |
| m01 | 1（1／0／0／0） | 2,363 | 6,517 | 20.3 秒 | `expr-v1-1b54e83b3a9a` | 通過 |
| m02 | 2（1／1／0／0） | 9,725 | 10,837 | 12.3 秒 | `expr-v1-1b54e83b3a9a` | 通過 |
| m03 | 4（1／1／2／0） | 21,022 | 25,187 | —（當時未通過） | `expr-v1-47ae5327bee4` | 未通過＊ |
| m04 | 4（1／1／2／0） | 19,064 | 20,558 | —（當時未通過） | `expr-v1-47ae5327bee4` | 未通過＊ |
| m05 | 1（1／0／0／0） | 2,329 | 5,545 | 17.7 秒 | `expr-v1-1b54e83b3a9a` | 通過 |
| s01 | 4（1／1／2／0） | 19,907 | 23,033 | 25.1 秒 | `expr-v1-47ae5327bee4` | 通過 |
| s02 | 3（1／1／1／0） | 12,321 | 17,806 | 22.4 秒 | `expr-v1-47ae5327bee4` | 通過 |
| s03 | 4（1／1／1／1） | 13,886 | 19,789 | 16.7 秒 | `expr-v1-47ae5327bee4` | 通過 |
| e01 | 2（1／1／0／0） | 6,973 | 5,388 | 11.3 秒 | `expr-v1-1b54e83b3a9a` | 通過 |
| e02 | 1（1／0／0／0） | 2,318 | 5,588 | 33.3 秒 | `expr-v1-1b54e83b3a9a` | 通過 |
| e03 | 1（1／0／0／0） | 2,373 | 6,266 | 20.4 秒 | `expr-v1-1b54e83b3a9a` | 通過 |
| **合計** | **32（15／8／8／1）** | **129,679** | **177,970** | | | |

＊ m03、m04 當時是被「學習單位必須出自改寫」的比對規則擋下（`LEARNABLE_NOT_IN_SOURCE`）。這條規則隨後放寬（容許冠詞、`sb./sth.` 等寫法差異），用**放寬後的驗證器重驗存下來的輸出**才通過。07 報告的「15 / 15 兩次內通過」是重驗結果，不是當時線上的結果。
「成功那次的生成時間」只算通過的那一次呼叫；需要修正的作文，學生實際等待時間是兩次相加（例：w03 約 34.9 秒）。

**平均每篇**：2.13 次呼叫；輸入約 8,645、輸出約 11,865 token。只看第一次就通過的作文：1 次呼叫、輸入約 2,350、輸出約 6,100 token。

### 5-3 模型版本與費用

- **模型**：只記錄到別名 `deepseek-chat`。當時沒有保存 API 回傳的 `model` 與 `system_fingerprint`，**無法確認實際的模型版本**。建議 M2 在 `callDeepSeek` 的量測紀錄加上這兩欄（那支程式也被既有作文批改使用，M1 刻意不動它）。
- **費用**：repo 的規則是不把單價寫死在程式裡（`VITE_DEEPSEEK_PRICE_INPUT_PER_M`／`_OUTPUT_PER_M`）。每篇的費用 = 輸入 token × 輸入單價 ＋ 輸出 token × 輸出單價（÷ 1,000,000）。**實際扣款請以 DeepSeek 後台的帳單為準**：後台同時會反映快取命中的折扣，這是本機量測算不出來的。

### 5-4 🛑 不是單一版本的端到端驗證

第二輪 15 篇中，**10 篇（w01–w04、m01、m02、m05、e01–e03）用的是倒數第二版 prompt** `expr-v1-1b54e83b3a9a`，5 篇用最終版 `expr-v1-47ae5327bee4`。兩版只差一行（「寧缺勿濫」），但**嚴格說，第二輪的結果不是任何單一版本 prompt 的端到端驗證**。

而且 M1 又把 prompt 改成了 **v3（`expr-v2-616294ae89e5`）**，輸出格式也換成 `expr-v2`（新增可遷移欄位、2–4 個版本）。**v3 還沒有實際呼叫過 DeepSeek**，目前的品質判斷來自：
1. 用第二輪的 745 則改寫校正程式規則（第 1 節）；
2. 虛構示範資料通過完整驗證；
3. 134 項驗證器測試。

要確認 v3 在真實模型上的表現（版本數是否穩定在 3、可遷移欄位是否合格、退回率），需要用同樣 15 篇**單一版本**跑一次（約 15–30 次呼叫）。

---

## 6. 整合與安全（規格六）

| 要求 | 狀態 |
|---|---|
| 1. 與既有批改流程獨立 | 新表、新函式、新路由；不讀寫 `writing_analyses` 等批改資料；`/admin/writing` 與 `/learn/student/writing` 沒有改 |
| 2. 功能旗標 | 兩層：建置旗標 `VITE_FEATURE_WRITING_COACH=on`（預設關，路由不存在）＋ 資料庫逐人授權 `writing_coach`（後台「功能開放」頁可勾選）。學生端每一支 RPC 在資料庫裡再檢查一次 |
| 3. 老師審核後才發布 | 發布前學生看到 `null`；發布條件：至少挑一則改寫、推薦 3–10 項、挑選的改寫沒有待確認事實 |
| 4. 學生資料與教師權限隔離測試 | 本機 PostgreSQL **87 條 SQL 測試**全部通過，包括：學生 A／B 互相讀不到、不能收藏別人的內容、不能改別人的筆記；學生與未登入者不能呼叫老師函式；學生拿不到 AI 原始輸出、品質旗標、事實確認紀錄、Reviewer 結果、草稿；旗標關閉時學生每支函式都被拒絕、老師仍可用；8 張表沒有任何直接權限 |
| 5. staging migration 與回滾計畫 | `M1_STAGING_RUNBOOK.md`：前置檢查、執行順序、唯讀驗證 SQL、staging 功能與隔離檢查清單、四層回滾、production 注意事項。回滾腳本本機驗證可乾淨執行 |
| 6–11 | 沒有執行任何正式環境 migration、沒有部署、沒有傳送 LINE、沒有新的付費 API 呼叫、沒有合併 main、沒有修改 StoryIsland |

其他：
- **沒有新增 `api/*.ts`**（Vercel 函式維持 12 個）。staging 的教材由 `scripts/writing-coach-staging.ts` 產生：只接受 gsat-staging 的網址（其他一律拒絕）；`seed` 用虛構資料、不呼叫 AI；`generate` 會呼叫付費 API，必須設定 `WRITING_COACH_GENERATE_APPROVED=yes`。
- M0 的兩份 migration 從未在任何環境執行過，所以**直接改寫**而不是另開 ALTER（檔頭有註記）。

---

## 7. 驗證總表

| 項目 | 結果 |
|---|---|
| `npm run verify:expression-upgrade`（驗證器、偵測規則、prompt、schema） | 134 通過 |
| `npm run verify:expression-lab`（推薦、事實確認、學習清單、LINE 草稿） | 56 通過 |
| `npm run verify:expression-bank` | 25 通過 |
| `npm run verify:concierge` | 26 通過 |
| `bash supabase/tests/run-expression-upgrade.sh`（本機 PostgreSQL） | SQL 87 條 + 前後端契約 12 條通過，回滾乾淨 |
| `tests/ai-teaching/validate.mjs`（原型完整流程，Playwright） | 全部通過 |
| `tests/ai-teaching/validate-coach.mjs`（接 RPC 的正式頁，餵本機資料庫的真實輸出） | 13 項通過，含手機寬度 |
| `npm run build` | 成功 |
| eslint（變更檔案） | 0 錯誤 |

---

## 8. 需要你決定的事

1. **跑一次 AI Reviewer 研究**（15 次呼叫，約輸入 3.4 萬／輸出 3.7 萬 token）：看它能不能抓到程式規則抓不到的 10 則「不自然／沒變好／意思變了」。
2. **用 prompt v3 把 15 篇重新產生一次**（單一版本端到端，約 15–30 次呼叫）：補上第 5-4 節的缺口。
3. **在 staging 執行 migration**（依 `M1_STAGING_RUNBOOK.md`），並在 Vercel Preview 開 `VITE_FEATURE_WRITING_COACH=on` 做實機驗收。

建議順序：2 → 1（Reviewer 研究最好用 v3 的輸出）→ 3。三件都還沒做，等你同意。
