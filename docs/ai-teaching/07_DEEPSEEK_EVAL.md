# 07 · 進階表達法：DeepSeek 真模型評估（2026-12-26）

> 經你批准後執行。15 篇**虛構**作文（`scripts/eval/expression-essays.ts`），走正式的 `generateExpressionUpgrade` 流程：
> 同一個 prompt（`expr-v1-11296ae99703`）、同一個驗證器、最多 2 次嘗試、`deepseek-chat`、temperature 0.4、max_tokens 8000。
> 原始結果：`eval/2026-12-26/results.json`（15 篇）、`eval/2026-12-26-rerun/results.json`（7 篇重跑，保留了失敗時的模型原始輸出）。
> 重現：`NODE_USE_ENV_PROXY=1 DEEPSEEK_API_KEY=... npx tsx scripts/eval-expression-upgrade.ts`

---

## 1. 結論

| 問題 | 答案 |
|---|---|
| 驗證器是不是擋太多？ | **是，有一條規則太嚴。** 第一輪 15 篇中 7 篇失敗，第一次嘗試 0 篇通過。主因「學習單位不在改寫中」，25 次裡有 24 次是誤擋（學習單位寫成字典形式 take its toll，改寫裡是 took its toll）。**已修正**並加回歸測試。用新驗證器重驗存下來的失敗輸出：10 次中 6 次通過，剩下 4 次是真的模型錯誤；7 篇重跑全部會在第 2 次嘗試內通過。 |
| 教學品質如何？ | **弱、中程度作文：大致可用，很多版本老師可以直接挑。強作文：常出現「平行替換」甚至「改差」，需要老師把關。** 詳見第 3 節。 |
| 一篇多少錢？ | 第一次嘗試平均 **輸入 1.6k、輸出 5.9k token**；需要修正時再加約 **輸入 4–8k、輸出 6k**。估計平均每篇 **約 1–1.5 萬 token**（輸出占大多數）。實際金額請看 DeepSeek 後台今天的帳單，本次共 46 次呼叫（見第 4 節）。 |
| 多久？ | 單次呼叫平均 24 秒，最長 39 秒。**加上一次修正會超過既有 worker 的 50 秒期限** → 正式版每次嘗試要拆成獨立的工作步驟。 |
| 有沒有捏造？ | 驗證器沒有擋到任何捏造原句或虛構數字；也沒有任何 quality flag。人工閱讀未發現捏造事實（含數字與專有名詞的 e02 也沒有）。 |

---

## 2. 驗證結果

### 第一輪（15 篇，舊驗證器）

| | |
|---|---|
| 通過 | 8 / 15 |
| 第一次嘗試就通過 | **0 / 15** |
| 呼叫次數 | 30 |
| 問題種類（所有嘗試合計） | LEARNABLE_NOT_IN_SOURCE 19、MECHANICAL_SWAP 4、REWRITE_SAME_AS_SOURCE 3、COUNT_OUT_OF_RANGE 1、DUPLICATE_SOURCE 1 |

### 根本原因：學習單位的比對太嚴

| 學習單位（字典形式） | 改寫裡的寫法 | 舊驗證器 |
|---|---|---|
| take an unexpected turn | our trip **took** an unexpected turn | ✗ 誤擋 |
| support **one's** family | support **our** family | ✗ 誤擋 |
| What matters most to me is that ... | What matters most to me**, though,** is that | ✗ 誤擋 |
| fail to meet ... needs（COLLOCATION 也用了 ...） | fail to meet students' needs | ✗ 誤擋 |
| do away with | be **done** away with | ✗ 誤擋 |
| people in need | help **patients** in need | ✗ **正確擋下**（真的錯） |

### 修正（`api/_lib/expressionContract.ts` 的 `learnableAppearsIn`）

- 所有 kind 都接受 `...`／`…`／`...ing`／`[ ]`／`sb`／`sth`／`one's`／`someone`／`something`／中文說明當作可替換處。
- 每個字做粗略詞形還原（不規則動詞表 + 去 -ing／-ed／-s／-e）。
- 片段內最多允許插入 2 個字；片段要依序出現。
- `people in need` ↔ `patients in need`、`burn the midnight oil` ↔ 完全不同的句子 → 仍然擋。
- `verify:expression-upgrade` 新增 14 個回歸案例（全部取自這次的真實輸出），共 73 項全過。

### 用新驗證器重驗（不花錢，重跑存下的失敗輸出）

| 嘗試 | 舊 | 新 |
|---|---|---|
| w01 #1、#2；w02 #2；w03 #1；s02 #1、#2 | 學習單位誤擋 | **通過** |
| w02 #1 | | 改寫與原句一字不差（真錯） |
| m02 #1 | | 標成論述發展卻沒標「發展了觀點」（真錯） |
| e01 #1 | | people in need 引用錯改寫（真錯） |
| e02 #1 | | 兩則只換一個字（allows→offers 標搭配詞、If→Once 標修辭）（真錯） |

剩下的 4 次都是驗證器**該擋**的，而且修正後都在第 2 次嘗試通過。

---

## 3. 教學品質（人工閱讀 12 篇通過的輸出，共 265 則改寫、153 個學習單位）

### 做得好的

