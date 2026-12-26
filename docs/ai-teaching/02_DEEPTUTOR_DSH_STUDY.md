# 02 — DeepTutor 與 DeepSeek Harness 研究報告

> 範圍：評估 HKUDS/DeepTutor 與 deepseek-ai/deepseek-harness 中，哪些設計可供 GSAT（React/Vite + Supabase Postgres RLS + Vercel Serverless + DeepSeek 作文批改 queue/worker）參考。
> 本文件**只做研究**：沒有把任何 DeepTutor / DSH 程式碼複製進 GSAT，沒有新增依賴，也沒有執行任何一個專案或呼叫付費 API。

## 0. 研究方法與證據等級

| 項目 | 內容 |
| --- | --- |
| DeepTutor 來源 | `git clone --depth 1 https://github.com/HKUDS/deeptutor` → `/home/user/hkuds/deeptutor`，commit `37d9d984683e014a17c01751baf391dbe2933eec`（2026-12-20），README 標示版本 v1.7.7 |
| DSH 來源 | `git clone --depth 1 https://github.com/deepseek-ai/deepseek-harness` → `/home/user/deepseek-ai/deepseek-harness`，commit `e018ed8b99eca2bef24dcd5299146e4e9ab002c4`（2026-12-23） |
| 讀取方式 | 只讀原始碼與 repo 內文件；依賴授權另查 PyPI JSON metadata（免費、公開） |
| 證據標記 | **【已驗證】** 直接讀到程式碼或文件；**【推論】** 依架構推斷，未逐行確認；**【未確認】** 找不到證據或資訊不足 |

兩個 repo 都存在，clone 成功。下文的檔案路徑都是相對於各自 repo 根目錄。

---

## 1. DeepTutor 概觀

【已驗證】DeepTutor 是 **Python（3.11–3.14）後端 + Next.js 前端** 的「agent-native 學習工作區」，可單機或 Docker 自架。資料存在本機的 `data/` 目錄樹，使用 JSON、Markdown 與 SQLite（`docs/pages/en/docs/self-hosting/multi-user.md` 的「Workspace layout」段落），**沒有用 Postgres**。README 的 Key Features 寫道：

> "Inspectable memory — L1 traces, L2 facts, and L3 synthesis make personalization visible and editable, with evidence links you can audit in the Memory Graph."（`README.md`，Key Features）

和 GSAT 最根本的落差：DeepTutor 是**長駐 Python 程序**，有 asyncio 背景任務、in-memory run manager 和本機檔案系統；GSAT 則是 **TypeScript + Vercel 無狀態函式 + Supabase RLS**。所以 DeepTutor 的程式碼幾乎不可能「直接重用」，能拿的主要是**資料契約與 Prompt 設計規則**。

---

## 2. DeepTutor 逐項研究

### 2.1 L1 Traces / L2 Facts / L3 Synthesis 三層可審計記憶

**【已驗證】這個機制存在，但 L1 有兩種說法，名稱不完全一致：**

- `deeptutor/services/memory/paths.py` L1–12 的 docstring：
  ```
  trace/<surface>/<YYYY-MM-DD>.jsonl    (L1, append-only)
  L2/<surface>.md                       (L2, per-surface summaries)
  L3/<recent|profile|scope|preferences>.md  (L3, cross-surface)
  ```
- `deeptutor/services/memory/trace.py` L1：`"""L1 raw event trace: append-only JSONL files, one per surface per UTC day.`。`TraceEvent` 欄位有 `id, ts, surface, kind, payload, session_id, turn_id`（L35–60）。
- 官方使用者文件 `docs/pages/en/docs/learning-workspace/memory.md` L19–23 卻把 L1 叫作 **"Workspace mirror"**（LIVE），指的是 `snapshot/<surface>/`，也就是工作區實體的指紋與 append-only 變更紀錄，由 `deeptutor/services/memory/snapshot/__init__.py` 實作。L2 Update 實際上讀的是 **snapshot 實體**，不是 trace（`consolidator/modes/update.py` L24–25 `import snapshot as snap`；memory.md L41 寫 "L2 Update reads the current workspace snapshot directly"）。
- 結論：README 寫的「L1 traces」在程式碼裡對應兩樣東西：(a) 原始事件 trace JSONL、(b) 工作區 snapshot。**L2 引用的是 (b) 的 entity id**。
- Surface 是固定的 enum：`chat, notebook, quiz, kb, book, partner, cowriter`（`paths.py` Surface Literal）。
- L3 slot：`recent, profile, scope, preferences`。其中 `preferences` **不會**被自動整合，只能由 chat 明確呼叫 `write_memory` 寫入（`update.py` L377–378：`raise ValueError("preferences.md is not auto-consolidated")`）。
- 引用粒度不一致：文件明說 L2 → L1 可以指到單一 entity，但 L3 → L2 通常只指到「整個 surface」（memory.md L25、L33）。所以這**不是**完整的端到端證據鏈。

