# 06 · 長期學習診斷架構（Learning Memory）

> M0 範圍：**只有架構設計**，沒有程式、沒有 migration。（規格 P2）
> 參考 DeepTutor 的三層記憶（詳見 02），但依 GSAT 現有資料結構調整：DeepTutor 用檔案／SQLite 存單人資料，
> 我們是多學生、Postgres + RLS、老師在迴圈裡。

---

## 1. 三層

```
L3 能力畫像、教學策略、學習處方          ← 老師可見、可改；學生看「給學生的版本」
   ▲ 只從 L2 推導，每一句都連回 L2
L2 有證據支持的學習事實                    ← 每一筆事實列出它的 L1 證據；可被推翻
   ▲ 由規則或 AI 從 L1 萃取，附信心與判斷者
L1 原始紀錄（作文、答題、字卡、口說…）     ← 只增不改；已經存在大部分
```

### 核心規則

1. **L1 不可修改**（已有的 append-only 表照舊；新的也一樣）。
2. **L2 每一筆都要有 L1 證據**（至少一筆 `source_table + source_id`）。沒有證據的「事實」不能存。
3. **L3 每一個結論都要連到 L2**。老師看到「建議加強倒裝句」時，點下去要能看到是哪幾篇作文的哪幾句。
4. **UNMEASURED ≠ WEAK**（沿用既有原則，`analysisContract.ts:146-160`）：沒有資料的能力標「未測量」，不是「弱」。
5. **「本篇沒出錯」≠ 精熟**：精熟需要正向證據（自主正確使用），不能用「沒錯誤」推得。
6. **獨立 vs 有協助**（借鏡 DeepTutor Mastery Path）：每筆證據標記學生是獨立完成、有提示、還是看過答案；有協助的證據權重較低，且有上限。

---

## 2. L1 原始紀錄：現有資料表盤點

| 領域 | 已存在的表 | 狀態 |
|---|---|---|
| 作文 | `writing_submissions`、`writing_analyses`、`writing_error_findings`、`writing_teacher_feedback` | ✅ 完整 |
| 作文進階表達 | `writing_expression_*`（M0 新增，migration 未執行） | 🟡 |
| 閱讀 | `reading_sessions`、`reading_attempts`（含作答時間、改答次數、第一個答案） | ✅ 完整 |
| 字卡 | `lexical_attempts`、`student_lexical_mastery`（另有兩套舊進度表） | ✅（三套並存是技術債） |
| 作業 | `learn_task_assignees`（學生自述 vs 老師確認）、`learn_task_logs` | ✅ |
| 影片 | `learn_lesson_progress`（實際觀看秒數） | ✅ |
| 口說 | `speaking_recordings`、`speaking_analyses` | 🟡 預設關閉；**依規格，待既有功能完成後再整合** |
| 出缺席 | **不存在** | ❌ |

結論：**L1 不需要新建一個大表**。新增的只有統一的「證據指標」格式：

```ts
EvidenceRef { source_table, source_id, student_id, observed_at, assistance: "INDEPENDENT" | "PROMPTED" | "SHOWN_ANSWER" | "UNKNOWN" }
```

---

## 3. L2 學習事實

```
learning_facts
  fact_id, student_id, domain (WRITING|READING|LEXICAL|...),
  fact_type,            -- 見下表
  subject_key,          -- 例如 error_code=SVA、learnable_ref、reading skill、lexical_item_id
  polarity (POSITIVE|NEGATIVE),
  confidence (0–1), judged_by (RULE|AI|TEACHER),
  first_observed_at, last_observed_at, evidence_count,
  superseded_by (fact_id|null),       -- 被推翻或更新時指向新事實，不刪除
  created_at
learning_fact_evidence
  fact_id, source_table, source_id, observed_at, assistance
```

| fact_type | 例子 | 由誰產生 |
|---|---|---|
| `RECURRING_ERROR` | 「3 篇作文都出現主謂不一致」 | 規則（錯誤指紋已經在算） |
| `ERROR_RESOLVED` | 「最近 3 篇沒有再出現，且有 2 次正確使用」 | 規則 + 正向證據 |
| `EXPRESSION_APPLIED` | 「自主正確使用 a valuable tool for」 | AI 判斷 + 老師確認（04） |
| `SKILL_GAP` | 「推論題正確率 40%，n=15」 | 規則（要有最少樣本數） |
| `VOCAB_RETAINED` | 「Level 4 單字 30 天後仍記得 82%」 | 規則 |

