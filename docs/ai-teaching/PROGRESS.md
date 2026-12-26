# AI Teaching M0 · 進度紀錄

Branch：`claude/eloquent-franklin-tl13n6`（未合併、未開 PR）

| 時間順序 | 項目 | 優先級 | 狀態 | Commit |
|---|---|---|---|---|
| 1 | 確認工作樹乾淨、沿用既有 branch | — | ✅ | — |
| 2 | Task A 系統盤點 → `01_SYSTEM_AUDIT.md` | P0 | ✅ | e0e9d83 |
| 3 | Task B DeepTutor／deepseek-harness 研究 → `02_DEEPTUTOR_DSH_STUDY.md`（clone 在 repo 外） | P1 | ✅ | e0e9d83 |
| 4 | Task C 資料契約、JSON Schema、Prompt、產生流程（重試／去重／快取）、驗證器 | P0 | ✅ | e0e9d83 |
| 5 | Task C/D 資料庫 migration + rollback + 本機 Postgres 測試 44 項 | P0 | ✅（**未執行到任何真實資料庫**） | 3f83d3c |
| 6 | Task C 老師審核／學生頁面原型、Task D 表達筆記／運用分析原型、LINE 草稿 | P0 | ✅ | 9a397b7 |
| 7 | Task E Concierge 資料契約、審核狀態機、審核佇列原型 | P1 | ✅ | de914aa |
| 8 | 文件 03、04 | P0/P1 | ✅ | de914aa |
| 9 | 文件 05、06、PROGRESS、FINAL_REPORT | P1/P2 | ✅ | 本次 commit |

## 遇到的設計不確定性（已記錄，未阻擋其他工作）

1. **精熟門檻**：目前 `MASTERY_RULE = 兩篇不同作文 + 至少一次老師確認`。是否太嚴／太鬆需要你決定。
2. **產生時機**：老師手動按鈕 vs 批改完成後自動排隊。建議先手動。
3. **學生是否能看到 C1 版本**：目前 prompt 會產生 C1，老師可選可不選。
4. **L1 自動化**：規格說 L1 可自動化，M0 刻意全部需要核准（沒有傳送管道）。
5. **既有 AI 報告是「完成即給學生看」，進階表達法是「老師發布才看得到」**：兩種流程並存是刻意的，但學生可能疑惑為什麼有時看得到、有時看不到。
6. **短作文**：少於 3 句時仍要求 3 處，可能逼出不值得改的句子。

## 環境備註

- 本機 Postgres 16 測試叢集：`/var/lib/postgresql/expr-m0`，port 55432（測試完已停止）。
- 專案鎖定的 Playwright 與環境預裝的瀏覽器版本不同，UI 驗證要用 `PW_CHROMIUM=/opt/pw-browsers/chromium`（或你電腦上的 Chrome 路徑）。
