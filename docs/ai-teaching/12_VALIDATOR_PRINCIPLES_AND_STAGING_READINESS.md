# 12 — 驗證器教學原則修正與 Staging 驗收準備

> 日期：2026-12-26・分支 `claude/eloquent-franklin-tl13n6`
> ⚠️ 第 2 節是**重新驗證（非正式）**：沒有新的 API 呼叫，只用已保存的輸出重新跑修正後的驗證器。
> **正式數據不變**：保留組正式結果仍是 `11_HOLDOUT_VALIDATION.md` 與 `eval/2026-12-26-m1.2-holdout/results.json`；M1.1 正式結果仍是 `08`。兩份正式結果檔在重新驗證前後的 SHA-256 都一致。
> 重新驗證結果：`eval/2026-12-26-m1.2-holdout/revalidated-m1.1b-principles.json`、`eval/2026-12-26-m1.1-v3/revalidated-m1.1b-principles.json`（驗證器檔案雜湊 `a4dd7077058c`）

## 0. 結論

- 11 號文件第 5 節的三項修正，已依你補充的 10 條教學原則實作完成。
- **保留組重新驗證：被退回的改寫從 24 則降到 12 則，剩下的 12 則經逐條檢查都是真的有問題，沒有誤判。** 改寫保留率從 93.2% 升到 96.6%，學習單位從 91.8% 升到 97.5%。
- 捏造數字、捏造研究說法、錯誤來源仍會擋下整份；和原句完全相同的改寫仍會退回。測試與兩批資料都確認沒有放行。
- 代價是「請老師確認」的旗標變多了：保留組每篇平均 2.3 個（第 3 節）。
- **可以進入 Staging 驗收。** 第 4 節列出需要你批准的事項。

## 1. 修正內容（依你的 10 條原則）

| 原則 | 實作 |
|---|---|
| 1–3. 不以替換字數判斷教學價值；suggest → advise、build → develop 不一律退回 | 只換一個字、標成 LEXICAL 或 COLLOCATION（連接詞標 COHERENCE）：**保留**，加上「請老師確認是否帶來更精準的字義、更自然的搭配或更適合的語域」（`SINGLE_WORD_VALUE`）。標成句型、修辭等明顯不對的類型：**自動重新分類**（連接詞改成 COHERENCE，其他改成 LEXICAL），並標老師確認（`LABEL_REPAIRED`）。介系詞互換（with → of）：可能是搭配升級，也可能是改錯，**交給老師判斷** |
| 只是詞形（go → went） | 仍視為改錯，退回。這是改錯，不是單字升級 |
| 4. can → will 不直接退回，但不得算完全保留原意 | 只有情態動詞改變（can／could／may／might → will），而且沒有加 definitely 這類副詞時：保留，並依上下文說明差異。期待語境（hope、wish）寫「從『能夠』變成『將會』，差異很小，但不完全相同」；一般語境寫「從能力或可能性，變成對未來的預測，語氣略為肯定」（`MODAL_NUANCE`）。已標意思有調整的，只留語意旗標 |
| 明顯加強語氣 | *will definitely*、*undoubtedly*、*I firmly believe* 標成保留原意：仍退回 |
| 5. helped → would help | 只有「同一個動詞前面加上 would／used to」才算。原句有 every morning、always 這類時間詞 → 直接接受；看不出是不是習慣 → 保留並請老師確認（`HABITUAL_WOULD_CHECK`）。假設語氣的 would 不受影響 |
| 6. 完全相同的改寫 | 仍 ITEM_REJECT |
| 7. 程式無法判斷教學價值 → 交給老師 | 以上所有「無法確定」的情況都改成 NEEDS_REVIEW，不刪除 |
| 8. 不改 holdout 正式數據 | 正式結果檔沒有改動（SHA-256 核對）。重新驗證另存新檔，並標「非正式」 |

## 2. 回歸測試（重新驗證，非正式）

### 2-1 保留組（15 篇，正式測試的同一批輸出）

| 指標 | 正式（修正前） | 重新驗證（修正後） |
|---|---|---|
| 整篇首次通過 | 15 / 15 | 15 / 15 |
| 改寫保留 | 327 / 351（93.2%） | **339 / 351（96.6%）** |
| 學習單位保留 | 112 / 122（91.8%） | **119 / 122（97.5%）** |
| 例句保留 | 235 / 258（91.1%） | **252 / 258（97.7%）** |
| 被退回的改寫 | 24（確定誤判 5、邊界 2） | **12（誤判 0）** |
| 每篇平均可挑選改寫／學習單位 | 21.8／7.5 | **22.6／7.9** |

找回來的內容包括：*I hope our friendship will last forever*、*for years to come*、*have access to*、*stop sb from V-ing*、*develop good habits*、*manage one's time*、*integrate A with B*、*While …, I believe that …*、*advise sb to V*、*I would help him water the plants*。

仍被退回的 12 則：和原句相同或重複 9 則（hs02 就占 6 則）、類型旗標矛盾 1 則、*I firmly believe* 標保留原意 1 則、go → went 1 則。另外有 3 個學習單位因為來源改寫被退回而一起移除。其中 *in a deeper sense*、*Only when … will …* 本來就是學生原文的寫法，移除是對的；*get involved in* 是被 *firmly believe* 那則連帶移除。

### 2-2 第一組（15 篇，30 份輸出）