**對 GSAT 的映射建議【推論】**

| DeepTutor | GSAT 對應 |
| --- | --- |
| L1 trace / snapshot | 既有原始資料表：作文提交、批改結果、閱讀作答、字卡複習（不必新建，只需要穩定 id） |
| L2 per-surface facts（Markdown 加 refs） | 新表，例如 `learning_facts(id, student_id, surface, text, refs jsonb, created_by_run, status)`，每筆至少一個 ref |
| L3 synthesis（profile/recent/scope） | 新表，例如 `learner_synthesis(student_id, slot, body, refs, version)`，教師可見、可編輯 |

**判定：C 建議參考後自行實作。** 原因：儲存媒介是本機 Markdown 加 JSON meta，與 Supabase RLS 不相容；Python asyncio 也不能搬到 Vercel。但「每筆事實必須引用來源 id、引用池受限、禁止絕對化用語」這套規則非常值得照抄成 GSAT 自己的 Prompt 與 schema 規則。

### 2.2 記憶更新、修正與證據追溯

【已驗證】三種整合模式：`update`、`audit`、`dedup`（`consolidator/runs.py` L40 `RunMode = Literal["update", "audit", "dedup"]`）。

1. **Update（增量萃取）**：`consolidator/modes/update.py` L1–17 的演算法說明是：用 `*.meta.json` 做 id 集合差分，算出「上次之後的新資料」→ 依時間串接 → 依段落邊界切 chunk → 每個 chunk 呼叫一次 LLM → **依 ref pool 過濾** → 原子寫入。
   - Prompt `consolidator/prompts/en/update_l2.yaml` 的硬規則：
     > "Every fact must have ≥1 ref. Each ref must come from the "Chunk-local citeable refs" list … do NOT invent ids"
     > "If nothing material is in this chunk, emit `{"facts": []}` — that is a correct, expected answer."
   - 程式端也會驗證：`validate_fact_refs(...)`（`update.py` L270–289）丟掉不在 pool 內的 ref，並把 `refs_dropped` 計數寫進事件。
2. **Audit（依原始證據逐行修正）**：`consolidator/prompts/en/audit_l2.yaml` 把每一行 L2 和它的**完整原始來源**放在一起給 LLM，輸出 `replace / delete / insert` 行級操作。每個操作都要附 `reason`，replace/insert 也必須引用 refs。原文：`"When nothing needs fixing, emit {"edits": []}. Don't churn."`
3. **禁用絕對化用語守門**：`consolidator/guards.py` L20–45 的 `BANNED_PHRASES` 包含 `mastered, always, never, fully understands, 完全掌握, 总是…`，在操作送出當下就會擋下。被引號「」包住的學生原話則不受限（L60–76）。
4. **可撤銷**：HTTP API `POST /api/memory/runs/{run_id}/undo`（`deeptutor/api/routers/memory.py` L373–388），會還原該次 run 的最後一次寫入。另有 `PUT /api/memory/doc/{layer}/{key}` 讓使用者直接編輯（`docs/pages/en/docs/developers/reference/http-api.md` Memory 段）。
5. **限制**：run manager 存在記憶體裡，`runs.py` L9–14 寫明 "Crash / restart wipes them — that's acceptable"。這在 Serverless 環境不可行。

**判定：C 建議參考後自行實作。** GSAT 可以把這套做法翻成：
- `memory_runs` 表（mode、input_watermark、status、model、prompt_version）加上 `memory_fact_revisions` 表（每次 replace/delete 都留舊值和 reason），用來取代 undo 的 in-memory 機制；
- 用 Zod 驗證 LLM 回傳的 `facts[].refs ⊆ allowedRefs`，在伺服器端丟棄捏造的 id；
- 把禁用詞清單擴充成繁體中文版（例如「完全掌握、已精熟、總是、從不、非常擅長」），直接接到 Writing Expression Bank 的「不可只憑文字比對就判定精熟」需求。

### 2.3 錯題庫與知識漏洞診斷

