# 03 · Writing Coach：作文進階表達法（Expression Upgrade）規格

> M0 狀態：**資料契約、Prompt、產生流程、資料庫 migration（未執行）、原型頁、測試** 都已完成。
> **沒有**新增任何 `api/*.ts` 端點、**沒有**執行 migration、**沒有**呼叫 DeepSeek。
> 本文件描述「已經做好的東西」以及「正式上線還差什麼」，兩者分開標示。

---

## 1. 要解決的問題

既有的 AI 作文批改（`api/analyze-writing.ts` → `writing_analyses`）告訴學生**哪裡錯**。
它沒有告訴學生：**同一個意思，程度更好的寫法長什麼樣子**。

進階表達法把學生自己的句子變成教材：

```
學生原句（一定逐字出自他的作文）
  ├─ 改寫 1：搭配詞升級（B1）
  ├─ 改寫 2：句構升級（B2）
  ├─ 改寫 3：論述發展（B2，標明「發展了觀點」）
  └─ 可獨立學習的單位：a valuable tool for / Not only ..., but ... also ...
```

設計原則（全部有程式碼在擋，不只是 prompt 裡的期望）：

| 原則 | 怎麼擋 |
|---|---|
| 原句不能捏造 | `QUOTE_NOT_IN_ESSAY`：每個 `source_quote` 必須逐字出現在作文中（沿用 `quoteAppearsInEssay`） |
| 不能只是換同義字 | `MECHANICAL_SWAP`：只換一個字卻沒標成「精準用字」，或某一處所有版本都只換一個字 → 退回 |
| 類型要多樣 | 每處至少 2 種類型、全篇至少 4 種、「精準用字」不超過 40% |
| 不能加料造假 | `FABRICATED_NUMBER`：改寫裡出現作文沒有的數字 → 退回；句中新出現的專有名詞 → 標記給老師看 |
| 改了意思要說 | `IDEA_DEVELOPMENT ⇒ extends_idea`；`extends_idea ⇒ !preserves_meaning`；`!preserves_meaning ⇒ 必填說明` |
| 學習單位要真的在改寫裡 | learnable 的文字必須出現在它引用的改寫中（句型：每一個片段都要在） |
| 不覆寫既有批改 | 完全獨立的資料表；`writing_analyses` 一行都沒動 |

---

## 2. 七種改寫類型

| 代碼 | 中文標籤 | 教的是什麼 | 典型例子（出自 mock） |
|---|---|---|---|
| `LEXICAL` | 精準用字 | 更精準的單字 | very useful → highly beneficial |
| `COLLOCATION` | 搭配詞 | 母語者的固定搭配 | search information → look up information |
| `STRUCTURAL` | 句構 | 句型變化（倒裝、分詞構句、關係子句） | Not only do they…, but they also… |
| `RHETORICAL` | 修辭 | 語氣、強調、反面說法 | it is hard to find a student without… |
| `IDEA_DEVELOPMENT` | 論述發展 | 把觀點推進一步（一定會改變內容，所以要標示） | …so they can stay calm instead of panicking |
| `CONCISION` | 精簡 | 刪贅字、合併重複 | 兩句併成一句 |
| `COHERENCE` | 上下文銜接 | 轉折、承接、段落邏輯 | In this way, … |

程度用 CEFR 四級，對到學測語境的中文標籤：A2 基礎 / B1 學測中段 / B2 學測高分 / C1 進階欣賞。
Prompt 要求每一處至少一則 B1 或 B2（學測考生最該學的區間），C1 只當欣賞。

---

## 3. 資料契約（`expr-v1`）

唯一真實來源：`api/_lib/expressionContract.ts`（前端由 `src/lib/ai-teaching/expressionContract.ts` 轉出）。
JSON Schema（給外部工具與文件用）：`docs/ai-teaching/schema/expression-upgrade.schema.json`；
`verify:expression-upgrade` 的 D 段會比對 schema 與程式碼的 enum／數量是否一致。

```ts
ExpressionUpgradeOutput {
  schema_version: "expr-v1"
  items: ExpressionItem[]              // 5–10 處（短文：依句數下修，最少 3）
  learnables: Learnable[]              // 3–30 個
  notes_for_teacher_zh: string
}
ExpressionItem {
  item_ref: "E1"…, source_quote, why_selected_zh,
  variants: ExpressionVariant[]        // 每處 3–5 則
}
ExpressionVariant {
  variant_ref: "E1-V1"…, rewrite_en, translation_zh, teaching_point_zh,
  upgrade_type, level, usage_context_zh,
  preserves_meaning, extends_idea, meaning_change_note_zh | null
}
Learnable {
  learnable_ref: "L1"…, kind: WORD|PHRASE|COLLOCATION|PATTERN|EXPRESSION,
  text_en, meaning_zh, example_en, source_variant_refs: string[]
}
```

