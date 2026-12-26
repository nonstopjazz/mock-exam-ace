/**
 * 寫作教練 —— 資料庫生命週期相容性驗收（本機臨時 PostgreSQL，不連正式環境）
 *
 *   npx tsx scripts/writing-coach-lifecycle.ts
 *
 * 驗證「既有網站的合法刪除」在寫作教練資料存在時仍然成功，而且結果符合保留政策：
 *   1. 學生收藏後，管理員刪除原始作文
 *   1b. 學生刪除自己的草稿作文（草稿也可能有教材，例如正式站驗收匯入的測試作文）
 *   2. 刪除原始 writing_text
 *   3. 刪除學生帳號
 *   4. 已有 USAGE_JUDGED 事件後，刪除被判斷的那篇作文
 *   5. 刪除管理員帳號；換一位管理員繼續操作
 *   6. 學習事件仍然不能被竄改
 *   7. 沒有寫作教練資料時，既有刪除照常
 * 第二輪：先建立資料 → 保全 → 回滾 → 重新套用 → 還原，再對還原後的資料跑一次 1–6。
 *
 * 刪除一律以資料庫擁有者身分執行（等同 Supabase 後台／SQL Editor），
 * 學生刪草稿則以 authenticated＋RLS 執行（等同網站上的操作）。
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { jlit, lit, makePg } from "./lib/localPg";
import { savedPayloads } from "./lib/savedExpressionPayload";

const DB = process.env.DB ?? `wc_lifecycle_${process.pid}`;
const pg = makePg(DB);
const { psql, one, as, asCommit } = pg;
const BACKUP_SCHEMA = "writing_expression_backup";

interface Check { round: string; name: string; pass: boolean; detail?: string }
const checks: Check[] = [];
let round = "";
function check(name: string, pass: boolean, detail?: string) {
  checks.push({ round, name, pass, detail });
  console.log(`  ${pass ? "✓" : "✗"} ${name}${detail && !pass ? `：${detail}` : ""}`);
}
let preExisting: Record<string, unknown> = {};
const n = (sql: string) => Number(one(sql));
const payload = savedPayloads().find((p) => p.body)!;

// ─────────────────────────────────────────────────────────────
// 測試資料：一位老師、一位學生、一篇有教材的作文 E1、一篇被判斷運用的作文 E2
// ─────────────────────────────────────────────────────────────
interface Fx { tag: string; teacher: string; student: string; e1: string; t1: string; e2: string; set: string; v1: string; v2: string; item: string; usage: string }
let seq = 0;
const GRANTER = "00000000-0000-4000-8000-00000000a0a0";
function uuid() { return one("SELECT gen_random_uuid()"); }

function fixture(tag: string, opts: { e1Status?: "SUBMITTED" | "DRAFT" } = {}): Fx {
  seq += 1;
  const teacher = uuid(), student = uuid();
  psql(`INSERT INTO auth.users (id, email) VALUES ('${teacher}', 'teacher${seq}@lifecycle.test'), ('${student}', 'student${seq}@lifecycle.test');`);
  const T = { role: "authenticated" as const, uid: teacher, admin: true };
  const S = { role: "authenticated" as const, uid: student };
  const e1 = one(`INSERT INTO public.writing_submissions (student_id, title, essay_topic, status, submitted_at)
    VALUES ('${student}', ${lit(`${tag} E1`)}, 'topic', '${opts.e1Status ?? "SUBMITTED"}', ${opts.e1Status === "DRAFT" ? "NULL" : "now()"}) RETURNING id`);
  const t1 = one(`INSERT INTO public.writing_texts (essay_id, content, provenance) VALUES ('${e1}', ${lit(payload.essay.content)}, 'TYPED') RETURNING id`);
  const e2 = one(`INSERT INTO public.writing_submissions (student_id, title, essay_topic, status, submitted_at)
    VALUES ('${student}', ${lit(`${tag} E2`)}, 'topic', 'SUBMITTED', now()) RETURNING id`);
  const g = as({ role: "service_role" }, `writing_expression_record_generation(${jlit({ essay_id: e1, text_id: t1, created_by: teacher, ...payload.body })})`);
  if (!g.ok) throw new Error(`${tag} 落地教材失敗：${g.err}`);
  const set = (g.value as { set_id: string }).set_id;
  // 每一處原句的第一個改寫；v2 是第一處原句的第二個改寫（不挑選，用來做事實確認）
  const firsts = one(`SELECT string_agg(id::text, ',' ORDER BY ipos) FROM (SELECT DISTINCT ON (i.id) v.id, i.position AS ipos
    FROM public.writing_expression_variants v JOIN public.writing_expression_items i ON i.id = v.item_id
    WHERE i.set_id = '${set}' ORDER BY i.id, v.position) x`).split(",");
  const v1 = firsts[0];
  const v2 = one(`SELECT v.id FROM public.writing_expression_variants v WHERE v.item_id = (SELECT item_id FROM public.writing_expression_variants WHERE id = '${v1}')
    AND v.id <> '${v1}' ORDER BY v.position LIMIT 1`);
  const step = (label: string, r: { ok: boolean; err: string }) => { if (!r.ok) throw new Error(`${tag} ${label}：${r.err}`); };
  // 老師：修改 v1（edited_by）、挑選、推薦（created_by）；v2 要事實確認，由老師確認（fact_check_cleared_by）
  step("修改", as(T, `writing_expression_admin_update_variant('${v1}', ${jlit({ translation_zh: "老師修改過的翻譯" })})`));
  step("挑選", as(T, `writing_expression_admin_mark('VARIANT', '${v1}', true, false)`));
  step("推薦", as(T, `writing_expression_admin_recommend('VARIANT', '${v1}', 'MUST_LEARN')`));
  for (const v of firsts.slice(1, 3)) {
    step("挑選", as(T, `writing_expression_admin_mark('VARIANT', '${v}', true, false)`));
    step("推薦", as(T, `writing_expression_admin_recommend('VARIANT', '${v}', 'RECOMMENDED')`));
  }
  psql(`UPDATE public.writing_expression_variants SET fact_check_required = true WHERE id = '${v2}'`);
  step("事實確認", as(T, `writing_expression_admin_clear_fact_check('${v2}', '已查證')`));
  psql(`INSERT INTO public.writing_expression_reviews (set_id, model, prompt_version, review, requested_by)
        VALUES ('${set}', 'reviewer', 'r1', '{}'::jsonb, '${teacher}')`);
  step("發布", as(T, `writing_expression_admin_publish('${set}', '老師的話')`));
  // 學生：授權、收藏、改筆記
  // 授權由另一位固定的管理員做：learn_feature_access.granted_by 是既有表的外鍵（不在本次範圍），見 existingAdminLimitation()
  psql(`INSERT INTO public.learn_feature_access (feature, student_id, granted_by) VALUES ('writing_coach', '${student}', '${GRANTER}')`);
  const saved = as(S, `writing_expression_student_save('VARIANT', '${v1}', '我的筆記')`);
  step("收藏", saved);
  const item = (saved.value as { bank_item_id: string }).bank_item_id;
  step("改筆記", as(S, `writing_expression_student_update_note('${item}', '改過的筆記')`));
  // 運用判斷（M2 才會由程式產生；這裡直接寫入一筆，模擬老師判斷學生在 E2 用上了這個表達）
  const usage = one(`INSERT INTO public.writing_expression_bank_events (bank_item_id, event_type, essay_id, usage_kind, judged_by, actor_id, payload)
    VALUES ('${item}', 'USAGE_JUDGED', '${e2}', 'USED_AUTONOMOUSLY', 'TEACHER', '${teacher}', '{"sentence":"E2 裡的句子"}') RETURNING id`);
  return { tag, teacher, student, e1, t1, e2, set, v1, v2, item, usage };
}

const del = (sql: string) => psql(`BEGIN; ${sql}; COMMIT;`);
const studentData = (s: string) => n(`SELECT (SELECT count(*) FROM public.writing_expression_sets WHERE student_id = '${s}')
  + (SELECT count(*) FROM public.writing_expression_bank_items WHERE student_id = '${s}')
  + (SELECT count(*) FROM public.writing_expression_bank_events e JOIN public.writing_expression_bank_items b ON b.id = e.bank_item_id WHERE b.student_id = '${s}')`);
const events = (item: string) => n(`SELECT count(*) FROM public.writing_expression_bank_events WHERE bank_item_id = '${item}'`);

/** 第三者（另一位學生與老師）的資料，用來確認刪除不會波及別人 */
function bystanderHash(fx: Fx) {
  return one(`SELECT md5(concat_ws('|',
    (SELECT string_agg(row_to_json(s)::text, '' ORDER BY s.id) FROM public.writing_expression_sets s WHERE s.id = '${fx.set}'),
    (SELECT string_agg(row_to_json(b)::text, '' ORDER BY b.id) FROM public.writing_expression_bank_items b WHERE b.id = '${fx.item}'),
    (SELECT string_agg(row_to_json(e)::text, '' ORDER BY e.id) FROM public.writing_expression_bank_events e WHERE e.bank_item_id = '${fx.item}')))`);
}