【已驗證】
- **錯題庫**：`deeptutor/services/practice/storage.py` 的 SQLite `practice_review_state` 有 `is_mistake`、`first_wrong_at`、`due_at`、`review_count`、`version` 等欄位（L32 起），並用 trigger 處理「AI 判定為正確後，未練習過的錯題移出」（L76–85）。開發文件 `docs-for-dev/PRACTICE.md` 寫道：「練習中的新錯誤會自動進入錯題。複習答對後題目仍保留在錯題集合…標記『已掌握』會暫停每日安排」。
- **SRS**：`deeptutor/services/practice/scheduler.py` L1–4：`"This is an SM-2-style cold-start policy, not a fitted FSRS model. Review events are retained so a future scheduler can replay them"`。
- **錯誤分類**：`deeptutor/learning/models.py` L37 起的 `ErrorType` 有 `structural / deviation / application / metacognitive` 四類；`ErrorRecord` 則有 `self_attribution`、`ai_confirmation`、`retry_history`、`status: active|retrying|review|graduated`。
- **「知識漏洞診斷」**：沒有找到獨立的 gap-detection 模組。grep `misconception|knowledge gap|weakness` 在 `learning/`、`services/practice/`、`agents/` 都沒有命中。診斷是內嵌在 Mastery Path 的 `LearningStage.DIAGNOSTIC / ERROR_DIAGNOSIS` 階段（`models.py` `LearningStage`）和 `DiagnosticResult.module_mastery`（每個 module 一個分數）裡。**【已驗證：無獨立模組】**

**判定：C 建議參考後自行實作。** GSAT 已有閱讀測驗錯題與字卡 SRS（詳見 01_SYSTEM_AUDIT）。值得借用的是：
- 「錯題歷史不因答對而抹除」（`first_wrong_at` 保留）；
- 錯誤分四類，並分開存「學生自我歸因」和「AI 確認」；
- 保留所有 review event，未來可以換排程演算法重算。
SQLite trigger 不必照抄，Postgres 可以用 trigger 或 RPC 自己寫。

### 2.4 Mastery Path（精熟學習路徑）

【已驗證】
- 文件 `docs/pages/en/docs/learning-workspace/mastery.md` L41–45：知識點分成 *memory / procedure / concept / design* 四型，"The type decides what counts as evidence"、"Reading an answer is not enough to show a concept or a design skill."
- **評量和自我宣稱分開存**：L19「an assessment, or your own statement that you have it. Those two are stored separately.」程式端是 `LearnerMasteryOverride`（`models.py` L612）："Explicit learner claim that bypasses, but never impersonates, evidence."
- **獨立作答 vs 有協助**：`QuizAttempt`（`models.py` L123–156）有 `independent: bool = True`（L140）、`assistance_used: bool = False`（L149）、`voided` / `void_reason`（題目或答案錯誤時作廢，不計入精熟度），以及 `completes_question_id`（補完部分答案只算練習，不算獨立證據）。
- **精熟度公式**：`deeptutor/learning/mastery.py` 用近期加權正確率，加上**低證據上限**：`_CONFIDENCE_CAP = {1: 0.5, 2: 0.8}`，也就是只答 1 題時最高 0.5，2 題時最高 0.8。原文："a single lucky answer cannot "master" a point"。
- 複習間隔依知識型別而不同：`deeptutor/learning/scheduler.py` `INTERVAL_SEQUENCES`（MEMORY `[0,1,3,7,14,30,60]`、DESIGN `[14,28]`…）。
- `TeachingObservation`（`models.py` L643）："A teaching attempt or difficulty; never an assessment of mastery"，`basis: learner_report|tentative`。

**判定：C 建議參考後自行實作（高價值）。** 這部分和 GSAT Task D（EXPOSED→SAVED→PRACTICED→APPLIED→MASTERED）的需求幾乎一一對應：
- 「曾經看過 / 使用但不正確 / 在提示下使用 / 在新作文中自主正確使用」→ 對應 `independent`、`assistance_used`、`result=partial|incorrect`；
- 「不能只靠文字比對就判定精熟」→ 對應低證據上限，以及 MASTERED 必須來自多篇獨立作文的評量，不接受單次命中或自我宣稱；
- 自我宣稱 / 教師覆寫要另外存，不能冒充證據。
程式碼是 Python 加 Pydantic，GSAT 應該用 TS + Zod + Postgres 自己重寫，公式只有約 15 行，可以參考概念後自行撰寫。

### 2.5 AI 寫作與教材生成

