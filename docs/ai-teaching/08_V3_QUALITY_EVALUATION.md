# 08 — Prompt v3 品質評估（M1.1）

> 日期：2026-12-26・分支 `claude/eloquent-franklin-tl13n6`
> 原始資料：`docs/ai-teaching/eval/2026-12-26-m1.1-v3/results.json`（30 次呼叫的模型原始輸出全部保留）
> 教師閱讀樣本：`09_TEACHER_REVIEW_SAMPLES.md`
> **後續（2026-12-26）**：驗證器已依老師確認的規則修正並改為分級處理，用本次保存的同一批輸出重新驗證的結果見 `10_VALIDATOR_SEVERITY_REGRESSION.md`（**重新驗證，非正式**）。本文件的正式數據不變。

## 0. 結論

| 驗收目標 | 目標 | 實際 | 判定 |
|---|---|---|---|
| 首次生成通過率 | ≥ 85% | **0 / 15（0%）** | ❌ |
| 兩次內通過率 | ≥ 95% | **10 / 15（67%）** | ❌ |
| 原文未支持的事實及數字 | 0 則 | **0 則**（30 份輸出全部檢查） | ✅ |
| 每篇至少 5 個值得推薦的表達 | 15 / 15 | **15 / 15**（Claude 閱讀評估，見第 4 節） | ✅（待老師確認） |

**v3 沒有達到通過率目標。** 原因有兩個，兩個都要處理：

1. **驗證器與 v3 契約設計不一致（我的設計問題）**：模型照 prompt 寫了「用句型變化」的遷移例句（*breeds complacency*、*ran out of energy*、*gained valuable experience*），但驗證器要求例句**逐字**包含學習單位；句型用「A／B」寫替代選項，驗證器也不認得。這類誤判佔了大部分退回。
2. **模型本身仍有真實問題**：弱作文仍出現「只是改錯」的版本、和原句一模一樣的改寫、類型標記前後矛盾（標「論述發展」卻寫 extends_idea=false）、使用不存在的類型 `PATTERN`。

依測試控制第 5 條，**正式通過率就是上面的 0% / 67%**。第 3 節另外做了「如果修正驗證器誤判會怎樣」的診斷，那只是用來找原因，**不是通過率**。即使排除所有誤判，首次通過也只有 3 / 15，仍遠低於 85%。

教學內容本身的品質比通過率好看得多：自然度大致良好，倒裝與分裂句不再生硬，沒有捏造任何數據；主要的扣分在**語意強度的細微改變**和**少數錯誤的使用限制／例句**（第 4、5 節）。

**另一個重要發現**：請求用的是別名 `deepseek-chat`，API 實際回報的模型是 **`deepseek-flash`**（fingerprint `73542ed2c805…`）。第二輪當時沒有記錄實際模型，所以**無法確定兩輪是同一個模型**，第 6 節的比較要打這個折扣。

---

## 1. 測試控制（依你的 7 項要求）

| # | 要求 | 做法 |
|---|---|---|
| 1 | 固定完全相同的 v3 prompt | `expr-v2-616294ae89e5`；prompt 檔雜湊 `29b109626746`，寫進結果檔 |
| 2 | 測試期間不修改 prompt | 執行前檢查：prompt／驗證器／呼叫程式有未提交修改就拒絕執行。測試在 commit `cad3df7` 上執行，之後沒有改 |
| 3 | 固定模型與參數 | 請求模型 `deepseek-chat`、temperature 0.4、max_tokens 12000、JSON 模式；API 回報實際模型 `deepseek-flash`，30 次都相同（同一個 fingerprint） |
| 4 | 固定驗證器版本 | 驗證器檔案雜湊 `caec1643415d`（expressionContract、expressionChecks、expressionTokens） |
| 5 | 不回溯修改驗證規則 | 沒有修改。正式數字＝當場驗證結果；第 3 節的診斷另外標示 |
| 6 | 首次與重試通過率分開 | 首次 0 / 15；重試後通過 10 / 15 |
| 7 | 保留每次原始輸出 | 30 次全部保留（通過與沒通過都有），含 token、時間、實際模型名稱 |