// ─────────────────────────────────────────────────────────────
// 情境
// ─────────────────────────────────────────────────────────────
type Fixtures = Record<"s1" | "s1b" | "s2" | "s3" | "s4" | "s5" | "s6" | "bystander", Fx>;
function makeFixtures(prefix: string): Fixtures {
  return {
    s1: fixture(`${prefix}-s1`), s1b: fixture(`${prefix}-s1b`, { e1Status: "DRAFT" }), s2: fixture(`${prefix}-s2`),
    s3: fixture(`${prefix}-s3`), s4: fixture(`${prefix}-s4`), s5: fixture(`${prefix}-s5`), s6: fixture(`${prefix}-s6`),
    bystander: fixture(`${prefix}-bystander`),
  };
}

function scenarios(fx: Fixtures) {
  const by0 = bystanderHash(fx.bystander);

  // 1. 管理員刪除原始作文
  let r = del(`DELETE FROM public.writing_submissions WHERE id = '${fx.s1.e1}'`);
  check("1. 學生收藏後，管理員刪除原始作文：成功", r.ok, r.err);
  check("1. 這篇作文的教材、學生的筆記與筆記事件一起刪除（保留政策：筆記跟著原作文）",
    n(`SELECT count(*) FROM public.writing_expression_sets WHERE essay_id = '${fx.s1.e1}'`) === 0
    && n(`SELECT count(*) FROM public.writing_expression_bank_items WHERE id = '${fx.s1.item}'`) === 0 && events(fx.s1.item) === 0);
  check("1. 學生的另一篇作文 E2 仍在", n(`SELECT count(*) FROM public.writing_submissions WHERE id = '${fx.s1.e2}'`) === 1);

  // 1b. 學生在網站上刪除自己的草稿作文（RLS：只能刪自己的 DRAFT）
  r = asCommit({ role: "authenticated", uid: fx.s1b.student }, `DELETE FROM public.writing_submissions WHERE id = '${fx.s1b.e1}' AND status = 'DRAFT'`);
  check("1b. 學生刪除自己有教材的草稿作文（網站的刪除草稿功能）：成功", r.ok && n(`SELECT count(*) FROM public.writing_submissions WHERE id = '${fx.s1b.e1}'`) === 0, r.err);
  check("1b. 草稿的教材與筆記一起刪除", n(`SELECT count(*) FROM public.writing_expression_bank_items WHERE id = '${fx.s1b.item}'`) === 0 && events(fx.s1b.item) === 0);

  // 2. 刪除原始 writing_text
  r = del(`DELETE FROM public.writing_texts WHERE id = '${fx.s2.t1}'`);
  check("2. 刪除原始作文內容（writing_texts）：成功", r.ok, r.err);
  check("2. 由這份內容產生的教材與筆記一起刪除；作文本身保留",
    n(`SELECT count(*) FROM public.writing_expression_sets WHERE id = '${fx.s2.set}'`) === 0 && events(fx.s2.item) === 0
    && n(`SELECT count(*) FROM public.writing_submissions WHERE id = '${fx.s2.e1}'`) === 1);

  // 3. 刪除學生帳號
  r = del(`DELETE FROM auth.users WHERE id = '${fx.s3.student}'`);
  check("3. 刪除學生帳號：成功", r.ok, r.err);
  check("3. 這位學生的作文、教材、筆記、事件全部刪除（學生隱私）",
    studentData(fx.s3.student) === 0 && n(`SELECT count(*) FROM public.writing_submissions WHERE student_id = '${fx.s3.student}'`) === 0);
  check("3. 老師帳號不受影響", n(`SELECT count(*) FROM auth.users WHERE id = '${fx.s3.teacher}'`) === 1);

  // 4. 有 USAGE_JUDGED 事件後，刪除被判斷的作文 E2
  const before4 = events(fx.s4.item);
  r = del(`DELETE FROM public.writing_submissions WHERE id = '${fx.s4.e2}'`);
  check("4. 已有運用判斷事件後，刪除被判斷的作文：成功", r.ok, r.err);
  check("4. 只刪除關於這篇作文的運用判斷（含句子內容）；筆記與其他事件保留",
    n(`SELECT count(*) FROM public.writing_expression_bank_events WHERE id = ${fx.s4.usage}`) === 0
    && events(fx.s4.item) === before4 - 1 && n(`SELECT count(*) FROM public.writing_expression_bank_items WHERE id = '${fx.s4.item}'`) === 1);

  // 5. 刪除管理員帳號
  r = del(`DELETE FROM auth.users WHERE id = '${fx.s5.teacher}'`);
  check("5. 刪除管理員帳號（曾經產生、修改、確認、推薦、發布、判斷）：成功", r.ok, r.err);
  if (r.ok) {
    const s = JSON.parse(one(`SELECT json_build_object(
      'status', (SELECT status FROM public.writing_expression_sets WHERE id = '${fx.s5.set}'),
      'published_at', (SELECT published_at IS NOT NULL FROM public.writing_expression_sets WHERE id = '${fx.s5.set}'),
      'refs', (SELECT count(*) FROM public.writing_expression_sets WHERE id = '${fx.s5.set}' AND (published_by IS NOT NULL OR created_by IS NOT NULL))
            + (SELECT count(*) FROM public.writing_expression_variants WHERE id IN ('${fx.s5.v1}', '${fx.s5.v2}') AND (edited_by IS NOT NULL OR fact_check_cleared_by IS NOT NULL))
            + (SELECT count(*) FROM public.writing_expression_recommendations WHERE set_id = '${fx.s5.set}' AND created_by IS NOT NULL)
            + (SELECT count(*) FROM public.writing_expression_reviews WHERE set_id = '${fx.s5.set}' AND requested_by IS NOT NULL)
            + (SELECT count(*) FROM public.writing_expression_bank_events WHERE bank_item_id = '${fx.s5.item}' AND actor_id = '${fx.s5.teacher}'),
      'cleared_at', (SELECT fact_check_cleared_at IS NOT NULL AND fact_check_note IS NOT NULL FROM public.writing_expression_variants WHERE id = '${fx.s5.v2}'),
      'usage', (SELECT count(*) FROM public.writing_expression_bank_events WHERE id = ${fx.s5.usage}),
      'events', (SELECT count(*) FROM public.writing_expression_bank_events WHERE bank_item_id = '${fx.s5.item}'))`));
    check("5. 教材仍是已發布、內容保留；所有「操作者」欄位改為空值，不留已刪帳號的參照",
      s.status === "PUBLISHED" && s.published_at === true && s.refs === 0, JSON.stringify(s));
    check("5. 事實確認的時間與理由保留；運用判斷與其他事件保留（操作者改為空值）", s.cleared_at === true && s.usage === 1 && s.events === 3, JSON.stringify(s));
    const S = { role: "authenticated" as const, uid: fx.s5.student };
    const view = as(S, `writing_expression_student_get('${fx.s5.e1}')`);
    check("5. 學生仍然看得到老師發布的教材，筆記也還在", view.ok && as(S, `writing_expression_student_bank()`).ok
      && JSON.stringify(as(S, `writing_expression_student_bank()`).value).includes("改過的筆記"), view.err);
    const T2id = uuid();
    psql(`INSERT INTO auth.users (id, email) VALUES ('${T2id}', 'teacher-new-${seq}@lifecycle.test')`);
    const T2 = { role: "authenticated" as const, uid: T2id, admin: true };
    const un = as(T2, `writing_expression_admin_unpublish('${fx.s5.set}')`);
    const re = as(T2, `writing_expression_admin_publish('${fx.s5.set}', '新老師')`);
    check("5. 換一位管理員：可以取消發布、修改後重新發布", un.ok && re.ok
      && one(`SELECT published_by FROM public.writing_expression_sets WHERE id = '${fx.s5.set}'`) === T2id, un.err || re.err);
  }

  // 6. 事件仍然不能被竄改
  const e6 = fx.s6;
  const firstEvent = one(`SELECT min(id) FROM public.writing_expression_bank_events WHERE bank_item_id = '${e6.item}'`);
  const tamper: [string, string][] = [
    ["修改事件內容（payload）", `UPDATE public.writing_expression_bank_events SET payload = '{"x":1}' WHERE id = ${firstEvent}`],
    ["修改事件類型", `UPDATE public.writing_expression_bank_events SET event_type = 'PRACTICED' WHERE id = ${firstEvent}`],
    ["修改時間", `UPDATE public.writing_expression_bank_events SET created_at = now() - interval '1 year' WHERE id = ${firstEvent}`],
    ["把操作者改成另一個人", `UPDATE public.writing_expression_bank_events SET actor_id = '${e6.teacher}' WHERE id = ${firstEvent}`],
    ["帳號還在時清空操作者", `UPDATE public.writing_expression_bank_events SET actor_id = NULL WHERE id = ${firstEvent}`],
    ["作文還在時改掉運用判斷的作文", `UPDATE public.writing_expression_bank_events SET essay_id = '${e6.e1}' WHERE id = ${e6.usage}`],
    ["筆記還在時刪除單一事件", `DELETE FROM public.writing_expression_bank_events WHERE id = ${firstEvent}`],
    ["筆記還在時刪除全部事件", `DELETE FROM public.writing_expression_bank_events WHERE bank_item_id = '${e6.item}'`],
    ["TRUNCATE 事件表", `TRUNCATE public.writing_expression_bank_events`],
  ];
  for (const [label, sql] of tamper) {
    const t = del(sql);
    check(`6. 擋下竄改：${label}`, !t.ok, t.ok ? "竟然成功了" : undefined);
  }
  check("6. 事件內容完全沒變", events(e6.item) === 3);
  for (const role of ["authenticated", "service_role"] as const) {
    const t = asCommit({ role, uid: e6.student }, `DELETE FROM public.writing_expression_bank_events WHERE bank_item_id = '${e6.item}'`);
    check(`6. ${role} 不能直接刪除事件（沒有表權限）`, !t.ok);
  }
  check("6. 第三者的教材與筆記完全沒受影響", bystanderHash(fx.bystander) === by0);
}

