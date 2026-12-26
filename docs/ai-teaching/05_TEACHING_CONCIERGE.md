# 05 · Teaching Concierge（教師 AI 秘書）架構

> M0 範圍：規格、資料契約、介面原型。
> 程式：`api/_lib/conciergeContract.ts`（純函式，`npm run verify:concierge` 26 項）。
> 原型：`/admin/ai-teaching/concierge-lab`（RequireAdmin，虛構資料）。截圖 `screenshots/10-concierge-queue.png`。
> 🛑 **沒有任何傳送程式**。`SENDING_ENABLED = false`；狀態機的 `SEND` 動作一律丟 `SENDING_DISABLED`；畫面上的「傳送」鍵永遠停用。

---

## 1. 現況（來自 01 盤點，決定了這份設計的邊界）

| 需要的東西 | 現況 | 對設計的影響 |
|---|---|---|
| LINE 串接 | **完全不存在** | M0 只能「複製」；正式串接是獨立專案 |
| 家長資料 | `learn.guardian_links` 只在設計文件，**沒有暴露給 app** | 家長訊息（9、10、12）在家長綁定上線前只能做草稿 |
| 多位老師 | `is_admin()` 是單一 email；班級沒有 `teacher_id` | 「哪位老師審核」目前就是唯一的管理員 |
| 推播 | Web Push（`send-daily-reminders.ts`）＋老師待批改摘要 | L1 的「給老師」通知可以沿用 Web Push，不用 LINE |
| 作業完成度 | `learn_task_assignees`（學生自述 ≠ 老師確認） | 作業提醒的證據要分清楚是哪一種 |
| 寫作錯誤指紋 | 已上線（`writing_admin_error_*`） | 能力 3「重複寫作錯誤」的資料已經有了 |
| 排程 | Vercel cron 頻率有限 | 每日彙整掛在既有 `send-daily-reminders` 後面最省事 |

---

## 2. 12 項能力

| # | 能力 | 對象 | 預設等級 | 主要資料來源（L1 原始紀錄） | 現在做得到嗎 |
|---|---|---|---|---|---|
| 1 | 每日關注名單 | 老師 | L1 | 作文提交、作業狀態、錯誤指紋、閱讀作答 | ✅ 資料都在，缺彙整 |
| 2 | 作業未完成提醒 | 學生 | L1 | `learn_task_assignees` | ✅ |
| 3 | 重複寫作錯誤 | 老師／學生 | L2 | `writing_error_findings` | ✅ |
| 4 | 近期具體進步 | 學生 | L2 | 表達筆記運用判斷、錯誤次數下降 | ⚠️ 需要 04 的運用判斷 |
| 5 | 課前情報摘要 | 老師 | L1 | 班級成員 + 1、3、4 | ✅（`TeacherSessionWorkspace` 目前是 mock，可接） |
| 6 | 全班共同弱點 | 老師 | L2 | 錯誤指紋按班級彙總 | ✅ 需要新 RPC |
| 7 | 個人化補救講義建議 | 老師 | **L3** | 錯誤指紋 + 表達筆記 | ⚠️ 需要講義素材庫 |
| 8 | 缺課補課安排 | 學生 | L2 | **沒有出缺席紀錄** | ❌ 缺資料 |
| 9 | 家教家長週報 | 家長 | **L3** | 1–4 彙整 | ❌ 缺家長綁定 |
| 10 | 團班家長標準化報告 | 家長 | **L3** | 同上，固定模板 | ❌ 缺家長綁定 |
| 11 | 學生 LINE 訊息 | 學生 | L2 | 任一能力的產出 | ⚠️ 只能複製 |
| 12 | 家長 LINE 訊息 | 家長 | **L3** | 任一能力的產出 | ❌ 缺家長綁定、只能複製 |

---

## 3. 通知分級

| 等級 | 規格定義 | 我們的判定規則（`levelFor`） | M0 處理方式 | 未來 |
|---|---|---|---|---|
| **L1** | 低風險例行提醒，可自動化 | 能力預設 | **仍需老師核准**（沒有傳送管道，也不該有） | 開放後可自動送，但仍跑規則檢查 |
| **L2** | 有資料證據的個人化通知，需規則檢查 | 能力預設 | 規則檢查 + 老師核准 | 規則全過可批次核准 |
| **L3** | 深度教學判斷、重大異常或家長訊息，原則上由教師審核 | 對象是家長 → L3；標記為重大異常 → L3；講義建議、家長報告 → L3 | 規則檢查 + 老師逐則核准 | **永遠逐則審核** |

`needsApproval()` 目前對所有等級回傳 `true`。未來開放 L1 自動化只改這一個函式。

### 規則檢查（`checkRules`）