預算：核准 30 次，實際 **30 次**（15 篇 × 2 次）。程式有硬上限，達到後不會再發出呼叫；本次剛好用完，沒有超出。

---

## 2. 生成結果

### 2-1 逐篇

| 作文 | 程度提示 | 第 1 次 | 第 2 次 | 最終 | 輸入 token | 輸出 token | 時間（秒） |
|---|---|---|---|---|---|---|---|
| w01 | A2 | ✗ 只是改錯 ×2 | ✗ 類型太少 | 未通過 | 11,820 | 12,166 | 22.7 + 14.1 |
| w02 | A2 | ✗ 句型不在來源＊ | ✓ | 通過 | 11,477 | 11,787 | 21.3 + 13.4 |
| w03 | A2 | ✗ 只是改錯、句型＊ | ✓ | 通過 | 11,867 | 12,413 | 24.0 + 14.1 |
| w04 | A2 | ✗ 不存在的類型、只是改錯 | ✓ | 通過 | 11,078 | 10,859 | 19.6 + 12.3 |
| m01 | B1 | ✗ 改錯、字彙過多、例句＊ | ✓ | 通過 | 12,140 | 11,966 | 23.5 + 14.7 |
| m02 | B1 | ✗ 換字標錯類型、旗標矛盾、例句＊ | ✓ | 通過 | 11,716 | 11,928 | 21.4 + 13.9 |
| m03 | B1 | ✗ 改錯、字彙過多、例句＊ | ✗ 換字標錯類型、例句＊ | 未通過 | 12,667 | 13,874 | 25.9 + 16.2 |
| m04 | B1 | ✗ 旗標矛盾 ×3 | ✓ | 通過 | 11,751 | 13,406 | 22.5 + 16.1 |
| m05 | B1 | ✗ 語氣變強、與原句相同、例句＊ | ✗ 例句與原文重複＊ | 未通過 | 11,559 | 11,480 | 20.8 + 13.5 |
| s01 | B2 | ✗ 例句＊、句型＊ | ✓ | 通過 | 10,975 | 10,282 | 18.7 + 12.3 |
| s02 | B2 | ✗ 與原句相同 | ✓ | 通過 | 12,464 | 13,849 | 25.7 + 15.9 |
| s03 | B2 | ✗ 例句、句型＊ | ✓ | 通過 | 11,576 | 11,605 | 21.7 + 13.9 |
| e01 | A2 | ✗ 處數不足、改錯、例句＊ | ✗ 例句＊ | 未通過 | 8,095 | 5,430 | 9.1 + 10.1 |
| e02 | B1 | ✗ 抽象學習單位、例句＊ | ✗ 同左 | 未通過 | 11,681 | 12,004 | 22.7 + 14.1 |
| e03 | A2 | ✗ 研究說法＊、句型＊ | ✓ | 通過 | 12,301 | 13,247 | 24.5 + 15.1 |
| **合計** | | **0 / 15** | **10 / 15** | | **173,167** | **176,296** | |

＊ 含驗證器誤判（見第 3 節）。

### 2-2 平均

| 指標 | 數值 |
|---|---|
| 每篇呼叫次數 | 2.0（全部都需要重試） |
| 第 1 次：輸入／輸出 token | 2,997／6,338 |
| 第 2 次（修正）：輸入／輸出 token | 8,548／5,415（輸入包含第 1 次輸出與缺漏清單） |
| 每篇合計：輸入／輸出 token | 11,544／11,753 |
| 第 1 次生成時間 | 平均 21.6 秒（p50 16.2、p90 24.5、最長 25.9 秒，全部 30 次） |
| 通過的作文，學生實際等待 | 約 32–40 秒（兩次相加） |

### 2-3 估計 API 成本

repo 的規則是不把單價寫死在程式裡。依公開資料，DeepSeek flash 等級的價格有兩組說法，而且互相矛盾，我無法確認哪一組是現在的價格（官方頁面沒有完整取得）：

