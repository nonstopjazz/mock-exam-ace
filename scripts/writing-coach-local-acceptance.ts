/**
 * 寫作教練 —— 本機驗收（Local Acceptance）
 *
 *   npx tsx scripts/writing-coach-local-acceptance.ts
 *
 * 在本機臨時 PostgreSQL 建一個新資料庫，套用【真正的】migration（含正式版的
 * learn_feature_access／learn_feature_enabled 與班級），匯入保留組 15 篇虛構作文的已保存生成結果，
 * 然後以不同身分呼叫真正的 RPC，跑完：
 *   老師審核 → 推薦 → 發布 → LINE 草稿（只產生文字）→ 學生收藏 → 寫作筆記
 *   權限隔離（已授權／未授權／班級授權後退班／未登入／直接查表）
 *   立即關閉（撤銷授權）、取消發布、既有物件不受影響、回滾前保全與放回
 *
 * 輸出：
 *   docs/ai-teaching/acceptance/local-acceptance-report.json   每一項檢查的結果
 *   tests/ai-teaching/acceptance/data/*.json                    給本機預覽用的真實 RPC 輸出（草稿狀態）
 *
 * 🛑 只連本機 PostgreSQL（PGHOST 預設 /tmp、PGPORT 預設 55432），不連任何 Supabase 專案。
 * 🛑 不呼叫 AI（只用 eval 資料夾裡已保存的輸出）、不傳送 LINE、不需要任何金鑰。
 * 🛑 全部是虛構作文與虛構帳號。
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { HOLDOUT_ESSAYS } from "./eval/expression-essays-holdout";
import { savedPayloads } from "./lib/savedExpressionPayload";
import { labStateFromSetJson, type BankJsonItem, type SetJson } from "../src/lib/ai-teaching/writingCoachMapping";
import { isTeacherEdited, learningList, studentView } from "../src/lib/ai-teaching/expressionLabStore";
import { buildLearningListLineDraft, LINE_MESSAGE_LIMIT } from "../src/lib/ai-teaching/expressionRecommendations";

const ROOT = process.cwd();
const PGHOST = process.env.PGHOST ?? "/tmp";
const PGPORT = process.env.PGPORT ?? "55432";
const DB = process.env.DB ?? `wc_accept_${process.pid}`;
const KEEP = process.env.KEEP_DB === "1";
const REPORT_DIR = "docs/ai-teaching/acceptance";
const DATA_DIR = "tests/ai-teaching/acceptance/data";
const asRoot = process.getuid?.() === 0;

// ─────────────────────────────────────────────────────────────
// psql
// ─────────────────────────────────────────────────────────────
function psql(sql: string, db = DB): { ok: boolean; out: string; err: string } {
  const cmd = `psql -X -tAq -v ON_ERROR_STOP=1 -h ${PGHOST} -p ${PGPORT} -d ${db}`;
  const r = asRoot
    ? spawnSync("su", ["postgres", "-c", cmd], { input: sql, encoding: "utf8", maxBuffer: 64 << 20 })
    : spawnSync("sh", ["-c", cmd], { input: sql, encoding: "utf8", maxBuffer: 64 << 20 });
  return { ok: r.status === 0, out: (r.stdout ?? "").trim(), err: (r.stderr ?? "").replace(/^.*ERROR:\s*/s, "").split("\n")[0].trim() };
}
function admin(cmd: string) {
  const full = `${cmd} -h ${PGHOST} -p ${PGPORT}`;
  const r = asRoot ? spawnSync("su", ["postgres", "-c", full], { encoding: "utf8" }) : spawnSync("sh", ["-c", full], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`${cmd} 失敗：${r.stderr}`);
}
function applyFile(path: string) {
  const r = psql(readFileSync(path, "utf8"));
  if (!r.ok) throw new Error(`套用失敗 ${path}：${r.err}`);
}
const lit = (s: string | null) => (s === null ? "NULL" : `'${s.replace(/'/g, "''")}'`);
const jlit = (o: unknown) => `${lit(JSON.stringify(o))}::jsonb`;

type Who = { name: string; role: "anon" | "authenticated" | "service_role"; uid?: string; admin?: boolean };
/** 以某個身分執行一段 SQL（SET LOCAL ROLE，權限與正式環境一樣由 grant／RLS 決定） */
function as(who: Who, expr: string): { ok: boolean; value: unknown; err: string } {
  const sql = `BEGIN;
SET LOCAL ROLE ${who.role};
SELECT set_config('request.jwt.claim.sub', ${lit(who.uid ?? "")}, true), set_config('test.is_admin', ${lit(who.admin ? "true" : "")}, true) \\g /dev/null
SELECT (${expr})::text;
COMMIT;`;
  const r = psql(sql);
  if (!r.ok) return { ok: false, value: null, err: r.err };
  const line = r.out.split("\n").pop() ?? "";
  let value: unknown = line;
  try { value = line === "" ? null : JSON.parse(line); } catch { /* 純文字 */ }
  return { ok: true, value, err: "" };
}

/** 以某個身分執行一個不回傳值的陳述（INSERT／DELETE 等） */
function asStmt(who: Who, stmt: string): { ok: boolean; err: string } {
  const r = psql(`BEGIN;
SET LOCAL ROLE ${who.role};
SELECT set_config('request.jwt.claim.sub', ${lit(who.uid ?? "")}, true), set_config('test.is_admin', ${lit(who.admin ? "true" : "")}, true) \\g /dev/null
${stmt};
ROLLBACK;`);
  return { ok: r.ok, err: r.err };
}