- **弱、中程度作文的改寫大多有教學價值**，中文教學重點準確、具體。例：
  - `the price is usually more cheap than the store` → `the prices are usually lower than those in stores`（教 price 搭配 low，加 those 避免重複）
  - `However, online shopping has some problems.` → `However, online shopping is not without its problems.`
  - `balance work and study` → `strike a balance between work and study`
  - `When they earn money by themselves, they will understand...` → `Earning money on their own helps them realize how hard it is to make money...`
- 類型分布健康：精準用字 38、句構 37、搭配詞 31、論述發展 31、銜接 20、修辭 14、精簡 12。
- 程度集中在 B1（86）、B2（89），A2 很少（8），沒有 C1——**正好是學測的甜蜜區**。
- 「發展了觀點」的版本都有標示並說明多了什麼。

### 要改進的（依嚴重度）

1. **強作文常被「平行替換」甚至改差。** s01（AI in the Classroom）：
   - `make students lazy` → `encourage students to be lazy`（不自然，還被抽成學習單位）
   - `have access to` → `can use`（標成「精簡」，其實是降級）
   - `avoid new tools` → `reject new tools`（意思變了，卻標「保留原意」）
   - `danger` → `risk`、`rather than ban` → `instead of banning`（換了但沒有比較好）

   原因推測：最少 5 處的下限，逼模型在已經寫得很好的作文裡硬找句子。**建議：強作文（levelHint B2+）把下限降到 3，並在 prompt 要求「原句已經很好時，寧可少選」。**

2. **文法修正被包裝成升級。** w04：`she can't return it` → `she could not return it`、`when we shopping online` → `when we shop online`，都標成「精準用字 A2」。這兩句已經在既有批改的錯誤清單裡（prompt 有給），仍被選中。A2 的 13 則大多是這種。**建議：prompt 明確要求「每處第一個版本不可以只是改錯」；驗證器把「原句在已知錯誤清單裡、且改寫與原句差 ≤ 2 個字」標成 flag 給老師看。**

3. **論述發展偏公式化。** 43 則中有 9 則是「原句 + `, which ...`」結尾（`which can be disappointing`、`which saves buyers money`）。不算錯，但學生看多了會以為論述發展就是加 which。**建議：prompt 舉 2–3 種不同的發展方式（舉例、讓步、後果、對比）。**

4. **學習單位有時太長、太專屬，帶不到下一篇。** 153 個中有 27 個是 5 個字以上的整段（`prices are usually lower than those in stores`、`was not allowed to return it`、`dealing with a wide variety of customers`）。**建議：prompt 要求學習單位必須能用在別的題目上，整句只能用 PATTERN 加 `...`。**

5. **類型標籤不完全可靠**（`Moreover, you cannot touch or try on` 標成搭配詞）。老師審核畫面已經能改類型，影響不大。

6. **疑似機械改寫仍有漏網**：第一輪通過的輸出中有 16 則改寫與原句只差 ≤ 2 個字（驗證器只擋 1 個字的）。大多是合理的小修，但值得在老師介面上標示。

**整體判斷：適合「AI 草稿 + 老師挑選」的流程（M0 設計的就是這個），不適合不經審核直接給學生。**

---

## 4. 成本與時間

| 項目 | 數字 |
|---|---|
| 本次總呼叫 | 46 次（試跑 2 + 第一輪 30 + 重跑 14） |
| 本次總 token | 輸入約 18.9 萬、輸出約 24.6 萬 |
| 第一次嘗試（每篇平均） | 輸入 1,640、輸出 5,906（最多 7,386） |
| 修正嘗試 | 輸入約 4–8k（要帶上一次的輸出）、輸出約 6k |
| 每篇估計（修正率 30–50%） | 約 1–1.5 萬 token，輸出占 2/3 |
| 單次延遲 | 平均 24 秒，p90 34 秒，最長 39 秒 |

本程式**不寫死價格**（避免用到過時的定價）。設定 `EVAL_PRICE_IN_PER_M`、`EVAL_PRICE_OUT_PER_M` 會自動算出金額；最準的是直接看 DeepSeek 後台今天的用量。

### 對正式設計的影響

1. **不能在一次 Vercel 呼叫內跑完「呼叫 + 修正」**：既有 `writing-queue-worker` 是 `maxDuration 60`、`DEADLINE_MS 50_000`，兩次呼叫最長約 78 秒。→ 每次嘗試是一個工作步驟，修正時把上一次的輸出存起來、下一次 worker 再接手（既有作文批改的 worker 就是這樣分段的）。
2. **max_tokens 8000 太接近上限**：輸出最長已到 7,386。10 處 × 5 版本的長作文可能被截斷。→ 調到 12000，或把上限改成 8 處。
3. **修正率決定成本**：驗證器修正後，第一次通過率應明顯提高；改善第 3 節的 prompt 問題後還會再降。

---

## 5. 建議的下一步（需要你決定）

1. **改 prompt**（第 3 節的 1–4 項）→ 用同樣 15 篇再跑一次比較。這是第二次付費測試，約 15–25 次呼叫。
2. 強作文的最少處數降為 3（程式改動很小）。
3. max_tokens 調到 12000。
4. 正式端點採「每次嘗試一個 worker 步驟」設計。

本次**沒有**修改 prompt（改了就要再跑一次付費測試才知道效果），只修了驗證器——那個修正可以用存下來的輸出免費驗證。