### 驗證結果分兩級

- **Issue（退回重做）**：見第 1 節表格，另含數量、enum、重複、中文欄位沒有中文、改寫與原句相同、ref 重複或懸空。
- **Flag（通過但提醒老師）**：`POSSIBLE_NEW_PROPER_NOUN`（句中出現作文沒有的大寫字）、`LONG_REWRITE`（改寫比原句長很多）。

---

## 4. Prompt

`api/_lib/expressionPrompts.ts`

- System prompt 中文撰寫，分：任務、教學價值優先順序、品質規則、學習單位、輸出格式。
- User message 只含：題目、作文內容、既有批改找到的錯誤句（讓模型知道哪些句子值得升級，但**不重複改錯**）、程度提示。**不含學生 ID、姓名、學校。**
- `EXPRESSION_PROMPT_VERSION = "expr-v1-<system prompt sha256 前 12 碼>"`：改了 prompt，版本自動變，快取自動失效。
- `expressionInputHash(essay, model)` = sha256(prompt 版本 + 模型 + 作文 + 排序後的錯誤句) → 去重與快取的鍵。

---

## 5. 產生流程（`api/_lib/expressionUpgrade.ts`）

```
generateExpressionUpgrade({ essay, ids, cache, caller? | apiKey?, maxAttempts=2, force? })
  1. inputHash = expressionInputHash(...)
  2. 快取命中 (essay_id, input_hash) 且非 force → 直接回傳 { fromCache: true }
  3. 呼叫模型（json_object 模式，temperature 0.4）
  4. validateExpressionUpgrade()
       ├─ OK → 寫入快取，回傳 output + flags + provenance
       └─ 有 issue → 把模型輸出 + expressionRepairInstruction(issues) 接到對話後面再試一次
  5. DeepSeekError.retriable → 重試；不可重試 → 立即 FAILED(MODEL_ERROR)
  6. 次數用完仍不合格 → FAILED(VALIDATION, issues)
```

`caller` 可注入：測試用腳本化的假模型，所以 **整個流程在 M0 是測過的，但一次都沒有打到真的 API**。

### Provenance（每一份產出都帶）

`essay_id, student_id, text_id, provider, model, prompt_version, schema_version, input_hash, generated_at, attempts`
在資料庫裡這些欄位由 trigger 鎖成**不可修改**，`ai_output` JSONB 也不可修改——老師的編輯另存，AI 原樣永遠留著。

---

## 6. 資料庫（migration 已寫好、本機測過、**未執行**）

| 檔案 | 內容 |
|---|---|
| `create_writing_expression_1_tables.sql` | 6 張表：sets / items / variants / learnables / bank_items / bank_events |
| `create_writing_expression_2_rpcs.sql` | 14 個 SECURITY DEFINER 函式（12 個對外、2 個內部輔助） |
| 兩個 `.rollback.sql` | 完整移除，測試腳本會確認不留殘骸 |

安全模型完全照抄 `create_writing_teacher_feedback.sql`：表格零權限 + RLS 開啟無 policy，只能走函式；
函式 `SET search_path = ''`；老師函式檢查 `is_admin()`；學生函式**不收 student_id 參數**，一律用 `auth.uid()`。

### 狀態機

```
         record_generation (service_role)
                  │
               DRAFT ──admin_publish──▶ PUBLISHED ──(新的一份發布)──▶ ARCHIVED
                  ▲                       │
                  └────admin_unpublish────┘
```

- 只有 DRAFT 可以編輯（update / add / mark）。
- 發布需要至少一則已挑選的改寫；同一篇作文同時只能有一份 PUBLISHED（partial unique index）。
- 學生只看得到 PUBLISHED，且只有「已挑選、未刪除」的內容；`ai_snapshot`、provenance、quality flags、給老師的備註都被拿掉。
- 刪除一定同時取消挑選（CHECK 約束）。

本機測試：`bash supabase/tests/run-expression-upgrade.sh` → **44 項全過**，rollback 乾淨。

---

## 7. 老師介面（原型：`/admin/ai-teaching/expression-lab` 的「老師審核」）

截圖：`screenshots/01-teacher-draft.png`、`02-teacher-edit-select.png`、`03-line-draft.png`、`09-mobile-teacher.png`