// ─────────────────────────────────────────────────────────────
// 檢查紀錄
// ─────────────────────────────────────────────────────────────
interface Check { section: string; name: string; pass: boolean; detail?: string }
const checks: Check[] = [];
let section = "";
function check(name: string, pass: boolean, detail?: string) {
  checks.push({ section, name, pass, detail });
  console.log(`  ${pass ? "✓" : "✗"} ${name}${detail && !pass ? `：${detail}` : ""}`);
}
function sectionStart(s: string) { section = s; console.log(`\n■ ${s}`); }
/** 預期被拒絕；回傳錯誤訊息 */
function expectDenied(name: string, r: { ok: boolean; err: string }, pattern?: RegExp) {
  check(name, !r.ok && (!pattern || pattern.test(r.err)), r.ok ? "竟然成功了" : r.err);
  return r.err;
}
function expectOk<T = unknown>(name: string, r: { ok: boolean; value: unknown; err: string }): T {
  check(name, r.ok, r.err);
  return r.value as T;
}

/** 既有物件的目錄快照：不含 writing_expression_*。用來證明 migration／回滾不動既有東西 */
const CATALOG_SNAPSHOT = `SELECT md5(string_agg(x, E'\\n' ORDER BY x)) FROM (
  SELECT 'fn ' || p.oid::regprocedure::text || ' ' || md5(pg_get_functiondef(p.oid)) || ' ' || coalesce(p.proacl::text, '') AS x
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname IN ('public', 'auth') AND p.proname NOT LIKE 'writing_expression%' AND p.prokind = 'f'
  UNION ALL
  SELECT 'rel ' || c.relname || ' ' || c.relkind::text || ' ' || c.relrowsecurity::text || ' ' || coalesce(c.relacl::text, '')
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname IN ('public', 'auth') AND c.relname NOT LIKE 'writing_expression%'
  UNION ALL
  SELECT 'col ' || table_name || '.' || column_name || ' ' || data_type || ' ' || coalesce(column_default, '')
    FROM information_schema.columns WHERE table_schema IN ('public', 'auth') AND table_name NOT LIKE 'writing_expression%'
  UNION ALL
  SELECT 'pol ' || tablename || ' ' || policyname || ' ' || cmd || ' ' || coalesce(qual, '') || ' ' || coalesce(with_check, '')
    FROM pg_policies WHERE schemaname = 'public' AND tablename NOT LIKE 'writing_expression%'
  UNION ALL
  SELECT 'trg ' || tgrelid::regclass::text || ' ' || tgname || ' ' || tgenabled::text
    FROM pg_trigger WHERE NOT tgisinternal AND tgrelid::regclass::text NOT LIKE '%writing_expression%'
  UNION ALL
  SELECT 'con ' || conrelid::regclass::text || ' ' || conname || ' ' || pg_get_constraintdef(oid)
    FROM pg_constraint WHERE conrelid <> 0 AND conrelid::regclass::text NOT LIKE '%writing_expression%'
    AND connamespace IN (SELECT oid FROM pg_namespace WHERE nspname IN ('public', 'auth'))
) s`;
const snapshot = () => psql(CATALOG_SNAPSHOT).out;
const EXISTING_DATA = `SELECT md5(coalesce((SELECT string_agg(row_to_json(s)::text, '' ORDER BY s.id) FROM public.writing_submissions s), '') ||
  coalesce((SELECT string_agg(row_to_json(t)::text, '' ORDER BY t.id) FROM public.writing_texts t), ''))`;

// ─────────────────────────────────────────────────────────────
// 主流程
// ─────────────────────────────────────────────────────────────
const USERS = {
  teacher: "00000000-0000-4000-8000-0000000000a1",
  studentA: "00000000-0000-4000-8000-0000000000b1", // 個別授權
  studentB: "00000000-0000-4000-8000-0000000000b2", // 未授權（自己也有作文）
  studentC: "00000000-0000-4000-8000-0000000000b3", // 透過班級授權，之後退班
};
const T: Who = { name: "老師（管理員）", role: "authenticated", uid: USERS.teacher, admin: true };
const A: Who = { name: "學生 A（已授權）", role: "authenticated", uid: USERS.studentA };
const B: Who = { name: "學生 B（未授權）", role: "authenticated", uid: USERS.studentB };
const C: Who = { name: "學生 C（班級授權）", role: "authenticated", uid: USERS.studentC };
const ANON: Who = { name: "未登入", role: "anon" };
const SERVICE: Who = { name: "service_role", role: "service_role" };
/** 作文分配：A 12 篇、B 2 篇、C 1 篇 */
const OWNER: Record<string, string> = Object.fromEntries(HOLDOUT_ESSAYS.map((e) => [e.id,
  ["hs03", "he02"].includes(e.id) ? USERS.studentB : e.id === "he03" ? USERS.studentC : USERS.studentA]));

function main() {
  console.log(`本機驗收資料庫：${DB}（${PGHOST}:${PGPORT}）`);
  admin(`dropdb --if-exists ${DB}`);
  admin(`createdb ${DB}`);
  try { run(); } finally { if (!KEEP) admin(`dropdb --if-exists ${DB}`); }
}