function existingDeletes() {
  const u = uuid();
  psql(`INSERT INTO auth.users (id, email) VALUES ('${u}', 'plain-${u.slice(0, 8)}@lifecycle.test')`);
  const d = one(`INSERT INTO public.writing_submissions (student_id, title, essay_topic, status) VALUES ('${u}', '草稿', 't', 'DRAFT') RETURNING id`);
  psql(`INSERT INTO public.writing_texts (essay_id, content, provenance) VALUES ('${d}', 'draft text', 'TYPED')`);
  const s = one(`INSERT INTO public.writing_submissions (student_id, title, essay_topic, status, submitted_at) VALUES ('${u}', '已送出', 't', 'SUBMITTED', now()) RETURNING id`);
  let r = asCommit({ role: "authenticated", uid: u }, `DELETE FROM public.writing_submissions WHERE id = '${d}' AND status = 'DRAFT'`);
  check("7. 沒有教材的草稿：學生照常可以刪除", r.ok && n(`SELECT count(*) FROM public.writing_submissions WHERE id = '${d}'`) === 0, r.err);
  r = asCommit({ role: "authenticated", uid: u }, `DELETE FROM public.writing_submissions WHERE id = '${s}'`);
  check("7. 已送出的作文：學生照常不能刪除（既有 RLS 不變）", n(`SELECT count(*) FROM public.writing_submissions WHERE id = '${s}'`) === 1, r.err);
  r = del(`DELETE FROM public.writing_submissions WHERE id = '${s}'`);
  check("7. 管理員刪除沒有教材的作文：照常成功", r.ok, r.err);
  r = del(`DELETE FROM auth.users WHERE id = '${u}'`);
  check("7. 刪除沒有寫作教練資料的帳號：照常成功", r.ok, r.err);
}