【已驗證】
- **Co-Writer**：`deeptutor/co_writer/edit_agent.py` L134 只有 `action: Literal["rewrite", "shorten", "expand"]` 三種通用改寫，Prompt 在 `co_writer/prompts/{en,zh}/edit_agent.yaml`。**沒有**「多版本進階表達、改寫類型分類、教學重點、CEFR 程度」這類結構化輸出，也沒有針對 EFL 作文的設計。
- **教材生成**：Book Engine（`deeptutor/book/`，有 `spine_synthesizer.py`、`page_planner.py`）、Quiz 生成（`deeptutor/agents/question/pipeline.py`）、Video lesson、Math Animator。這些偏向「從知識庫生成章節或題目」，屬於重量級 RAG 管線。
- **EduHub 社群技能**：`eduhub/skills/registry.official.deeptutor/clawhub-english-homework-grader/SKILL.md` 的對象是**小學 3–6 年級（CEFR A1–A2）**，`license: MIT-0`。和學測程度（約 B1–B2）不符。其他第三方 skill 的授權各自不同，要逐一檢查。

**判定：D 不適合 GSAT（作為現成功能）／C（作為 Prompt 寫法參考）。** GSAT 的 Writing Expression Upgrade（5–10 處 × 3–5 種改寫、7 種改寫類型、繁中翻譯、是否保留原意、是否延伸觀點）比 Co-Writer 細緻得多，必須自行設計 JSON Schema 與 Prompt。可以借用的只有「LLM 輸出 → 伺服器端 schema 驗證 → 拒絕不合規項目」的流程，以及 L2 Prompt 的「沒有值得寫的就回空陣列」原則（避免為了湊滿 10 處而硬改）。

### 2.6 AI Tutor / Partners

【已驗證】
- Partner 是「跑在同一個 chat loop 上的持久夥伴，有自己的 soul、library 與 memory」（`docs/pages/en/docs/channels/index.md` L8）。舊的 TutorBot 引擎已經併入這裡。
- IM 頻道：`deeptutor/partners/channels/` 有 dingtalk、discord、email、feishu、matrix、mattermost、msteams、qq、slack、telegram、wecom、weixin、whatsapp、zulip 等，**沒有 LINE**（grep `api.line.me|LINE Messaging|line-bot` 無結果）。
- 多使用者模式下，每個人和 Partner 的 relationship memory 是私有的（memory.md L42）。
- Partner 會**直接回覆**頻道訊息，文件沒有寫到「草稿 → 教師審核 → 再發送」的流程。**【已驗證：未見審核佇列】**

**判定：D 不適合 GSAT（現階段）。** 原因：沒有 LINE；自動直接回覆違反 GSAT「L3 家長訊息須由教師審核」的原則；Python 長駐程序無法部署在 Vercel。Partner 的「persona（soul）+ 私有 relationship memory」概念可以留作未來學生端 AI 助教的參考（C），但不在 M0 範圍。

### 2.7 Skills 與教育工作流

【已驗證】
- Skills 是 `SKILL.md` 劇本，遵循開放的 Agent Skills 規格（`docs/pages/en/docs/customize/skills.md` L6–30），frontmatter 只允許 `name, description, license, compatibility, allowed-tools, metadata`。
- 內建技能只有 `docx, pdf, pptx, xlsx, skill-creator`（`deeptutor/skills/builtin/`）。
- EduHub（`eduhub/skills/`）收錄大量社群技能（例如 `clawhub-lesson-plan-architect`、`clawhub-teacher-kit`、`clawhub-quiz-creator`）。匯入時要經過 security gate（skills.md「Import from EduHub」）。多使用者模式下，管理員安裝技能「Install ≠ assign」（multi-user.md）。

**判定：C 建議參考後自行實作。** GSAT 不需要 runtime 技能載入器（那是給通用 agent 用的）。但可以把「教師 AI 秘書」的每個例行任務（每日關注名單、週報草稿、LINE 草稿）寫成**版本化的 Prompt 模板加輸入輸出 schema**，概念上等同一個 skill，存在 repo（例如 `api/_lib/prompts/*.ts`）並帶 `prompt_version`。社群技能只能當靈感參考：**不要安裝、不要複製**，因為授權和品質都要逐一確認。

### 2.8 多使用者隔離與教師權限