| 指標 | 上一版重新驗證 | 本次重新驗證 |
|---|---|---|
| 整篇首次通過 | 15 / 15 | 15 / 15（30 份輸出全部沒有 BLOCKER） |
| 改寫保留 | 287 / 302 | **289 / 302** |
| 被退回的改寫 | 15 | 13 |

找回來的 2 則：m01 *a person of wisdom*（10 號文件記錄的邊界誤判）、m02 *very → deeply*，兩則都改成請老師確認。仍被退回的 13 則都是真的有問題：只是改錯 6 則、類型旗標矛盾 4 則、和原句相同 2 則、加了 *undoubtedly* 1 則。

### 2-3 沒有放行的問題（原則 9）

| 問題 | 測試 | 兩批資料 |
|---|---|---|
| 捏造數字 | BLOCKER ✅ | 0 則（改寫中沒有原文以外的數字） |
| 捏造研究／專家說法 | BLOCKER ✅ | 0 則 |
| 錯誤來源（原句不在作文中） | BLOCKER ✅ | 0 則 |
| 和原句完全相同 | ITEM_REJECT ✅ | 10 則全部退回 |
| 明顯加強語氣卻標保留原意 | ITEM_REJECT ✅ | 2 則全部退回 |
| 只是改文法（can't → could not、補介系詞） | ITEM_REJECT ✅ | 6 則全部退回 |

### 2-4 測試結果

| 測試 | 結果 |
|---|---|
| `verify:expression-upgrade` | **191 通過**（新增 A7 教學原則 16 項；3 項舊案例依新原則改寫預期） |
| `verify:expression-lab`／`bank`／`concierge` | 56／25／26 通過 |
| 本機 PostgreSQL（`run-expression-upgrade.sh`） | **87 條 SQL 測試 + 12 條前後端契約測試全部通過**（新的旗標種類可以正常存入） |
| eslint（變更檔案） | 無錯誤。`scripts/verify-writing-passes.ts` 原本就有 7 個錯誤，與本次無關 |
| `npm run build` | 成功 |

## 3. 需要注意：老師確認的工作量

| 旗標 | 保留組 | 第一組 |
|---|---|---|
| 只換一個字，請確認教學價值 | 14 | 11 |
| 程式無法確定句型 | 8 | 14 |
| can → will 細微差異 | 6 | 0 |
| 其他（修辭過多、重疊、類型、自動改標籤…） | 6 | 7 |
| **合計（每篇平均）** | **34（2.3）** | **32（2.1）** |

這些旗標都不擋發布，只是請老師多看一眼。Staging 驗收時，請順便看看這個量是否可以接受。如果太多，可以考慮讓 suggest → advise 這類常見、確定有價值的單字升級直接通過。

## 4. 進入 Staging 驗收：需要批准的事項

> ⚠️ **已被取代（2026-12-26）**：決定不恢復 gsat-staging，改為本機驗收＋正式站白名單測試。新的準備與批准事項見 `13_PRODUCTION_CANARY_READINESS.md`。

依 `M1_STAGING_RUNBOOK.md`。自 runbook 寫成以來，**SQL 沒有任何修改**。

| # | 事項 | 內容 | 誰執行 |
|---|---|---|---|
| 1 | **恢復 gsat-staging** | 免費組織的專案可能已自動暫停，需要在 Supabase 後台按 Restore | 你（後台），或批准我用 Supabase 連接器 |
| 2 | **在 staging 執行兩份 migration** | `create_writing_expression_1_tables.sql`、`_2_rpcs.sql`：新增 8 張表與 RPC，不修改既有物件。執行前先跑前置檢查，執行後跑唯讀驗證（runbook 第 1、3 節） | 你在 SQL Editor 執行，或批准我用 Supabase 連接器執行 |
| 3 | **建立 staging 測試帳號** | 1 個管理員、2 個虛構學生（A、B），不用真實學生 | 你 |
| 4 | **開放寫作教練給學生 A** | 「功能開放」頁，只開 A，不開 B | 你 |
| 5 | **寫入示範教材** | `scripts/writing-coach-staging.ts seed`，只接受 staging 網址。需要 staging 的 service-role key | 你在本機執行；若要我執行，需要另外批准讓本環境連到 staging 的 supabase.co 網址，金鑰要透過安全表單提供，**不要貼在對話中** |
| 6 | **Vercel Preview 部署** | Preview 設 `VITE_FEATURE_WRITING_COACH=on`，Supabase 指向 staging；**Production 不設定** | 你（或批准我協助設定） |
| 7 | **staging 是否允許呼叫 AI** | 建議 **不允許**：只用示範教材和已保存的輸出驗收，不需要在 Preview 放 DeepSeek 金鑰，也沒有費用。若要在 staging 實際生成，需要另外批准呼叫次數與金鑰設定 | 你決定 |
| 8 | **（建議）把保留組的 15 份真實輸出放進 staging** | 讓老師在真實介面上看模型輸出與「請老師確認」旗標，不必新的付費呼叫。需要我擴充 seed 腳本（只用虛構作文，寫入 staging） | 你決定；寫腳本不需要批准，寫入 staging 需要 |
| 9 | **老師驗收** | 依 runbook 第 4 節：老師流程、學生 A 流程、學生 B 隔離檢查；並評估第 3 節的工作量 | 你／老師 |

**仍然不做的事**：production migration、production 部署、合併 main、實際傳送 LINE（只產生草稿）、更動正式認證、金流與訂閱。

**回滾**：照 runbook 第 5 節，由小到大分四層。staging 只有測試資料。