| 假設單價（每百萬 token，輸入／輸出） | 本次 30 次合計 | 每篇 |
|---|---|---|
| US$0.14／US$0.28（第三方整理的 V4 Flash） | 約 US$0.074 | 約 US$0.005 |
| US$0.30／US$1.20（第三方整理的 V4.1 Flash 尖峰） | 約 US$0.264 | 約 US$0.018 |

快取命中的輸入另有折扣，本機算不出來。**實際費用請以 DeepSeek 後台帳單為準。**

---

## 3. 退回原因診斷（⚠️ 不是通過率）

逐條讀了 30 次的退回原因與對應內容，分成兩類。

### 3-1 驗證器誤判（契約設計與 prompt 不一致）

| 誤判種類 | 次數 | 例子 |
|---|---|---|
| 遷移例句「沒有用到學習單位」：其實用了，只是動詞變化或選了句型裡的替代選項 | 12 | *breed complacency* → 例句 *breeds complacency*；*run out of patience* → *ran out of energy*；*gain knowledge* → *gained valuable experience* |
| 句型的固定部分「不在來源改寫中」：句型用「A／B」列替代選項，或補上常用介系詞（shoulder the responsibility **for**） | 13 | `step into + sb's shoes／see the world through + sb's eyes`；`be soaked／get soaked` |
| 遷移例句「和原文共用一段文字」：共用的是學習單位本身或常見片語 | 4 | m05 *not whether … but whether …*（句型本來就出自原文）；m03 *a waste of time* |
| 「研究／權威說法」：其實是原文本來就有的消息來源 | 1 | e03 *According to the store owner, …* |
| 處數不足：原文只有 2 句，規則卻要求至少 3 處 | 1 | e01 |

### 3-2 模型真實問題

| 問題 | 次數 | 例子 |
|---|---|---|
| 只是改錯，沒有表達升級 | 7 | w03 *I didn't understand why he always came home*；w04 *she could not return it* |
| 類型旗標矛盾（標論述發展卻 extends_idea=false） | 4 | m04 *…worth it in the long run* |
| 和原句完全相同 | 2 | s02 E7-V2、m05 E6-V3 |
| 單字替換標成搭配詞 | 2 | very → deeply、requires → means |
| 標保留原意卻加強確定性 | 1 | m05 *Noise is **undoubtedly** the biggest problem* |
| 不存在的類型 `PATTERN` | 1 | w04 |
| 學習單位過於抽象，無法比對 | 2 | e02 `..., V-ing ...` |
| 字彙類型超過 40% | 2 | m01、m03 |
| 遷移例句真的沒用到句型 | 4（2 個學習單位） | s03 *shed … into* 的例句改用 onto／all over；m03 *teaches children to learn the value of* |
| 修正時把類型改得太單一 | 1 | w01 第 2 次 |

### 3-3 診斷結果

如果把 3-1 的誤判都排除（**假設情境，不是實際通過率**）：

- 第一次就只有誤判、沒有真實問題的作文：w02、s01、e03，共 **3 / 15**。
- 兩次內：再加上 m05、e01，共 **12 / 15**。

所以**修正驗證器也達不到 85% / 95%**，模型這邊的真實問題同樣要處理。

---

## 4. 教學品質評估

### 評估方式說明（三種不混用）

| 方式 | 這次有沒有做 | 說明 |
|---|---|---|
| **程式檢查** | ✅ | 驗證器與偵測規則，數字可以重現 |
| **模型評估（Claude 閱讀）** | ✅ | 我（Claude）逐句讀了 15 篇的全部內容（約 300 個改寫、115 個學習單位）。這是**模型評估，不是人工標記** |
| **模型評估（DeepSeek Reviewer）** | ❌ | 本階段沒有核准，沒有執行 |
| **人工標記（老師）** | ⏳ | 尚未進行。`09_TEACHER_REVIEW_SAMPLES.md` 就是給你做這一步的 |

評估對象：通過的 10 篇用最終輸出；未通過的 5 篇用第 2 次的輸出（**這些不會被發布**，只用來評估品質）。