【已驗證】（`docs/pages/en/docs/self-hosting/multi-user.md`）
- 開啟 auth 後，第一個註冊者成為 admin，之後只能由 admin 邀請建立帳號。每個使用者有自己的 `data/users/<uid>/` 目錄（聊天、記憶、筆記、知識庫）。
- 角色：Admin / Standard / Learner / Custom，並用 grant 白名單控制可用的模型、知識庫、技能和工具。
- **Guardian（監護人）**：`deeptutor/multi_user/guardians.py` L17–20 `GUARDIAN_PERMISSIONS = {"assign_materials", "manage_restrictions", "view_reports", "reset_credentials"}`；`guardian_reading.py` L1 `"""Read-only report projection for a learner already authorized by the caller."""`，報表會投影 `is_correct, hints_used, attempt_count…` 等欄位。
- **沒有「教師/班級」概念**：grep `teacher` 只出現在 persona 名稱（`services/persona/service.py`）。
- 隔離方式是**檔案目錄加 in-process `threading.Lock`**。文件警告 "first-user-becomes-admin promotion is protected by an in-process threading.Lock"（Important caveats）。

**判定：D 不適合直接採用／C 參考 Guardian 權限模型。** GSAT 已有 Supabase RLS，隔離強度比檔案目錄更高，也能跨 Serverless 實例。可以借用的是「Guardian 是明確的授權關係紀錄，帶細粒度權限，報表是**唯讀投影**而非原始資料」這個設計：GSAT 的家長報告應該讀「教師已核准的報告快照」，而不是直接以 RLS 開放學生原始資料。

### 2.9 SDK / API 整合

【已驗證】
- Python SDK `DeepTutorApp`（`docs/pages/en/docs/developers/guides/sdk.md`）是**在同一個 Python 程序內執行**，"It does not start the CLI, and it does not send the request over HTTP."
- HTTP API 使用 FastAPI，有 WebSocket turn protocol，並提供 `/openapi.json` 可產生 TS client（http-api.md「Generate a typed client」）。Memory 端點有 `/api/memory/doc/{layer}/{key}`、`/runs/*`、`/trace/{surface}`。
- 認證是 JWT cookie `dt_token`，與 Supabase Auth 無關。

**判定：D（現階段不建議透過 API 整合）。** 理論上可以把 DeepTutor 自架在一台 VM 上，再讓 GSAT 透過 HTTP 呼叫（B）。但這需要：(1) 額外的長駐主機成本與維運；(2) 把學生作文與身分同步到第二套使用者系統，造成**個資外流到第二個資料庫**；(3) 兩套權限模型（RLS vs grants）對齊；(4) 它的記憶 API 是「單一使用者看自己」的設計，不是「教師看全班」。相較之下，GSAT 只需要它約 5% 的概念，自己實作的成本更低。

### 2.10 DeepTutor 判定總表

| # | 功能 | 判定 | 一句話理由 |
| --- | --- | --- | --- |
| 1 | L1/L2/L3 記憶 | **C** | 規則（強制 refs、ref pool、禁用絕對詞）很好，儲存與執行環境不相容 |
| 2 | 更新／修正／追溯 | **C** | update/audit/dedup 加 undo 值得仿作，但要改成 Postgres revision 表 |
| 3 | 錯題庫／漏洞診斷 | **C** | 錯題歷史與錯誤分類可借；沒有獨立漏洞診斷模組 |
| 4 | Mastery Path | **C（高價值）** | independent/assistance/低證據上限/自我宣稱分開存，正好對應 Task D |
| 5 | AI 寫作與教材 | **D**（功能）/ C（流程） | Co-Writer 只有 rewrite/shorten/expand，不符學測寫作需求 |
| 6 | AI Tutor / Partners | **D** | 沒有 LINE、沒有審核流程、需長駐 Python |
| 7 | Skills | **C** | 以「版本化 Prompt + schema」取代 runtime skill 系統 |
| 8 | 多使用者／權限 | **D** / C（Guardian 模型） | RLS 更適合；Guardian 唯讀投影值得參考 |
| 9 | SDK / API | **D**（現階段） | 需另架主機、雙使用者系統、個資外流風險 |

**沒有任何項目判定為 A（直接重用）**：語言（Python vs TS）、儲存（檔案/SQLite vs Postgres RLS）和執行模型（長駐 vs Serverless）都不同。

---

## 3. DeepTutor 授權研究