function run() {
  // ── 1. 結構 ───────────────────────────────────────────────
  sectionStart("1. 套用 migration（本機臨時資料庫）");
  applyFile("tests/sql/_writing_local_harness.sql");
  psql(`CREATE TABLE IF NOT EXISTS public.user_profiles (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE, display_name text, product text NOT NULL DEFAULT 'gsat');`);
  for (const f of ["create_learn_classes_tasks.sql", "create_learn_feature_access.sql", "fix_class_membership_left_at.sql", "create_writing_submissions.sql", "create_writing_texts.sql"]) {
    applyFile(`supabase/migrations/${f}`);
  }
  check("既有功能的 migration（班級、功能開放、作文提交、作文內容）套用成功", true);
  const base = snapshot();
  applyFile("supabase/migrations/create_writing_expression_1_tables.sql");
  applyFile("supabase/migrations/create_writing_expression_2_rpcs.sql");
  check("寫作教練兩份 migration 套用成功", true);
  check("套用後，既有物件（函式、表、欄位、政策、觸發器、限制、權限）完全沒變", snapshot() === base);
  const objs = psql(`SELECT json_build_object(
      'tables', (SELECT count(*) FROM pg_class WHERE relkind='r' AND relname LIKE 'writing_expression%'),
      'rls_on', (SELECT count(*) FROM pg_class WHERE relkind='r' AND relname LIKE 'writing_expression%' AND relrowsecurity),
      'policies', (SELECT count(*) FROM pg_policies WHERE tablename LIKE 'writing_expression%'),
      'table_grants', (SELECT count(*) FROM information_schema.role_table_grants WHERE table_name LIKE 'writing_expression%' AND grantee IN ('anon','authenticated','service_role','PUBLIC')),
      'functions', (SELECT count(*) FROM pg_proc WHERE proname LIKE 'writing_expression%'),
      'anon_exec', (SELECT count(*) FROM pg_proc WHERE proname LIKE 'writing_expression%' AND has_function_privilege('anon', oid, 'EXECUTE')),
      'auth_exec', (SELECT json_agg(proname ORDER BY proname) FROM pg_proc WHERE proname LIKE 'writing_expression%' AND has_function_privilege('authenticated', oid, 'EXECUTE')),
      'service_exec', (SELECT json_agg(proname ORDER BY proname) FROM pg_proc WHERE proname LIKE 'writing_expression%' AND has_function_privilege('service_role', oid, 'EXECUTE')))`).out;
  const o = JSON.parse(objs);
  check("新增 8 張表，全部啟用 RLS、沒有任何政策", o.tables === 8 && o.rls_on === 8 && o.policies === 0, objs);
  check("8 張表對 anon／authenticated／service_role 都沒有任何權限", o.table_grants === 0, objs);
  check("anon 不能執行任何寫作教練函式", o.anon_exec === 0, objs);
  check("authenticated 只能執行 13 支老師端與 5 支學生端 RPC", (o.auth_exec ?? []).length === 18 && !(o.auth_exec as string[]).some((f) => /record_|set_json|require_feature|assert_draft|_guard|append_only/.test(f)), JSON.stringify(o.auth_exec));
  const svc = (o.service_exec ?? []) as string[];
  check("service_role 可以執行落地生成與 AI Reviewer；內部輔助函式（set_json、assert_draft、require_feature、觸發器）任何角色都不能直接執行",
    svc.includes("writing_expression_record_generation") && svc.includes("writing_expression_record_review")
    && !svc.some((f) => /set_json|assert_draft|require_feature|_guard|append_only/.test(f)), JSON.stringify(svc));

  // ── 2. 帳號與授權 ──────────────────────────────────────────
  sectionStart("2. 虛構帳號與功能授權（真正的 learn_feature_access）");
  psql(`INSERT INTO auth.users (id, email) VALUES
    ('${USERS.teacher}', 'teacher@acceptance.test'), ('${USERS.studentA}', 'student-a@acceptance.test'),
    ('${USERS.studentB}', 'student-b@acceptance.test'), ('${USERS.studentC}', 'student-c@acceptance.test');
    INSERT INTO public.user_profiles (user_id, display_name) VALUES
    ('${USERS.studentA}', '測試學生A'), ('${USERS.studentB}', '測試學生B'), ('${USERS.studentC}', '測試學生C');`);
  expectDenied("學生不能替自己開放功能", as(A, `learn_admin_set_feature_access('writing_coach', NULL, '${USERS.studentA}', true, NULL)`));
  expectOk("老師用「功能開放」後台的同一支 RPC 授權學生 A", as(T, `learn_admin_set_feature_access('writing_coach', NULL, '${USERS.studentA}', true, '本機驗收')`));
  const cls = expectOk<{ id: string }>("老師建立測試班級", as(T, `learn_admin_upsert_class(NULL, '寫作教練測試班')`));
  expectOk("學生 C 加入班級", as(T, `learn_admin_add_class_members('${cls.id}', ARRAY['${USERS.studentC}']::uuid[])`));
  expectOk("老師授權整個班級", as(T, `learn_admin_set_feature_access('writing_coach', '${cls.id}', NULL, true, '本機驗收')`));
  check("learn_feature_enabled：A 有、B 沒有、C 有（班級）、老師有、未登入沒有",
    as(A, `learn_feature_enabled('writing_coach')`).value === true && as(B, `learn_feature_enabled('writing_coach')`).value === false
    && as(C, `learn_feature_enabled('writing_coach')`).value === true && as(T, `learn_feature_enabled('writing_coach')`).value === true
    && !as(ANON, `learn_feature_enabled('writing_coach')`).ok);

  // ── 3. 匯入 15 篇已保存的生成結果 ─────────────────────────
  sectionStart("3. 匯入保留組 15 篇虛構作文的已保存生成結果（不呼叫 AI）");
  const essays = new Map<string, { essayId: string; setId: string | null; owner: string; title: string }>();
  const importNotes: string[] = [];
  for (const { id, essay: e, body } of savedPayloads()) {
    const sub = psql(`INSERT INTO public.writing_submissions (student_id, title, essay_topic, status, submitted_at)
      VALUES ('${OWNER[id]}', ${lit(e.title)}, ${lit(e.topic)}, 'SUBMITTED', now()) RETURNING id;`).out.split("\n")[0];
    const text = psql(`INSERT INTO public.writing_texts (essay_id, content, provenance) VALUES ('${sub}', ${lit(e.content)}, 'TYPED') RETURNING id;`).out.split("\n")[0];
    if (!body) { importNotes.push(`${id}：沒有通過驗證的輸出`); essays.set(id, { essayId: sub, setId: null, owner: OWNER[id], title: e.title }); continue; }
    const payload = { essay_id: sub, text_id: text, created_by: null, ...body };
    // 這批輸出沒有「擋發布」的旗標；為了測事實確認流程，替 hw02 的第一則改寫加一個（測試注入，不是模型輸出）
    if (id === "hw02") {
      payload.flags = [...payload.flags, { path: "items[0].variants[0].rewrite_en", kind: "POSSIBLE_NEW_PROPER_NOUN", detail: "本機驗收測試注入：原文沒有的專有名詞", blocks_publish: true }];
    }
    const g = as(SERVICE, `writing_expression_record_generation(${jlit(payload)})`);
    if (!g.ok) importNotes.push(`${id}（${(body.output as { items: unknown[] }).items.length} 處）：${g.err}`);
    essays.set(id, { essayId: sub, setId: g.ok ? (g.value as { set_id: string }).set_id : null, owner: OWNER[id], title: e.title });
  }
  const imported = [...essays.values()].filter((x) => x.setId).length;
  check(`15 篇中 ${imported} 篇成功落地成教材草稿`, imported >= 14, importNotes.join("；"));
  if (importNotes.length) check(`未落地：${importNotes.join("；")}`, importNotes.every((n) => n.startsWith("he01")), "只預期 he01（極短作文）");
  expectDenied("service_role（伺服器金鑰）呼叫老師端 RPC 也會被函式內的管理員檢查擋下", as(SERVICE, `writing_expression_admin_list(100)`), /僅限管理員/);
  expectDenied("service_role 呼叫學生端 RPC 也會被擋下（沒有登入身分）", as(SERVICE, `writing_expression_student_list()`), /登入/);
  expectDenied("一般登入者不能呼叫落地生成（只有 service_role）", as(A, `writing_expression_record_generation('{}'::jsonb)`), /permission denied/);
  const dedupe = (() => {
    const first = [...essays.entries()].find(([, x]) => x.setId)!;
    return psql(`SELECT count(*) FROM writing_expression_sets WHERE essay_id='${first[1].essayId}'`).out;
  })();
  check("同一篇作文只有一份草稿", dedupe === "1");
  const existingBefore = psql(EXISTING_DATA).out;

  // 給本機預覽的草稿資料（老師還沒動過）
  mkdirSync(DATA_DIR, { recursive: true });
  const draftSets: SetJson[] = [];
  for (const [id, x] of essays) {
    if (!x.setId) continue;
    const j = as(T, `writing_expression_admin_get('${x.essayId}')`).value as SetJson;
    draftSets.push(j);
    void id;
  }
  const adminList = as(T, `writing_expression_admin_list(100)`).value as unknown[];
  check("老師清單列出全部草稿", adminList.length === imported, `${adminList.length}`);

  // ── 4. 老師流程 ───────────────────────────────────────────
  sectionStart("4. 老師：審核 → 編輯 → 推薦 → 發布");
  expectDenied("學生不能讀老師清單", as(A, `writing_expression_admin_list(100)`), /僅限管理員/);
  expectDenied("學生不能讀老師審核頁", as(A, `writing_expression_admin_get('${essays.get("hw01")!.essayId}')`), /僅限管理員/);
  const keepDraft = "hm05";
  let factChecked = false, edited = false, added = false, negativeDone = false;
  const lineDrafts: { essay: string; length: number; text: string }[] = [];
  for (const [id, x] of essays) {
    if (!x.setId) continue;
    let j = as(T, `writing_expression_admin_get('${x.essayId}')`).value as SetJson;
    const st = labStateFromSetJson(j);
    check(`${id}：老師頁資料可以轉成畫面狀態（${st.set.items.length} 處、${st.set.items.reduce((n, it) => n + it.variants.length, 0)} 則改寫、${st.set.learnables.length} 個學習單位）`, st.set.items.length >= 3);
    if (!negativeDone) {
      expectDenied(`${id}：還沒推薦就發布 → 擋下`, as(T, `writing_expression_admin_publish('${x.setId}', NULL)`), /至少要挑選|推薦 3–10/);
      negativeDone = true;
    }
    if (!edited) {
      const v0 = st.set.items[0].variants[0];
      expectOk(`${id}：老師修改一則改寫的中文翻譯`, as(T, `writing_expression_admin_update_variant('${v0.id}', ${jlit({ translation_zh: `${v0.translation_zh}（老師修訂）` })})`));
      const after = (as(T, `writing_expression_admin_get('${x.essayId}')`).value as SetJson).items[0].variants[0];
      check(`${id}：修改後 AI 原始版本仍保留（ai_snapshot 沒變）`, JSON.stringify(after.ai_snapshot) === JSON.stringify(v0.ai_snapshot) && after.translation_zh.endsWith("（老師修訂）"));
      check(`${id}：畫面會標示「老師修改過」`, isTeacherEdited(labStateFromSetJson(as(T, `writing_expression_admin_get('${x.essayId}')`).value as SetJson).set.items[0].variants[0]));
      edited = true;
    }
    if (!added) {
      const it = st.set.items[1];
      expectOk(`${id}：老師自己新增一則改寫`, as(T, `writing_expression_admin_add_variant('${it.id}', ${jlit({ rewrite_en: "Teacher's own rewrite for testing.", translation_zh: "老師自己寫的改寫（測試）", teaching_point_zh: "老師補充", upgrade_type: "LEXICAL", level: "B1", usage_context_zh: "測試", preserves_meaning: true, extends_idea: false, meaning_change_note_zh: null })})`));
      added = true;
    }
    // 事實確認：有擋發布的改寫時，先證明推薦會被擋，再寫理由確認
    const pending = st.set.items.flatMap((it) => it.variants).find((v) => v.fact_check_required && !v.fact_check_cleared_note && !v.is_deleted);
    if (pending && !factChecked) {
      expectDenied(`${id}：需要確認事實的改寫不能直接推薦`, as(T, `writing_expression_admin_recommend('VARIANT', '${pending.id}', 'RECOMMENDED')`));
      expectOk(`${id}：老師寫理由確認事實`, as(T, `writing_expression_admin_clear_fact_check('${pending.id}', '本機驗收：已核對原文')`));
      factChecked = true;
    }
    // 推薦：不同原句各挑一則沒有旗標的改寫（最多 4 則）＋ 2 個學習單位
    const picks: { type: "VARIANT" | "LEARNABLE"; id: string }[] = [];
    for (const it of st.set.items) {
      if (picks.length >= 4) break;
      const v = it.variants.find((vv) => !vv.is_deleted && !vv.fact_check_required && vv.flags.length === 0)
        ?? it.variants.find((vv) => !vv.is_deleted && !vv.fact_check_required);
      if (v) picks.push({ type: "VARIANT", id: v.id });
    }
    for (const l of st.set.learnables.filter((ll) => !ll.is_deleted).slice(0, 2)) picks.push({ type: "LEARNABLE", id: l.id });
    let recOk = 0;
    picks.forEach((p, i) => { if (as(T, `writing_expression_admin_recommend('${p.type}', '${p.id}', '${i === 0 ? "MUST_LEARN" : "RECOMMENDED"}')`).ok) recOk += 1; });
    check(`${id}：推薦 ${recOk} 項（第一項設為必學）`, recOk >= 3 && recOk <= 10, `${recOk}/${picks.length}`);
    j = as(T, `writing_expression_admin_get('${x.essayId}')`).value as SetJson;
    const recVariant = labStateFromSetJson(j).set.items.flatMap((it) => it.variants).find((v) => v.is_selected && v.id !== st.set.items[0].variants[0].id);
    if (recVariant) check(`${id}：只推薦、沒改內容的改寫不會被標成「老師修改過」`, !isTeacherEdited(recVariant));
    const rec = j.recommendations[0];
    expectOk(`${id}：修改推薦說明`, as(T, `writing_expression_admin_update_recommendation('${rec.id}', ${jlit({ explanation_zh: "老師補充：這個用法很適合你的程度。" })})`));
    if (j.recommendations.length > 1) expectOk(`${id}：調整推薦順序`, as(T, `writing_expression_admin_move_recommendation('${j.recommendations[1].id}', -1)`));
    // LINE 草稿（只產生文字）
    j = as(T, `writing_expression_admin_get('${x.essayId}')`).value as SetJson;
    const entries = learningList(labStateFromSetJson(j));
    const line = buildLearningListLineDraft({ studentName: null, essayTitle: x.title, teacherNote: "這次的作文進步很多！", entries });
    lineDrafts.push({ essay: id, length: line.length, text: line });
    check(`${id}：LINE 草稿 ${line.length} 字、不含 email／帳號 ID`, line.length <= LINE_MESSAGE_LIMIT && !/@|[0-9a-f]{8}-[0-9a-f]{4}-/.test(line) && entries.length === j.recommendations.length);
    if (id === keepDraft) continue; // 留一篇草稿，測試學生看不到
    expectOk(`${id}：發布`, as(T, `writing_expression_admin_publish('${x.setId}', '這次的作文進步很多！')`));
  }
  check("事實確認流程有被測到（至少一篇有擋發布的旗標）", factChecked, "這批資料沒有需要確認事實的改寫");
  const published = Number(psql(`SELECT count(*) FROM writing_expression_sets WHERE status='PUBLISHED'`).out);
  check(`已發布 ${published} 篇、保留 1 篇草稿（${keepDraft}）`, published === imported - 1);
  const anyPublished = [...essays.values()].find((x) => x.setId && x.owner === USERS.studentA)!;
  expectDenied("已發布的教材不能再修改（要先取消發布）", as(T, `writing_expression_admin_update_variant('${(as(T, `writing_expression_admin_get('${anyPublished.essayId}')`).value as SetJson).items[0].variants[0].id}', ${jlit({ translation_zh: "x" })})`));

  // ── 5. 學生 A（已授權） ───────────────────────────────────
  sectionStart("5. 學生 A（已授權）：教材 → 收藏 → 寫作筆記");
  const listA = expectOk<{ essay_id: string }[]>("讀取自己的教材清單", as(A, `writing_expression_student_list()`)) ?? [];
  const aPublished = [...essays.entries()].filter(([id, x]) => x.owner === USERS.studentA && x.setId && id !== keepDraft);
  check(`清單只有自己已發布的 ${aPublished.length} 篇（不含草稿、不含別人的）`, listA.length === aPublished.length
    && listA.every((s) => aPublished.some(([, x]) => x.essayId === s.essay_id)), `${listA.length}`);
  const draftA = essays.get(keepDraft)!;
  const gd = as(A, `writing_expression_student_get('${draftA.essayId}')`);
  check("讀不到自己還沒發布的草稿", !gd.ok || gd.value === null, gd.err);
  const bEssay = [...essays.values()].find((x) => x.owner === USERS.studentB && x.setId)!;
  const gb = as(A, `writing_expression_student_get('${bEssay.essayId}')`);
  check("讀不到別人（學生 B）已發布的教材", !gb.ok || gb.value === null, gb.err);
  const [hwId, hw] = aPublished[0];
  const sj = expectOk<SetJson>(`讀取 ${hwId} 的學習內容`, as(A, `writing_expression_student_get('${hw.essayId}')`));
  const view = studentView(labStateFromSetJson(sj));
  const raw = JSON.stringify(sj);
  const leaks: string[] = [];
  const walk = (o: unknown, path: string) => {
    if (Array.isArray(o)) { o.forEach((x, i) => walk(x, `${path}[${i}]`)); return; }
    if (o && typeof o === "object") for (const [k, v] of Object.entries(o)) {
      if (["ai_snapshot", "quality_flags", "notes_for_teacher_zh", "provenance", "flags", "fact_check_required", "fact_check_cleared_at", "fact_check_note", "review"].includes(k) && v !== null) leaks.push(`${path}.${k}`);
      walk(v, `${path}.${k}`);
    }
  };
  walk(sj, "$");
  check("學生資料不含老師專用內容（AI 原始輸出、品質旗標、給老師的觀察、事實確認、來源資訊都是空值）", !!view && leaks.length === 0, leaks.slice(0, 5).join(", "));
  check("學生只拿到老師挑選的改寫與學習單位", sj.items.every((it) => it.variants.every((v) => v.is_selected && !v.is_deleted)) && sj.learnables.every((l) => l.is_selected && !l.is_deleted));
  check("學生看到老師的話與推薦清單", view?.teacher_note === "這次的作文進步很多！" && (view?.learning_list?.length ?? 0) >= 3);
  const v1 = sj.items.flatMap((it) => it.variants)[0];
  const l1 = sj.learnables[0];
  const s1 = expectOk<{ bank_item_id: string; already_saved: boolean }>("收藏一則改寫（附個人筆記）", as(A, `writing_expression_student_save('VARIANT', '${v1.id}', '下次寫議論文可以用')`));
  const s2 = as(A, `writing_expression_student_save('VARIANT', '${v1.id}', NULL)`);
  check("重複收藏不會產生第二筆", s2.ok && (s2.value as { already_saved: boolean }).already_saved === true && (s2.value as { bank_item_id: string }).bank_item_id === s1.bank_item_id);
  if (l1) expectOk("收藏一個學習單位", as(A, `writing_expression_student_save('LEARNABLE', '${l1.id}', NULL)`));
  expectOk("修改筆記內容", as(A, `writing_expression_student_update_note('${s1.bank_item_id}', '下次寫議論文、看圖作文都可以用')`));
  const bank = expectOk<BankJsonItem[]>("讀取我的寫作筆記", as(A, `writing_expression_student_bank()`)) ?? [];
  const bankState = labStateFromSetJson({ ...sj, items: [], learnables: [], recommendations: [] }, bank).bank;
  check(`寫作筆記有 ${bank.length} 筆、筆記內容正確、前端轉換成功`, bank.length === (l1 ? 2 : 1)
    && bankState.some((b) => b.personal_note === "下次寫議論文、看圖作文都可以用"));
  const unpicked = (as(T, `writing_expression_admin_get('${hw.essayId}')`).value as SetJson).items.flatMap((it) => it.variants).find((v) => !v.is_selected);
  if (unpicked) expectDenied("不能收藏老師沒有挑選的改寫", as(A, `writing_expression_student_save('VARIANT', '${unpicked.id}', NULL)`));
  expectDenied("不能收藏別人作文的內容", as(A, `writing_expression_student_save('VARIANT', '${(as(T, `writing_expression_admin_get('${bEssay.essayId}')`).value as SetJson).items[0].variants.find((v) => v.is_selected)!.id}', NULL)`));
  expectDenied("不能改別人的筆記", as(B, `writing_expression_student_update_note('${s1.bank_item_id}', 'x')`));

  // ── 6. 權限隔離 ───────────────────────────────────────────
  sectionStart("6. 權限隔離：未授權、未登入、直接查表");
  const denyB = expectDenied("學生 B（未授權）讀不到教材清單，即使自己有已發布的作文", as(B, `writing_expression_student_list()`), /未開放|沒有開放|功能/);
  expectDenied("學生 B 直接用作文 ID 讀自己的教材 → 擋下", as(B, `writing_expression_student_get('${bEssay.essayId}')`));
  expectDenied("學生 B 讀筆記 → 擋下", as(B, `writing_expression_student_bank()`));
  expectDenied("學生 B 收藏 → 擋下", as(B, `writing_expression_student_save('VARIANT', '${v1.id}', NULL)`));
  const denyAnon = expectDenied("未登入讀教材清單 → 擋下（沒有執行權限）", as(ANON, `writing_expression_student_list()`), /permission denied/);
  expectDenied("未登入讀老師清單 → 擋下", as(ANON, `writing_expression_admin_list(100)`), /permission denied/);
  for (const t of ["sets", "variants", "bank_items", "recommendations"]) {
    expectDenied(`已登入學生直接查 writing_expression_${t} → 擋下`, as(A, `(SELECT count(*) FROM public.writing_expression_${t})`), /permission denied/);
  }
  expectDenied("已登入學生直接寫入筆記表 → 擋下", asStmt(A, `INSERT INTO public.writing_expression_bank_items (student_id) VALUES ('${USERS.studentA}')`), /permission denied/);
  expectDenied("已登入學生直接刪除教材 → 擋下", asStmt(A, `DELETE FROM public.writing_expression_sets`), /permission denied/);
  expectDenied("老師帳號直接查表也一樣擋下（只能走 RPC）", as(T, `(SELECT count(*) FROM public.writing_expression_sets)`), /permission denied/);
  const cEssay = [...essays.values()].find((x) => x.owner === USERS.studentC && x.setId);
  if (cEssay) {
    check("學生 C（班級授權）讀得到自己的教材", (as(C, `writing_expression_student_list()`).value as unknown[] ?? []).length === 1);
    expectOk("學生 C 退出班級", as(T, `learn_admin_remove_class_member('${cls.id}', '${USERS.studentC}')`));
    expectDenied("退班後立刻失去權限", as(C, `writing_expression_student_list()`));
  }

  // ── 7. 立即關閉 ───────────────────────────────────────────
  sectionStart("7. 立即關閉新功能（不關整個網站）");
  expectOk("老師撤銷學生 A 的授權（功能開放後台按一下）", as(T, `learn_admin_set_feature_access('writing_coach', NULL, '${USERS.studentA}', false, NULL)`));
  expectDenied("撤銷後學生 A 立刻讀不到教材", as(A, `writing_expression_student_list()`));
  expectDenied("撤銷後學生 A 立刻讀不到筆記", as(A, `writing_expression_student_bank()`));
  check("撤銷授權不會刪掉任何資料", psql(`SELECT count(*) FROM writing_expression_bank_items WHERE student_id='${USERS.studentA}'`).out === String(bank.length));
  expectOk("重新授權", as(T, `learn_admin_set_feature_access('writing_coach', NULL, '${USERS.studentA}', true, '本機驗收')`));
  check("重新授權後筆記原封不動", (as(A, `writing_expression_student_bank()`).value as unknown[]).length === bank.length);
  const killAll = psql(`BEGIN; DELETE FROM public.learn_feature_access WHERE feature='writing_coach'; SELECT count(*) FROM public.learn_feature_access WHERE feature='writing_coach'; ROLLBACK;`);
  check("緊急關閉 SQL（一次撤銷所有 writing_coach 授權）可以執行（本測試用 ROLLBACK 不實際生效）", killAll.ok && killAll.out.endsWith("0"), killAll.err);

  const offR = psql(readFileSync("supabase/ops/writing_expression_emergency_off.sql", "utf8"));
  check("緊急關閉腳本執行成功", offR.ok, offR.err);
  expectDenied("緊急關閉後學生 A 呼叫任何寫作教練 API 都失敗", as(A, `writing_expression_student_list()`), /permission denied/);
  expectDenied("緊急關閉後老師也無法使用（全部人立刻停）", as(T, `writing_expression_admin_list(100)`), /permission denied/);
  check("緊急關閉不影響既有功能（功能開放查詢照常）", as(A, `learn_feature_enabled('writing_coach')`).ok);
  const onR = psql(readFileSync("supabase/ops/writing_expression_emergency_on.sql", "utf8"));
  check("解除緊急關閉腳本執行成功", onR.ok, onR.err);
  check("解除後學生 A 與老師恢復正常，資料原封不動", (as(A, `writing_expression_student_bank()`).value as unknown[]).length === bank.length && as(T, `writing_expression_admin_list(100)`).ok);

  // ── 8. 取消發布 ───────────────────────────────────────────
  sectionStart("8. 取消發布");
  expectOk(`取消發布 ${hwId}`, as(T, `writing_expression_admin_unpublish('${hw.setId}')`));
  const gu = as(A, `writing_expression_student_get('${hw.essayId}')`);
  check("取消發布後學生讀不到這份教材", !gu.ok || gu.value === null);
  check("已收藏的筆記保留（收藏時存的是快照）", (as(A, `writing_expression_student_bank()`).value as unknown[]).length === bank.length);
  expectOk("重新發布", as(T, `writing_expression_admin_publish('${hw.setId}', '這次的作文進步很多！')`));

  // ── 9. 既有資料不受影響 ───────────────────────────────────
  sectionStart("9. 既有作文批改資料不受影響");
  check("整個流程沒有改動既有的作文與作文內容（逐列比對）", psql(EXISTING_DATA).out === existingBefore);
  check("既有物件在整個流程後仍然沒變", snapshot() === base);
  const guard = psql(`UPDATE public.writing_submissions SET title = 'x' WHERE id = '${hw.essayId}';`);
  check("既有的作文凍結觸發器照常運作（已送出的作文不能改）", !guard.ok && /不可修改/.test(guard.err), guard.err);

  // ── 10. 保全、回滾、放回 ──────────────────────────────────
  sectionStart("10. 回滾前保全資料 → 回滾 → 重新套用 → 放回");
  const counts = () => psql(`SELECT json_build_object('sets',(SELECT count(*) FROM writing_expression_sets),'variants',(SELECT count(*) FROM writing_expression_variants),
    'recs',(SELECT count(*) FROM writing_expression_recommendations),'bank',(SELECT count(*) FROM writing_expression_bank_items),'events',(SELECT count(*) FROM writing_expression_bank_events))`).out;
  const before = counts();
  const bankBefore = JSON.stringify(as(A, `writing_expression_student_bank()`).value);
  const pre = psql(readFileSync("supabase/ops/writing_expression_preserve.sql", "utf8"));
  check("保全腳本執行成功（8 張表複製到 writing_expression_backup）", pre.ok, pre.err);
  expectDenied("備份 schema 學生讀不到", as(A, `(SELECT count(*) FROM writing_expression_backup.bank_items)`), /permission denied/);
  const again = psql(readFileSync("supabase/ops/writing_expression_preserve.sql", "utf8"));
  check("再執行一次保全會停止，不覆蓋舊備份", !again.ok && /已經有/.test(again.err), again.err);
  applyFile("supabase/migrations/create_writing_expression_2_rpcs.rollback.sql");
  applyFile("supabase/migrations/create_writing_expression_1_tables.rollback.sql");
  check("回滾後沒有殘留的 writing_expression_* 物件", psql(`SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND relname LIKE 'writing_expression%'`).out === "0"
    && psql(`SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND proname LIKE 'writing_expression%'`).out === "0");
  check("回滾後既有物件與套用前完全相同", snapshot() === base);
  check("回滾後作文與作文內容一筆都沒少", psql(`SELECT count(*) FROM writing_submissions`).out === "15" && psql(`SELECT count(*) FROM writing_texts`).out === "15");
  applyFile("supabase/migrations/create_writing_expression_1_tables.sql");
  applyFile("supabase/migrations/create_writing_expression_2_rpcs.sql");
  const res = psql(readFileSync("supabase/ops/writing_expression_restore.sql", "utf8"));
  check("放回腳本執行成功", res.ok, res.err);
  check("放回後各表筆數與回滾前相同", counts() === before, `${before} → ${counts()}`);
  check("放回後學生 A 的寫作筆記內容完全相同", JSON.stringify(as(A, `writing_expression_student_bank()`).value) === bankBefore);
  check("放回後學生 A 仍讀得到已發布的教材", (as(A, `writing_expression_student_list()`).value as unknown[]).length === aPublished.length);
  const more = sj.learnables[1] ?? sj.learnables[0];
  const ns = more ? as(A, `writing_expression_student_save('LEARNABLE', '${more.id}', '放回後新增')`) : { ok: true, err: "" };
  check("放回後學生可以繼續收藏（自動編號接續，不會撞號）", ns.ok, ns.err);
  const res2 = psql(readFileSync("supabase/ops/writing_expression_restore.sql", "utf8"));
  check("再執行一次放回會停止（表已經有資料）", !res2.ok && /已經有/.test(res2.err), res2.err);

  // ── 輸出 ──────────────────────────────────────────────────
  writeFileSync(join(DATA_DIR, "sets.json"), JSON.stringify(draftSets.map((s) => ({ ...s, owner: [...essays.values()].find((x) => x.essayId === s.essay_id)!.owner })), null, 1) + "\n");
  writeFileSync(join(DATA_DIR, "meta.json"), JSON.stringify({
    label: "本機驗收：從本機臨時 PostgreSQL 匯出的真實 RPC 輸出（草稿狀態）。保留組 15 篇虛構作文的已保存 AI 輸出。",
    users: { teacher: USERS.teacher, studentA: USERS.studentA, studentB: USERS.studentB, studentC: USERS.studentC },
    denial_messages: { studentB: denyB, anon: denyAnon },
    not_imported: importNotes,
  }, null, 1) + "\n");
  const passed = checks.filter((c) => c.pass).length;
  mkdirSync(REPORT_DIR, { recursive: true });
  writeFileSync(join(REPORT_DIR, "local-acceptance-report.json"), JSON.stringify({
    label: "寫作教練本機驗收（本機臨時 PostgreSQL，真正的 migration 與 RPC；虛構作文與帳號；沒有 AI 呼叫）",
    git_commit: spawnSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).stdout.trim(),
    migration_hash: createHash("sha256").update(readFileSync("supabase/migrations/create_writing_expression_1_tables.sql")).update(readFileSync("supabase/migrations/create_writing_expression_2_rpcs.sql")).digest("hex").slice(0, 12),
    postgres: psql("SHOW server_version").out,
    passed, failed: checks.length - passed, imported, not_imported: importNotes,
    checks,
    line_draft_sample: lineDrafts[0],
  }, null, 2) + "\n");
  console.log(`\n${passed === checks.length ? "✅" : "❌"} ${passed}/${checks.length} 通過`);
  if (passed !== checks.length) process.exitCode = 1;
}

main();
void ROOT;