| 需求 | 原型做法 |
|---|---|
| 檢視 | 每一處顯示學生原句、為什麼選這句、所有版本（類型、程度、翻譯、教學重點、情境、原意標示） |
| 編輯 | Dialog 表單；即時檢查與資料庫 CHECK 相同的一致性規則；儲存後顯示「AI 原本：…」 |
| 刪除 | 軟刪除（淡化 + 虛線），可復原 |
| 新增 | 老師自己寫一則，ref `E{n}-T{k}`，標「老師新增」，預設挑選 |
| 選擇 | Checkbox；「一鍵挑選建議版本」每處挑第一個 B1/B2 |
| 確認後發布 | 未挑選時發布鍵停用；發布後所有編輯鍵停用，要先「取消發布」 |
| 複製成 LINE 訊息 | Dialog 顯示草稿 → 複製到剪貼簿。**不傳送** |
| 查看學生後續學習 | 收藏數、練習數、自主運用數、精熟數 |
| 品質提醒 | quality_flags 用 warning Alert 顯示在頂端 |

## 8. 學生介面（原型：「學生頁面」）

截圖：`04-student-view.png`、`05-student-compare.png`、`08-mobile-student.png`

| 需求 | 原型做法 |
|---|---|
| 原句下方 3–5 版本 | 每處一張 Card，原句用左邊框引用樣式 |
| 展開解釋 | Collapsible「看解釋」：翻譯、為什麼更好、什麼時候用、原意標示 |
| 收藏單一表達 | 每則改寫旁的「收藏」 |
| 收藏整個句型 | 下方「可以帶到下一篇作文的表達」區，每個學習單位可收藏 |
| 寫入個人筆記 | 「寫筆記」→ Dialog 輸入個人註記 → 收藏時一起存 |
| 比較版本 | 「比較版本」→ 表格並排：寫法、類型、程度、原意、差在哪裡 |
| 未發布 | 空狀態：「老師還在準備這篇作文的進階表達」 |

設計系統：全部用既有 shadcn 元件與 token（`bg-primary/10 border-primary/20` 等），沒有新增任何顏色；
七種類型對到七個既有語意色。手機 390px 寬度無水平捲動（Playwright 驗證）。

---

## 9. 正式上線還需要的工作（**未做，需要你批准**）

1. **執行 migration**（先 staging 再 production）。目前檔頭標 🛑「尚未經過審核，不要執行」。
2. **新增 API 端點**。建議設計（未實作，因為 push 會觸發 Vercel preview 部署）：
   - `POST /api/expression-upgrade`（admin only）：老師在批改頁按「產生進階表達」→ 呼叫 `generateExpressionUpgrade` → `writing_expression_record_generation`。
   - 或放進既有 `writing-queue-worker` 當第三階段（批改完成後自動排隊）。**建議先做手動按鈕**，確認品質與成本再自動化。
   - 用 feature flag（例如 `EXPRESSION_UPGRADE_ENABLED`）包起來，預設關閉。
   - 每日上限沿用 `writing_daily_analysis_cap()` 的做法，另設獨立上限（建議 50/日起步）。
3. **把原型頁的資料層換成 RPC**：`expressionLabStore` 的每個函式一對一對應一個 RPC，畫面元件不用改。
4. **把學生端接進既有作文報告頁**（目前只在原型頁裡）。
5. **成本評估**：一篇作文約 1 次呼叫（失敗時 2 次），輸入約 1.5k tokens、輸出約 4–6k tokens。實際數字要用真的 API 跑 10–20 篇虛構作文量測——**需要你批准才能呼叫付費 API**。
6. **品質評估**：用 10–20 篇虛構作文跑真模型，人工檢查「機械換字」「捏造」「類型分布」的實際比例。驗證器會擋掉最明顯的問題，但教學品質只能人看。

> 真模型評估結果與據此提出的 prompt／端點設計修改：見 `07_DEEPSEEK_EVAL.md`。

## 10. 已知限制與設計不確定性

- `MECHANICAL_SWAP` 用 token 差異判斷，換兩個字的機械改寫擋不到；這部分靠老師審核。
- 「新專有名詞」只是 flag 不是 reject：學生寫 smartphone、改寫寫 iPhone 這類情況需要人判斷。
- `minItemsForEssay` 對非常短的作文（<3 句）會要求 3 處，可能逼模型挑不值得改的句子。正式版可以讓短文直接跳過。
- 多位老師：目前 `is_admin()` 是單一 email，資料表的 `created_by` 已預留，但沒有「哪位老師負責哪位學生」的概念。