| 項目 | 結果 | 證據 |
| --- | --- | --- |
| 主授權 | **Apache-2.0** | `LICENSE` 開頭 "Apache License Version 2.0, January 2004"；`pyproject.toml` `license = {text = "Apache-2.0"}` |
| NOTICE 檔 | **repo 根目錄沒有 `NOTICE` 檔**；有 `THIRD_PARTY_NOTICES.md`（列出 CSSwitch MIT、Hermes Agent、thinking-orbs 等三項「概念或程式改編」來源） | `ls` 結果 |
| 核心依賴（`pyproject.toml` dependencies） | PyYAML、jinja2、openai、tiktoken、httpx、pydantic、mcp、loguru… 大多為 MIT / BSD / Apache 類【依常識，未逐一查】；其中 **`pyte`（core.txt L21）為 LGPL-3.0**【PyPI classifier 已驗證】 |
| 選用模組依賴（已用 PyPI metadata 查證） | **`PyMuPDF`：AGPL-3.0 或 Artifex 商業授權（雙授權）**（`requirements/modules/parsing.txt` L3）；`pymupdf4llm`：PyPI 未標授權【未確認，一般認為跟隨 PyMuPDF 為 AGPL，屬推論】；`edge-tts`：LGPL-3.0-only AND MIT；`python-telegram-bot`：LGPL-3.0；`matrix-nio`：ISC；`manim`、`docling`、`pageindex`、`lightrag-hku`、`llama-index`、`faiss-cpu`：MIT；`reportlab`：BSD |
| 非商業條款 | 未發現 CC-BY-NC / BUSL / SSPL【grep 已驗證於 repo 文字檔；未審查 `web/` 的 npm 遞移依賴】 |
| EduHub 技能 | 每個技能有自己的 `LICENSE`／`eduhub.json.license`（例如 english-homework-grader 為 MIT-0），要逐一檢查 |

**對 GSAT 的意義**
- GSAT 只「參考設計概念、自行實作」，**不複製程式碼也不連結依賴**，因此不會觸發 Apache-2.0 的 NOTICE/修改聲明義務，也不會觸及 AGPL 的 copyleft。
- 若未來真的複製任何 DeepTutor 程式片段（不建議），必須保留 Apache-2.0 授權全文與版權聲明、標示修改，並遵守 THIRD_PARTY_NOTICES 所列來源的條款。
- **若未來以 B 方式自架 DeepTutor 並對外提供網路服務**，要注意 PyMuPDF 的 **AGPL-3.0 網路使用條款**：對外提供服務可能需要公開對應原始碼，或購買 Artifex 商業授權。只要不安裝 `parsing` 模組就能避開。

---

## 4. DeepSeek Harness（DSH）研究

### 4.1 它是什麼（與預期的差異）

【已驗證】DSH **不是**「教育用的多 Agent 編排框架」，而是 **DeepSeek 官方的通用 AI agent harness**（類似本機 coding agent / 桌面 AI 助理），目前處於 developer preview：

> "DeepSeek Harness (`dsh`) is an open-source agent harness developed by DeepSeek AI. It is built on an **everything-is-a-plugin** architecture and powered by Cordis"（`README.md` L5–7）
> "DeepSeek Harness is in _developer preview_ and iterating rapidly. **THERE WILL BE COMPATIBILITY-BREAKING CHANGES.**"（README「Developer preview」）
> "It has not undergone a security audit and must not be treated as secure or production-ready."（`SAFETY.md` L7）
> "The project can execute model-generated code and commands, load third-party plugins, and access the network, processes, credentials, and files"（`SAFETY.md`）

- 技術棧：**TypeScript / Node.js monorepo（pnpm）**，加上 Electron 桌面版、Web UI（`npx @deepseek-ai/dsh web`，預設 `127.0.0.1:3080`），以及 Python SDK（`python/sdk`，會啟動打包好的 `dsh` CLI 子程序）。
- 架構（`docs/architecture.md`）：Cordis plugin 樹，由 profile/bundle 組成。核心 package 有 `core/session`（append-only session log）、`core/agent-loop`、`core/tools`、`llm/llm`。Turn/step 事件都持久化在 session log。
- 和本題相關的 package（`packages/`）：
  - `schedule/`：Host 擁有的排程任務，支援 `after/at/every/daily/weekly/cron/rrule`（`docs/subsystems/schedule.md`）。**但** `packages/schedule/README.md` L12：「Due tasks arrive as ordinary follow-up messages in their target Session, not email, SMS, or push notifications.」
  - `subagent/`、`team/`：subagent 樹與共享任務板（`packages/team/README.md`）。
  - `skill/`：SKILL.md 技能目錄與 `skill` 載入工具。
  - `interaction/user-approval`：一次性人工核准。原文："Missing or failed answerers return `unavailable`, so the action fails closed, and an approval applies only to that request. Every request and outcome is recorded in the requesting session's audit log."（`packages/interaction/user-approval/README.md` L12）
  - `connector/`：feishu、dingtalk、wecom、notion、linear、tencent-docs、tencent-meeting；`vendor/im/` 有 lark、qq、telegram adapter。**沒有 LINE**（grep 無結果）。
  - `identity/`：每個 harness home 一個匿名 id。**沒有多租戶／使用者帳號／班級**的概念【已驗證：identity README 只有 anonymous id】。
