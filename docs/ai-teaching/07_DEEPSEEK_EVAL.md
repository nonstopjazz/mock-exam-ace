# 07 · 進階表達法：DeepSeek 真模型評估（2026-12-26）

> **第二輪（改 prompt 後）的結果在第 6 節。** 第 1–5 節是第一輪的紀錄。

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

---

## 6. 第二輪：依評估改 prompt 後重跑（同一天，經你批准）

### 改了什麼

**Prompt**（版本 `expr-v1-11296ae99703` → `expr-v1-47ae5327bee4`）
- 依你的指示新增「依程度調整升級方向」：
  - A2：自然搭配詞、清楚句構、順暢銜接，以 B1 為主。
  - B1：基本寫法之外，每處至少一個 B2，開始示範進階片語與高級句型。
  - **B2 以上（中高程度）：積極示範進階用字、進階片語、高級句型**（倒裝、分詞構句、分裂句、同位語、假設語氣、名詞化），每處至少一個 B2 或 C1，C1 可以用。
- 「升級檢驗」：必須明顯比原句好；不放同程度的換句話說（danger → risk）、不放只是改錯的版本、標保留原意就要真的同義。
- 寧缺勿濫：找不到好的第 4、5 個版本就只給 3 個；不放只差一個逗號的版本。
- 論述發展要多樣，整份最多 2 則用「, which ...」收尾。
- 學習單位要能搬到別的題目、一般不超過 5 個字、只抽真正的升級。

**驗證器**（全部有回歸測試，`verify:expression-upgrade` 87 項）
- 學習單位比對再放寬一些常見寫法：`Adjective + as + S + be`、`keep sb. from doing sth.`、`not A but B`、`Having + p.p.`、冠詞差異（keep a promise ↔ kept the promises）。`be subject to` 這類真搭配不受影響；`exact a price on` ↔ `the price it exacts on`（字序不同）仍擋。
- 換一個**連接詞**（and → yet）可以標 COHERENCE（原本只能標 LEXICAL，造成誤擋）。
- **拼出來的數量詞也檢查**（第二輪發現：`a huge amount of water` → `thousands of liters of water` 而且標「保留原意」）：
  標保留原意 → 退回；標意思有調整 → 通過但標 `POSSIBLE_NEW_QUANTITY` 給老師看（例：`many different customers` → `dozens of customers`）。
- 修正指示依問題種類給具體做法（例：「和原句一樣的版本請刪掉，每處 3 個好版本就夠」）。

**呼叫參數**：max_tokens 8000 → 12000。

### 結果比較

| 指標 | 第一輪 | 第二輪 |
|---|---|---|
| 第一次嘗試就通過 | 0 / 15 | **13 / 15**（以最終驗證器重驗存下的輸出） |
| 兩次內通過 | 8 / 15 | **15 / 15** |
| A2 版本（多半是「只是改錯」） | 13 | **2** |
| C1 版本 | 0 | **23** |
| 強作文的版本程度（B1 / B2 / C1） | 16 / 25 / 0 | **3 / 51 / 10** |
| 5 字以上、帶不走的學習單位 | 27 / 153（18%） | **13 / 164（8%）** |
| 「, which ...」收尾 | 13 / 265 | 13 / 289（**沒改善**） |
| 第一次嘗試平均 token | 輸入 1,643、輸出 6,123 | 輸入 2,364、輸出 5,908 |
| 單次延遲平均 | 24.0 秒 | 22.9 秒 |

第二輪本身共 32 次呼叫：輸入約 13.0 萬、輸出約 17.8 萬 token（全部 15 篇 23 次 + 失敗的 5 篇重跑 8 次 + s03 確認 1 次）。

注意：10 篇（w01–w04、m01、m02、m05、e01–e03）的結果來自 `expr-v1-1b54e83b3a9a`，比最終版只少「寧缺勿濫」一行；其餘 5 篇用最終版 `expr-v1-47ae5327bee4`。結果檔：`eval/2026-12-26-v2`、`-v3`、`-v3-s03`。

### 品質（人工閱讀）

**強作文：符合你要的方向。** 例（s01 AI in the Classroom、s03 Fast Fashion）：
- `make students lazy` → `breed complacency`／`foster dependence`
- `The greatest advantage of AI is that it offers personalized help.` → `What makes AI most valuable is its capacity to tailor learning to each student's needs.`（分裂句）
- `ban the technology altogether` → `impose a blanket ban on the technology`
- `it comes at a heavy cost to the environment` → `it takes a heavy toll on the environment`
- `worn only a few times before being thrown away` → `Hardly have most fast-fashion items been worn a few times when they are thrown away`（倒裝；但時態搭配不夠道地，老師要看）
- `As consumers, we have more power than we think` → `It is as consumers that we hold more power than we think`

**中程度作文：最好的一組。** 例（m01 The Importance of Reading）：`step into other people's shoes`、`It is through reading that we acquire knowledge beyond the reach of our everyday experience`、`would rather ... than ...`、`Only by ... can we ...`。

**仍需老師把關的：**
1. **prompt 明講不要的平行替換仍會出現**：s01 仍有 `avoid → reject`（還標保留原意）、`altogether → outright`；w04 有 `I think → I believe`。
2. **弱作文偶爾仍有「只是改錯」**：w04 `she can't return it` → `she could not return it`（標句構 B1）。比第一輪少很多（A2 從 13 → 2），但沒有歸零。
3. **進階句型偶有不道地**：`Hardly have ... been worn ... when they are thrown away`；`students today have tools that previous generations could only dream of at their fingertips`（語序彆扭）。
4. **同一處有近似重複**：`instead of imposing a blanket ban` 與 `rather than impose a blanket ban` 分屬兩種類型。
5. **捏造數量是偶發的**：s03 的 `thousands of liters` 只在一次抽樣出現，重跑同一篇就沒有；驗證器現在會擋。
6. 「, which ...」收尾比例沒有下降。

**整體判斷：第二輪的教材，中、強作文大多可以直接挑來用，弱作文也明顯變好；仍維持「AI 草稿 + 老師挑選」，老師主要的工作是刪掉上面 1–4 類。**

### 成本（第二輪 prompt）

- 第一次嘗試：輸入約 2.4k（prompt 變長了）、輸出約 5.9k。
- 13/15 第一次就過 → 平均每篇約 **0.9–1 萬 token**（第一輪約 1–1.5 萬）。
- 延遲：平均 23 秒；需要修正的少數情況仍會超過 50 秒，正式版仍要「每次嘗試一個 worker 步驟」。

### 下一步建議

1. 老師審核畫面：把 `POSSIBLE_NEW_QUANTITY`、`POSSIBLE_NEW_PROPER_NOUN` 旗標標在該則改寫旁（目前只在頂端列出）。
2. 「只是改錯」可以在程式裡偵測：驗證時把既有批改的錯誤原句一起傳進去，原句在錯誤清單裡、且改寫只差 ≤ 2 個字 → 旗標。
3. 平行替換（avoid → reject）程式很難判斷，交給老師；累積老師刪掉的版本後，可以回頭調 prompt。
4. 這版 prompt 可以當作正式版的起點。
