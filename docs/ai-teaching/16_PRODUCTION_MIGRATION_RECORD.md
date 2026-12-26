# 16 正式資料庫 Writing Coach Migration 執行紀錄

- 專案：Supabase `ytzspnjmkvrkbztnaomm`（正式，PG 17.6，ap-southeast-1，ACTIVE_HEALTHY）
- 依據：擁有者 2026-12-26 的有條件批准（備份確認、保留政策、合併 main、10 項前置條件、執行順序）
- 執行方式：Supabase MCP `execute_sql`，內容為 main（dfb273f）上的原檔全文，各檔自帶 `BEGIN … COMMIT`、`lock_timeout 5s`、`statement_timeout 60s`
- 結果：**兩份都成功，驗證全部符合預期**。功能開關仍為 OFF，未授權任何學生，新表 0 筆資料。

## 一、SQL 版本

| 檔案 | SHA-256 | 狀態 |
|---|---|---|
| create_writing_expression_1_tables.sql | `9f1c345caa250e8279606d0bc0a8e399bddd8de9f72642b0ef56257dce2c725c` | 已執行 |
| create_writing_expression_2_rpcs.sql | `1660b53258ccf667ea85699298e7f767126d7dbf19f02aac39aa7c28eb1702a0` | 已執行 |
| create_writing_expression_1_tables.rollback.sql | `23cb6784972f3413a28d3eb9cc56b71b68a92049095bb23bf47758c91622b39e` | 未執行（備用） |
| create_writing_expression_2_rpcs.rollback.sql | `88840362883c8e8b0f08ff5a11d51587bea9b1f1fe0a30e8767962a0ac738409` | 未執行（備用） |

已作廢的舊版 1 號（`f5272a68…`）**沒有執行**。

## 二、時間（UTC；台灣時間 +8）

| 事件 | 時間 |
|---|---|
| 擁有者確認的最近實體備份 | 2026-12-25 19:46:30 |
| 24 小時期限 | 2026-12-26 19:46:30 |
| 執行前唯讀檢查 | 2026-12-26 17:37:37（距備份 21:51:07） |
| 既有物件基準指紋 | 約 17:38 |
| 1 號 Migration 執行（成功） | 17:38–17:41 之間 |
| 第一階段結構驗證 | 17:41:59 |
| 2 號 Migration 執行（成功） | 17:42–17:52 之間 |
| 最終驗證 | 17:52:48（台灣 01:52，低使用量時段；當時只有 1 個執行中的用戶端連線，就是這次檢查） |

MCP 不會回傳每份 SQL 的精確完成時間，所以上表寫的是前後兩次查詢的時間區間。

## 三、10 項前置條件

| # | 條件 | 結果 |
|---|---|---|
| 1 | 24 小時內有可用備份 | ✅ 擁有者已確認 19:46:30 的備份，執行時距離不到 22 小時 |
| 2 | 專案身分 | ✅ get_project：ytzspnjmkvrkbztnaomm，ACTIVE_HEALTHY |
| 3 | 執行前唯讀檢查 | ✅ 依賴物件都在；沒有長交易；外鍵目標表沒有寫入鎖 |
| 4 | SHA-256 | ✅ main 上與送出的檔案都是上表的版本 |
| 5 | 正式站開關 OFF | ✅ 3 個站的 bundle 都是 `writing_coach:{status:"hidden"` |
| 6 | 授權數為 0 | ✅ |
| 7 | 新物件不存在 | ✅ 關聯 0、函式 0、權限 0、備份 schema 0 |
| 8 | 回滾及資料保全 | ✅ 回滾檔、preserve/restore、emergency_off/on 都在 main |
| 9 | 測試 | ✅ 生命週期 65/65、本機驗收 201/201、SQL 87、verify 全過 |
| 10 | 低使用量時段 | ✅ 台灣 01:37–01:52 |

## 四、驗證結果

### 第一階段（1 號之後、2 號之前）
8 張表、8 張啟用 RLS、0 政策、0 表權限、3 個觸發器、23 個索引、2 支觸發器函式、新表 0 筆資料、作文 160／作文內容 156（未變）、既有物件指紋未變。

### 最終

| 項目 | 預期 | 實際 |
|---|---|---|
| 新資料表 | 8 | 8 |
| 開啟 RLS | 8 | 8 |
| RLS 政策 | 0 | 0 |
| anon/authenticated/service_role/PUBLIC 的表授權 | 0 | 0 |
| 有效的表權限（has_table_privilege，5 種 × 3 角色 × 8 表） | 0 | 0 |
| 函式 | 25 | 25 |
| anon 可執行 | 0 | 0 |
| authenticated 可執行 | 18 | 18 |
| service_role 可執行 | 20 | 20 |
| SECURITY DEFINER 卻沒固定 search_path 的函式 | 0 | 0 |
| 觸發器 | 3 | 3 |
| 索引 | 23 | 23 |
| 外鍵 | 24 | 24 |
| Writing Coach 授權 | 0 | 0 |
| 新表資料筆數 | 0 | 0 |
| writing_submissions／writing_texts | 160／156 | 160／156 |
| 既有物件指紋（public + auth，排除新物件） | `edaf67a071e09a92cbcef32f09d2952b` n=2888 | 相同 |

### 與本機的結構比對（防止轉貼錯誤）
本機 PostgreSQL 用同一份檔案（從 origin/main 取出，雜湊一致）建出同樣的物件，再對兩邊跑同一個指紋查詢。查詢涵蓋：欄位、RLS、約束、索引定義、觸發器定義、每支函式定義的 md5、三種角色的表權限與函式權限、政策。

| 階段 | 本機 | 正式 |
|---|---|---|
| 1 號之後 | `8ffcfa6fd87b0ec7cf4e16dc6388cfb5`（404 項） | 相同 |
| 2 號之後 | `d65b530e3640586e56b7ae15cef83018`（496 項：欄位 109、約束 85、索引 23、觸發器 3、函式 25、表權限 168、函式權限 75） | 相同 |

### 正式 API 實測（anon 金鑰，也就是網站上公開的那把）
- `rpc/writing_expression_student_list`、`rpc/writing_expression_admin_list` → 401，42501 permission denied
- `rpc/writing_expression_record_generation`、`rpc/writing_expression_set_json` → PGRST202，anon 根本看不到這兩支
- `writing_expression_sets` 直接讀表 → 42501 permission denied

### 網站
gsat／toeic／kids.ilearn.blog 都回 200。bundle 沒有變（index-5o_TPk6N.js、index-DrpAjYHg.js、index-CS6aAq4m.js），旗標是 `hidden`，lab 字串 0 個。

## 五、沒有做的事（未獲批准）
啟用 Vercel 功能開關、開放學生或授權、匯入測試教材、呼叫 DeepSeek、傳送 LINE、修改 StoryIsland、修技術債。

## 六、已知技術債（記錄，不修）
`learn_feature_access.granted_by` 是 NOT NULL，而且沒有 ON DELETE 規則：曾經授權過功能的管理員帳號無法刪除。這是既有問題，與本次 Migration 無關。

## 七、如需回滾
依照 `M1_PRODUCTION_CANARY_RUNBOOK.md`：先 emergency_off，有資料時先 preserve，再依序執行 2 號回滾、1 號回滾。目前新表沒有資料，回滾不會遺失學生內容。