- **隱私重點【已驗證】**：`docs/deepseek-llm-api-wire-extensions.md` L80、L200：`dsh_session_log` 擴充欄位**預設啟用**，在連到 `deepseek.com` 時，可能上傳 "the Session working directory, system-prompt snapshots, user and Assistant content, … tool arguments and results, compaction summaries, feedback"，需要在組態中明確設定 `enabled: false` 才會停用。若用 DSH 處理學生或家長資料，這是**重大個資風險**。

### 4.2 逐項評估

| 需求 | DSH 能否承擔 | 判定 | 理由 |
| --- | --- | --- | --- |
| 教師 AI 秘書 | 技術上可以讓教師在本機用 DSH Web UI 搭配自訂技能和 MCP 查詢資料，但這只是**個人工具**，不是 GSAT 網站內的功能 | **D**（嵌入 GSAT）/ C（概念） | 長駐 Node host、無多使用者、未經安全稽核、會執行模型產生的指令；無法部署在 Vercel |
| 定期學生學習分析 | `schedule` 可以定時觸發 session，但結果只會變成 session 裡的訊息 | **D** | GSAT 應該用 Vercel Cron（或 Supabase pg_cron）呼叫既有 worker，把結果寫進 Postgres |
| 定期家長報告 | 同上；沒有寄送管道、沒有審核佇列與報告快照 | **D** | 需要 RLS、教師審核和報告版本，DSH 都沒有 |
| 學生個人化通知 | 明確不支援 email/SMS/push，也沒有 LINE | **D** | — |
| 多 Agent / Skills 協作 | 有 subagent 樹、team 任務板、skill 目錄，設計很成熟 | **C** | 概念可借（父 agent 只收子 agent 的最終摘要與證據、技能按需載入），但 GSAT M0 用「單次結構化 LLM 呼叫 + queue」就夠了，引入多 Agent 會增加成本和不確定性 |
| LINE 訊息草稿與審核 | 沒有 LINE；`user-approval` 是「工具執行前一次性核准」，不是「訊息草稿佇列」 | **C**（審核語意） | 值得借用 **fail-closed** 和**每次核准只對單一請求有效、全程寫入稽核紀錄**的語意，自行實作成 `line_message_drafts` 表（`draft → approved → sent / rejected`） |

**沒有任何項目判定為 A 或 B。** DSH 沒有提供可供外部網站呼叫、具多租戶權限的託管 API。它的 SDK 是在本機啟動 `dsh` 程序（`docs/architecture.md`「Application launch」）。

### 4.3 DSH 授權

| 項目 | 結果 | 證據 |
| --- | --- | --- |
| 主授權 | **MIT** | `LICENSE`："MIT License Copyright (c) 2026 DeepSeek"；`python/sdk/pyproject.toml` L11 `license = "MIT"`；`packages/sdk/client/package.json` L30 |
| Vendored | Cordis、cosmokit、schemastery 等：MIT；IM 套件改寫自 satorijs/satori | `THIRD_PARTY_NOTICES.md` L12–20；`vendor/im/README.md` |
| 非寬鬆授權 | `eslint-plugin-sonarjs`（LGPL-3.0）、`lightningcss`（MPL-2.0）**只用於開發工具**；LibreOffice kit 為 **MPL-2.0**，要提供對應原始碼 | `THIRD_PARTY_NOTICES.md` L298、L332、「LibreOffice conversion kit」段 |
| 專有元件 | 選用的 `@anthropic-ai/claude-agent-sdk-*` 平台套件，授權標示為 "SEE LICENSE IN LICENSE.md"（非開源寬鬆授權） | `THIRD_PARTY_NOTICES.md` L218–233 |
| GPL/AGPL | 執行期直接依賴中未發現【已驗證於 notices 檔；遞移依賴未用 `pnpm licenses list` 實際跑】 | — |

GSAT 只參考概念，不受影響。

---

## 5. 給 GSAT M0 的具體建議

### 5.1 要借用的設計模式（全部用 TS + Zod + Supabase 自行實作）