### 4-1 程式檢查（依程度分組）

| 程度提示 | 篇數 | 改寫 | 每處平均 | 程度 A2/B1/B2/C1 | 倒裝 | 分裂句 | 句尾 which | 語意強度改變 | 近似重複 |
|---|---|---|---|---|---|---|---|---|---|
| A2（w01–w04、e01、e03） | 6 | 118 | 2.8 | 1 / 54 / 62 / 1 | 1 | 3 | 1 | 9 | 1 |
| B1（m01–m05、e02） | 6 | 124 | 2.9 | 0 / 37 / 85 / 2 | 1 | 0 | 5 | 5 | 6 |
| B2（s01–s03） | 3 | 58 | 2.6 | 0 / 5 / 45 / 8 | 0 | 1 | 2 | 4 | 1 |

- 每處 2–4 個版本、大多是 3 個：✅ 符合「三個高品質版本就夠」。
- 倒裝、分裂句、句尾 which：每篇都在 2 則以內 ✅。
- 原文沒有的數字：0；研究／統計說法：0（唯一一次被抓到的是誤判）✅。

### 4-2 Claude 閱讀評估（依程度分組，5 分制）

| 面向 | A2 | B1 | B2 | 主要扣分 |
|---|---|---|---|---|
| 1. 英文自然度 | 4 | 4 | 4 | *make a living for our family*、*deeply relaxed*、*so towering*、*have tools at their fingertips that…*（語序） |
| 2. 提升幅度 | 3.5 | 4 | 3.5 | 弱作文仍有接近改錯的版本；強作文有單字替換（include → incorporate）與降級（*can use*） |
| 3. 語意忠實度 | 4 | 3.5 | 3.5 | 見 4-3 的語意強度清單 |
| 4. 字彙句型的進階程度 | 4 | 4 | 4.5 | 程度分配合理；C1 用量比第二輪保守 |
| 5. 可遷移性 | 4 | 4.5 | 4 | 多數學習單位能直接帶到別的題目 |
| 6. 對台灣高中生的實用性 | 4.5 | 4.5 | 4 | 很多是學測高頻：*It is often argued that*、*One major advantage of … is that*、*strike a balance between* |
| 7. 中文教學說明 | 4 | 4 | 4 | 清楚易懂；少數說得太絕對（「future 前用 bright，不用 good」） |
| 8. 跨主題例句正確性 | 4 | 4 | 3.5 | 錯例：*My parents make a living for our family*、*The strength of a family lies in its ability to support each other*（its 與 each other 不一致）、*The old trees shed their leaves into the playground* |
| 9. 使用限制正確性 | 3.5 | 3.5 | 3.5 | 錯誤或誤導：make a living「常接 for + 對象」、deeply「修飾情緒形容詞」（relaxed 不適用）、overflowing 的限制自相矛盾 |

**整體判斷（模型評估）**：多數內容可以直接給學生學，但**每篇約有 1–3 則需要老師刪除或修改**，集中在語意強度和使用限制。這和「AI 草稿 + 老師挑選推薦」的設計相符；不建議跳過老師審核直接發布。

### 4-3 特別注意事項