信心上限（借鏡 DeepTutor：一次答對最多 0.5、兩次最多 0.8）：
- 只有 1 筆證據 → 信心 ≤ 0.5
- 2 筆、來自不同作業 → ≤ 0.8
- ≥ 3 筆或老師確認 → 可到 1.0
- 所有證據都是「有協助」→ ≤ 0.5

---

## 4. L3 能力畫像、策略、處方

| 規格提到的功能 | 現況 | 在本架構的位置 |
|---|---|---|
| **Personal Error Fingerprint** | ✅ 寫作已上線（老師與學生都看得到） | L2 `RECURRING_ERROR` 的現成來源；不重做 |
| **English Capability Map** | ❌ repo 中不存在（`AbilitySnapshot.tsx` 明說沒有持久化能力模型） | L3：把 L2 依「領域 × 技能」彙整成地圖；格子沒資料顯示「未測量」 |
| **12 週學習處方** | ❌ 不存在 | L3：老師核准的計畫，每週目標連到 L2 事實；每週結束比對新的 L2 |
| **知識漏洞偵測** | ❌ 不存在（DeepTutor 有概念） | L2 `SKILL_GAP`（規則，最少樣本數） |
| **微型補救課程** | ❌ 不存在 | L3 處方的一種「介入」；素材庫需另建 |
| **智慧錯題變形** | ❌ 不存在（閱讀錯題資料完整，但沒有錯題本） | L3 介入；用 AI 依錯題產生變形題，題目要老師審 |
| **教學介入成效追蹤** | ❌ 不存在 | 見第 5 節 |

```
student_profiles_l3           -- 一個學生一份「目前版本」，舊版保留
  student_id, version, capability_map jsonb, summary_zh, generated_from_fact_ids[], approved_by, created_at
prescriptions
  prescription_id, student_id, starts_on, weeks (預設 12), status (DRAFT|ACTIVE|DONE|CANCELLED), approved_by
prescription_goals
  prescription_id, week, goal_zh, target_fact_type, target_subject_key, success_rule jsonb
interventions
  intervention_id, student_id, kind (HANDOUT|MICRO_LESSON|VARIANT_DRILL|EXPRESSION_SET|TEACHER_TALK),
  target_fact_ids[], delivered_at, source_ref
```

L3 的 AI 產出（畫像摘要、處方草稿）**一律 DRAFT，老師核准才生效**——和進階表達法、訊息審核同一套原則。

---

## 5. 介入成效追蹤

每一個介入（講義、微課程、進階表達教材、老師面談）記錄它**針對哪些 L2 事實**。之後比對：

```
介入前：RECURRING_ERROR(SVA) 信心 0.8，最近 4 週 5 次
介入後 4 週：同一事實 → 出現 1 次，另有 ERROR_RESOLVED 證據 2 筆
→ 成效：改善（附所有 L1 證據）
```

注意：沒有對照組，所以只能說「介入後有改善」，**不能說「因為介入而改善」**。畫面文案要誠實。

---

## 6. 和 M0 已做的東西怎麼接

| M0 產出 | 在三層裡的位置 |
|---|---|
| `writing_expression_sets/items/variants`（AI 原樣 + 老師編輯） | L1（教材本身是一種介入，記在 `interventions`） |
| `writing_expression_bank_events`（append-only，USAGE_JUDGED 必帶 essay_id） | L1 |
| `deriveStatus()` 的 APPLIED / MASTERED | L2 `EXPRESSION_APPLIED` 的雛形；`MASTERY_RULE` 就是信心上限的特例 |
| Concierge `Evidence`（source + source_id + observed_at） | 就是 `EvidenceRef`；訊息裡的每一句都能連回 L1 |

## 7. 建議順序

1. 統一 `EvidenceRef` 格式（先用在 Concierge 和表達筆記）。
2. `learning_facts` 先只放寫作：錯誤指紋 → `RECURRING_ERROR`、表達筆記 → `EXPRESSION_APPLIED`。資料都有，風險低。
3. 閱讀 `SKILL_GAP`（資料完整，只差規則與最少樣本數）。
4. Capability Map 畫面（只讀 L2，空格子顯示未測量）。
5. 處方與介入追蹤（需要老師工作流程，先訪談再做）。
6. 口說：等口說系統完成、且有 rubric 證據後再接。