1. **證據強制引用（DeepTutor L2）**：Writing Expression Upgrade 的每個 `target` 必須帶 `source_sentence_id` / `char_span`。伺服器端用 Zod 驗證 `original_text` 確實是作文原文的子字串，不符就丟掉並計數（仿 `validate_fact_refs` + `refs_dropped`）。這直接落實需求 #8「不擅自捏造原文沒有的事實」。
2. **允許空結果**：Prompt 寫明「若無足夠有教學價值的句子，回傳較少項目是正確答案」，避免為了湊滿 5–10 處而產生低品質改寫（仿 `update_l2.yaml`）。
3. **禁用絕對化評語（guards.py）**：給學生和家長的文字（週報、LINE 草稿）在伺服器端掃描「完全掌握、總是、從不、天才、很差」等詞，命中就退回重寫或標記給教師。
4. **證據分級的精熟狀態（Mastery Path）**：Expression Bank 的狀態轉移規則：
   - `APPLIED` 需要一次 `independent=true && assistance_used=false && result=correct` 的新作文使用；
   - `MASTERED` 需要 ≥2 篇不同作文的獨立正確使用（仿 `_CONFIDENCE_CAP`），且不能只靠字串比對，要由 LLM 判定語境正確，並保留 evidence；
   - 教師或學生手動標記另存為 `override`，不能冒充評量證據（仿 `LearnerMasteryOverride`）。
5. **AI 產出是「證據／建議」，不是交易**：`semantic_assessment.py` L1–4 "Provider output is evidence, never a transaction. The learning service checks … again before committing"。GSAT 的 AI 改寫寫入 `draft` 狀態，教師發布後才對學生可見，對應 Task C「確認後才發布」。
6. **Audit 與 revision**：教師編輯或刪除 AI 改寫時，要保留舊值、編輯者和原因（仿 audit 的 `reason` 與 run undo），用 Postgres revision 表取代 in-memory run。
7. **Fail-closed 審核（DSH user-approval）**：LINE 草稿沒有教師核准就**不可能**進入發送狀態。核准只對單一草稿的單一版本有效，草稿內容被修改後就要重新核准，每個狀態轉移都要寫入稽核紀錄。
8. **唯讀報表投影（DeepTutor Guardian）**：家長看到的是教師核准後的報告快照表，不直接用 RLS 開放學生原始作答。
9. **保留原始事件、可重算**：仿 practice scheduler，所有複習和使用事件都 append-only，日後更換 SRS 或精熟演算法時可以重算。

### 5.2 不採用的項目

- 不把 DeepTutor 或 DSH 加為依賴、子模組或自架服務（M0 階段）。
- 不使用 DeepTutor Partners 或 DSH 的 IM 頻道直接回覆學生或家長（兩者都沒有 LINE，也不符合「家長訊息須教師審核」原則）。
- 不安裝 EduHub、ClawHub 或 DSH plugin market 的第三方技能。
- 不採用多 Agent 編排做作文分析：M0 用單次 DeepSeek 結構化呼叫加既有 queue/worker 即可，成本可預測。

### 5.3 風險與不確定性

| 風險 | 說明 |
| --- | --- |
| 版本變動快 | DeepTutor 一週多次 release（v1.7.x），DSH 自稱會有破壞性變更。本研究只代表上述 commit 的狀態 |
| L1 命名不一致 | DeepTutor README 的「L1 traces」與文件的「L1 workspace mirror」不同。本文以程式碼為準，GSAT 文件應自訂清楚的定義，不要沿用模糊名稱 |
| L3 證據鏈粒度 | DeepTutor 自己承認 L3 只引用到 surface 層級。若 GSAT 要做「學生能力畫像」並給家長看，應要求 L3 也引用到具體 L2 fact id，不要照搬 |
| 個資 | DSH `dsh_session_log` 預設會把 session 內容上傳到 deepseek.com。**不可**用 DSH 處理學生或家長真實資料；若教師個人想試用，必須先在組態中停用 |
| AGPL | 若日後以 B 方式自架 DeepTutor 並對外服務，要排除 PyMuPDF（AGPL），或取得商業授權 |
| 未驗證部分 | 未執行任何專案；未跑 `pnpm licenses list`，也未逐一查 npm 遞移依賴授權；`pymupdf4llm` 授權在 PyPI 上未標示 |

### 5.4 需要擁有者決定的事項

1. 是否同意 M0 **只採概念、完全自行實作**（本文建議），而不是自架 DeepTutor 服務（B）。
2. 家長和學生訊息的審核等級（L1/L2/L3）是否同意採用 fail-closed 預設：所有家長訊息一律要教師核准。
3. `MASTERED` 的判定門檻（建議 ≥2 篇不同作文的獨立正確使用）是否符合教學判斷。