| 項目 | 結果 | 例子 |
|---|---|---|
| 不自然的倒裝、分裂句 | 本次沒有發現。2 則倒裝（*Tired as he is*、*Only when … will …*）與 5 則分裂句都自然；第二輪 *Hardly have … when …* 那類問題沒有再出現 | |
| 為了進階而用不恰當的難字 | 少量 | *so towering*、*grow in wisdom*、*exacts*（偏難但正確） |
| 沒有真正提升的平行替換（程式**沒抓到**的） | 約 6 則 | getting → growing older、reduce → lessen、I think → I believe（m05）、call → contact、include → incorporate、lose → run out of patience |
| 過度使用 which | 沒有 | 全部 15 篇共 8 則，每篇最多 2 則 |
| 擅自改變語意強度 | 程式抓到 18 則（6 則標「保留原意」）；我另外讀到 5 則程式沒抓到、而且標「保留原意」的 | want → hope（變軟）、not just → rather than（意思不同）、If → Once（變確定）、many → more and more（加了趨勢）、cannot → have no way to（變強） |
| 捏造數量、事實、研究 | **0** | 30 份輸出全部檢查。只有 m01 *a trend that worries many teachers* 是新增的觀點陳述（已標意思有調整），老師要確認 |
| 可遷移性差的冗長表達 | 少 | 5 字以上的學習單位 14 則，大多是 *What I like most about … is that …* 這類可套用的句框；真正綁在原文的很少 |
| 同一篇重複的句型 | 少 | m02 三個版本都以 *deeply worried* 開頭；*so … that …* 在 4 篇都被選為學習單位（跨篇重複，對同一個學生不一定是問題） |
| 同義表達的細微差異 | 有，老師要看 | on the other hand ≠ by contrast；not just ≠ rather than；dismiss A as B（貶低）≠ regard A as B（中性）；hope ≠ want |

---

## 5. 每篇最值得推薦的表達（Claude 建議，5–10 個）

標 ⚠️ 的是我建議**不要**推薦的。

| 作文 | 建議推薦 | ⚠️ 建議不要推薦 |
|---|---|---|
| w01（未通過） | What I like most about … is that …、Another reason … is that …、have a lot of fun、What matters most to me is …、I wish + 過去式、chat about all kinds of things | share dinner together（多餘、不自然） |
| w02 | It is often argued that …、this argument does not hold、promote equality、even if … still …、give sb the freedom to V、put more effort into、so … that … | make students look equal（語意改變） |
| w03 | work long hours、Even when + 子句、tell sb to V、be deeply moved by、so that … can …、Tired as he is（選學） | make a living for our family |
| w04 | One major advantage of … is that …、is not without its problems、Another drawback is that …、turn out to be、do one's shopping online、look different from | — |
| m01 | gain knowledge、would rather A than B、make a habit of V-ing、give sb access to、step into other people's shoes、set aside time for、fragmented information | grow in wisdom |
| m02 | look back on … as …、be left speechless、has stayed with me、on one's way to、get in touch with、turn A into B | deeply relaxed、so towering |
| m03（未通過） | an increasing number of、have become increasingly common among、While some regard A as B, I believe …、dismiss A as B、hard to come by、strike a balance between、deal with a wide range of、sharpen one's skills | — |
| m04 | be packed with、pay off、be passionate about、check in on、in the long run、be swamped with、too … to … | growing older |
| m05（未通過） | take full responsibility for、shoulder the responsibility、not whether … but whether …、it will not be long before …、ease loneliness、keep … out of | inevitably（語氣變強）、on the flip side（偏口語） |
| s01 | breed complacency、impose a blanket ban on、tailored to、lie in one's ability to、shy away from、have … at one's fingertips | run out of patience（不比 lose patience 高級）；例句 *a family lies in its ability to support each other* |
| s02 | work against、translate into、for weeks on end、cut back on、incorporate A into B、What this experience taught me is that …、a price I had not expected to pay | rather than just（語意改變） |
| s03 | take a heavy toll on、be overflowing with、make a real difference、with every + N、…, which means … | shed … into（例句錯誤） |
| e01（未通過） | dream of V-ing、It has long been my dream to …、The main reason is that …、take care of、care for patients | people who are + 形容詞（沒有升級價值） |
| e02（未通過） | take further steps to、make … more affordable、One way to … is to …、win over、choose A over B、Only when … will …、cut fares | ..., V-ing（例句 *practiced every day, winning the championship* 邏輯不通） |
| e03 | get out of the rain、only to find that、have no choice but to、come across、Seeing that …、nowhere to be seen、be deeply touched by | — |

15 篇都有 5 個以上可推薦的表達（Claude 判斷）。

---

## 6. v3 與第二輪比較