| 代碼 | 嚴重度 | 規則 |
|---|---|---|
| `EVIDENCE_REQUIRED` | 錯誤 | L2／L3 至少一筆證據。證據指回 L1 原始紀錄（來源表 + id + 觀察時間） |
| `CONTAINS_IDENTIFIER` | 錯誤 | 內文出現 UUID、email、台灣手機號碼 |
| `OTHER_STUDENT_NAMED` | 錯誤 | 家長訊息提到別的學生（防止「比某某好」這種比較，也防止個資外洩） |
| `TOO_LONG` | 錯誤 | 超過 LINE 單則 5000 字 |
| `EMPTY_BODY` | 錯誤 | 空白 |
| `QUIET_HOURS` | 警告 | 台灣時間 21:30–08:00 |

有錯誤 → `BLOCKED`，不能核准；老師編輯修正後自動重跑。**核准當下會再檢查一次**（送審後名單或證據可能變了）。

---

## 4. 訊息草稿 → 審核 → 傳送 狀態機

```
            SUBMIT（跑規則）
  DRAFT ─────────────────────┬──▶ BLOCKED ──EDIT（重跑規則）──┐
                             │                               ▼
                             └──▶ PENDING_REVIEW ◀──EDIT────────┤
                                     │      ▲                   │
                              APPROVE│      │EDIT（核准失效）     │
                                     ▼      │                   │
                                  APPROVED ─┘                   │
                                     │ REJECT ──▶ REJECTED ─────┘ (SUBMIT/EDIT 可重來)
                                     │
                                COPY │       SEND ──▶ ✗ SENDING_DISABLED（M0）
                                     ▼
                                  COPIED（M0 唯一出口）

  任何未完成狀態 ──CANCEL──▶ CANCELLED
```

借鏡 deepseek-harness 的 approval 原則（見 02）：

1. **沒有核准就不能往下走**：`COPY` 檢查 `status === APPROVED && approved_version === version`。
2. **一次核准只對一個版本有效**：核准後編輯 → `version + 1`、`approved_version = null`、回到 `PENDING_REVIEW`。
3. **全部留紀錄**：每次轉換寫入 `history`（時間、系統或老師、動作、前後狀態、版本、備註）。正式版存成 append-only 資料表，和 `writing_expression_bank_events` 同一種 trigger。

`deepseek-harness` 預設會把對話內容上傳到它的服務——這是我們**不採用它本體**、只借設計的原因之一。

---

## 5. 審核介面（原型已做）

- 依等級排序（L3 → L2 → L1），頂端顯示「需要處理 N 則」。
- 每張卡片：等級、能力、對象與稱呼、狀態、版本號、內文、規則錯誤（紅色 Alert）、警告、證據清單、紀錄（可展開）。
- 動作：核准、編輯（存檔即需重新核准）、複製（未核准會被狀態機擋下並提示）、退回、不送了、傳送（停用，Tooltip 說明）。
- 示範資料涵蓋：L1 作業提醒、L2 近期進步、L3 家長週報、被擋的家長訊息（提到別的學生）、被擋的老師通知（沒證據）。

---

## 6. 正式版資料表（草案，未寫 migration）

```
concierge_drafts
  draft_id, capability, audience, level, recipient_ref (伺服器端對應，不給前端),
  subject_student_id, body, status, version, approved_version, approved_by,
  rule_results jsonb, prompt_version, model, created_at
concierge_draft_evidence
  draft_id, evidence_source, evidence_source_id, summary_zh, observed_at
concierge_draft_events          -- append-only
  draft_id, at, actor_id, action, from_status, to_status, version, note
concierge_deliveries            -- 只有 SENDING_ENABLED 之後才會有資料
  draft_id, version, channel(LINE|WEB_PUSH), provider_message_id, sent_at, error
```

安全模型沿用寫作模組：零 grant、RLS 無 policy、只走 `is_admin()` 檢查的 SECURITY DEFINER 函式。

---

## 7. 開放傳送之前必須先有的（**需要你決定**）

1. LINE 官方帳號 + Messaging API（付費方案、訊息量計價），以及 channel secret 的保管方式。
2. 學生／家長的 LINE userId 綁定流程（加好友 + 綁定碼），以及家長身分驗證（`guardian_links` 上線）。
3. 退訂與通知偏好（每人可關閉哪些類型）。
4. 家長訊息的隱私政策告知與同意。
5. 傳送失敗重試、去重（同一 draft 同一版本只送一次）。
6. 每日傳送上限與成本監控。

## 8. 建議的實作順序

1. **能力 1、5（給老師）**：不需要 LINE、不需要家長，只用 Web Push 或後台頁。風險最低、最快有用。
2. **能力 3、6**：錯誤指紋已上線，只差彙整 RPC 與文案。
3. **能力 11（學生訊息，複製出口）**：接上進階表達法的 LINE 草稿（`lineDraft.ts` 已做）。
4. **能力 4**：等表達筆記的運用判斷上線。
5. **家長相關（9、10、12）**：等家長綁定與 LINE 串接，且永遠 L3。
6. **能力 8**：需要先有出缺席資料。