/** 既有表的限制（不是寫作教練造成的）：曾經授權過功能的管理員帳號刪不掉 */
function existingAdminLimitation(): { blocked: boolean; err: string } {
  const a = uuid(), st = uuid();
  psql(`INSERT INTO auth.users (id, email) VALUES ('${a}', 'grant-admin-${seq}@lifecycle.test'), ('${st}', 'grant-st-${seq}@lifecycle.test');
        INSERT INTO public.learn_feature_access (feature, student_id, granted_by) VALUES ('reading', '${st}', '${a}');`);
  const r = del(`DELETE FROM auth.users WHERE id = '${a}'`);
  return { blocked: !r.ok, err: r.err };
}

// ─────────────────────────────────────────────────────────────
function main() {
  console.log(`本機資料庫：${DB}`);
  pg.admin(`dropdb --if-exists ${DB}`);
  pg.admin(`createdb ${DB}`);
  try {
    pg.applyFile("tests/sql/_writing_local_harness.sql");
    psql(`CREATE TABLE IF NOT EXISTS public.user_profiles (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE, display_name text, product text NOT NULL DEFAULT 'gsat');`);
    for (const f of ["create_learn_classes_tasks", "create_learn_feature_access", "fix_class_membership_left_at", "create_writing_submissions", "create_writing_texts",
      "create_writing_expression_1_tables", "create_writing_expression_2_rpcs"]) pg.applyFile(`supabase/migrations/${f}.sql`);
    psql(`INSERT INTO auth.users (id, email) VALUES ('${GRANTER}', 'granter@lifecycle.test')`);

    round = "第一輪";
    console.log(`\n■ ${round}：剛建立的資料`);
    scenarios(makeFixtures("r1"));
    existingDeletes();
    const lim = existingAdminLimitation();
    preExisting = { learn_feature_access_granted_by_blocks_admin_delete: lim.blocked, error: lim.err };
    console.log(`  ℹ 既有限制（與本次無關）：曾授權功能的管理員帳號${lim.blocked ? "無法" : "可以"}刪除${lim.blocked ? `（${lim.err}）` : ""}`);

    round = "第二輪";
    console.log(`\n■ ${round}：保全 → 回滾 → 重新套用 → 還原之後`);
    const fx2 = makeFixtures("r2");
    const before = one(`SELECT md5(string_agg(t, '' ORDER BY t)) FROM (
      SELECT row_to_json(b)::text AS t FROM public.writing_expression_bank_items b
      UNION ALL SELECT row_to_json(e)::text FROM public.writing_expression_bank_events e) s`);
    for (const f of ["supabase/ops/writing_expression_preserve.sql", "supabase/migrations/create_writing_expression_2_rpcs.rollback.sql",
      "supabase/migrations/create_writing_expression_1_tables.rollback.sql", "supabase/migrations/create_writing_expression_1_tables.sql",
      "supabase/migrations/create_writing_expression_2_rpcs.sql", "supabase/ops/writing_expression_restore.sql"]) {
      const r = psql(readFileSync(f, "utf8"));
      if (!r.ok) throw new Error(`${f}：${r.err}`);
    }
    const after = one(`SELECT md5(string_agg(t, '' ORDER BY t)) FROM (
      SELECT row_to_json(b)::text AS t FROM public.writing_expression_bank_items b
      UNION ALL SELECT row_to_json(e)::text FROM public.writing_expression_bank_events e) s`);
    check("保全與還原後，筆記與事件逐列相同", before === after);
    psql(`DROP SCHEMA ${BACKUP_SCHEMA} CASCADE`);
    scenarios(fx2);
  } finally {
    if (process.env.KEEP_DB !== "1") pg.admin(`dropdb --if-exists ${DB}`);
  }

  const failed = checks.filter((c) => !c.pass);
  const sha = (f: string) => createHash("sha256").update(readFileSync(f)).digest("hex");
  mkdirSync("docs/ai-teaching/acceptance", { recursive: true });
  writeFileSync("docs/ai-teaching/acceptance/lifecycle-report.json", JSON.stringify({
    generated_at: new Date().toISOString(),
    migration_sha256: {
      "create_writing_expression_1_tables.sql": sha("supabase/migrations/create_writing_expression_1_tables.sql"),
      "create_writing_expression_2_rpcs.sql": sha("supabase/migrations/create_writing_expression_2_rpcs.sql"),
    },
    pre_existing: preExisting,
    passed: checks.length - failed.length, failed: failed.length, checks,
  }, null, 2) + "\n");
  console.log(`\n${failed.length === 0 ? "✅" : "❌"} ${checks.length - failed.length}/${checks.length} 通過`);
  process.exit(failed.length === 0 ? 0 : 1);
}

main();