⚠️ 比較的前提不相同：
- **驗證器不同**：v3 的驗證器多了可遷移欄位、只是改錯、語意強度等檢查，比第二輪嚴格得多。
- **模型可能不同**：v3 實際是 `deepseek-flash`；第二輪沒有記錄實際模型。
- **第二輪本身混用兩版 prompt**（見 `M1_FINAL_REPORT.md` 5-4）。

| 指標 | 第二輪（`expr-v1-1b54e83b3a9a` 那次，15 篇，當場驗證） | v3（本次，當場驗證） |
|---|---|---|
| 首次通過率 | 7 / 15（47%） | **0 / 15（0%）** |
| 兩次內通過率 | 10 / 15（67%） | 10 / 15（67%） |
| 需要重試的比例 | 8 / 15（53%） | **15 / 15（100%）** |
| 英文自然度（Claude 閱讀） | 有生硬倒裝（*Hardly have … when*）、語序彆扭 | 倒裝與分裂句自然；仍有少數不自然搭配 |
| 進階表達 | C1 23 則；強作文多半 B2／C1 | C1 11 則；比較保守，符合「不犧牲自然度」 |
| 只是改錯的版本 | A2 版本 2 則（程式當時沒有這條檢查） | 程式擋下 7 則；最終輸出 0 則 |
| 可遷移性 | 學習單位沒有句型、說明、例句 | 每個學習單位都有句型、說明、1–3 條限制、2–3 句跨主題例句 |
| 學生可實際學習的項目 | 約 10.9 個學習單位／篇（沒有遷移欄位） | 約 7.7 個學習單位／篇；其中 5–8 個值得推薦（Claude 判斷） |
| 第 1 次 token（輸入／輸出） | 2,364／5,908 | 2,997／6,338 |
| 每篇合計 token（輸入／輸出） | 8,645／11,865 | 11,544／11,753 |
| 第 1 次平均生成時間 | 22.9 秒 | 21.6 秒 |
| 本輪總呼叫 | 32（混用兩版） | 30（單一版本） |
| 估計成本（同上兩組假設單價） | 約 US$0.068–0.252 | 約 US$0.074–0.264 |

**解讀**：v3 的教材**內容**比第二輪好（更自然、有可遷移欄位、沒有捏造），但**通過率**變差，主因是我新增的驗證規則有誤判，加上模型對新增欄位的格式還不穩定。成本與時間大致相同；但因為每篇都要重試，學生等待時間約 35 秒。

---

## 7. 建議的下一步（尚未執行，需要你決定）

**A. 修正驗證器誤判**（不花錢，用這次存下的輸出就能驗證修正效果，但依規則不能把重算結果當成通過率）
1. 遷移例句比對：允許動詞變化（breed／breeds／bred），也允許使用句型中的任一替代選項。
2. 句型的「A／B」替代選項：拆開來比對。
3. 例句與原文重複：排除學習單位本身的字。
4. 「According to + 原文出現過的人」不算研究說法。
5. 原文只有 1–2 句時，處數下限跟著降低。

**B. 修改 prompt（v4）**
1. 類型與旗標一致：IDEA_DEVELOPMENT 必須 extends_idea=true；列出唯一可用的 7 種類型。
2. 弱作文：先寫一個「改錯版」放進教學說明，3 個版本都必須在改錯之外再有表達升級。
3. 學習單位的 `text_en` 必須是具體片語，不可以只寫 `..., V-ing ...` 這類符號。
4. 遷移例句必須用到句型本身的動詞（不換成 teach、onto 等）。
5. 語意強度：want／hope、not just／rather than、if／once 這類容易改變語氣的詞，要提醒模型。

**C. 再跑一次單一版本端到端**（v4 + 修正後的驗證器，同樣 15 篇、最多 30 次）。A、B 的效果都要靠這一步確認。

**D. 固定模型**：若 DeepSeek 提供不會自動更新的模型名稱，改用那個名稱；至少每次都記錄實際模型（本次已加上）。

本階段依你的指示，**沒有**修改 prompt 或驗證器、沒有執行 Reviewer、沒有 migration、沒有部署、沒有傳送 LINE、沒有合併 main。
