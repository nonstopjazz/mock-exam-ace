/**
 * 寫作教練 M2 —— 生成紀錄與額度的資料層測試（本機臨時 PostgreSQL，不連正式環境、不呼叫 AI）
 *
 *   npx tsx scripts/writing-coach-generation-db.ts
 *
 * 驗證 create_writing_expression_3_generation.sql：
 *   權限（學生／未登入／管理員）、作文狀態檢查、同一篇同時只能一個工作、已有教材不能再「產生」、
 *   第二次呼叫的接續、每篇每日 2 次、每日 20 次、每日 10 篇、重新產生不動已發布版本、
 *   逾時殘留的回收、用量紀錄、既有 AI 批改額度不受影響、回滾乾淨。
 */
import { jlit, lit, makePg } from "./lib/localPg";
import { savedPayloads } from "./lib/savedExpressionPayload";

const DB = process.env.DB ?? `wc_gen_${process.pid}`;
const pg = makePg(DB);
const { psql, one, as } = pg;
const payloads = savedPayloads().filter((p) => p.body);

let fails = 0;
function check(name: string, pass: boolean, detail?: unknown) {
  if (!pass) fails += 1;
  console.log(`  ${pass ? "✓" : "✗"} ${name}${!pass && detail !== undefined ? `：${JSON.stringify(detail)}` : ""}`);
}
const uuid = () => one("SELECT gen_random_uuid()");

const TEACHER = "00000000-0000-4000-8000-0000000000a1";
const STUDENT = "00000000-0000-4000-8000-0000000000b1";
const T = { role: "authenticated" as const, uid: TEACHER, admin: true };
const S = { role: "authenticated" as const, uid: STUDENT };
const ANON = { role: "anon" as const };
const SVC = { role: "service_role" as const };

type R = { ok: boolean; code?: string; job_id?: string; attempt?: number; retry_context?: unknown; message?: string };
function reserve(essay: string, kind: "GENERATE" | "REGENERATE", job: string | null = null): R {
  const r = as(T, `public.writing_expression_gen_reserve('${essay}', '${kind}', ${job ? `'${job}'` : "NULL"})`);
  if (!r.ok) throw new Error(r.err);
  return r.value as R;
}
function finish(job: string, status: string, extra: { set?: string; err?: string; ctx?: unknown; pt?: number; ct?: number } = {}) {
  const r = as(SVC, `public.writing_expression_gen_finish('${job}', '${status}', ${extra.set ? `'${extra.set}'` : "NULL"},
    ${lit(extra.err ?? null)}, ${extra.ctx ? jlit(extra.ctx) : "NULL"}, ${extra.pt ?? 0}, ${extra.ct ?? 0}, 'expr-test')`);
  if (!r.ok) throw new Error(r.err);
}
function essay(title: string, status: "SUBMITTED" | "DRAFT" = "SUBMITTED", content: string | null = payloads[0].essay.content) {
  const e = one(`INSERT INTO public.writing_submissions (student_id, title, essay_topic, status, submitted_at)
    VALUES ('${STUDENT}', ${lit(title)}, 'topic', '${status}', ${status === "DRAFT" ? "NULL" : "now()"}) RETURNING id`);
  let t = "";
  if (content !== null) t = one(`INSERT INTO public.writing_texts (essay_id, content, provenance) VALUES ('${e}', ${lit(content)}, 'TYPED') RETURNING id`);
  return { e, t };
}
let hashSeq = 0;
function land(e: string, t: string): string {
  hashSeq += 1;
  const body = payloads[0].body!;
  const prov = { ...body.provenance, input_hash: hashSeq.toString(16).padStart(64, "0") };
  const r = as(SVC, `public.writing_expression_record_generation(${jlit({ essay_id: e, text_id: t, created_by: TEACHER, ...body, provenance: prov })})`);
  if (!r.ok) throw new Error(r.err);
  return (r.value as { set_id: string }).set_id;
}

function main() {
  console.log(`本機資料庫：${DB}`);
  pg.admin(`dropdb --if-exists ${DB}`);
  pg.admin(`createdb ${DB}`);
  try {
    pg.applyFile("tests/sql/_writing_local_harness.sql");
    psql(`CREATE TABLE IF NOT EXISTS public.user_profiles (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE, display_name text, product text NOT NULL DEFAULT 'gsat');`);
    for (const f of ["create_learn_classes_tasks", "create_learn_feature_access", "fix_class_membership_left_at", "create_writing_submissions", "create_writing_texts",
      "create_writing_expression_1_tables", "create_writing_expression_2_rpcs", "create_writing_expression_3_generation"]) pg.applyFile(`supabase/migrations/${f}.sql`);
    psql(`INSERT INTO auth.users (id, email) VALUES ('${TEACHER}', 'teacher@gen.test'), ('${STUDENT}', 'student@gen.test')`);

    console.log("\n■ 結構與權限");
    check("新表開 RLS、沒有 policy", one(`SELECT relrowsecurity::text || ':' || (SELECT count(*) FROM pg_policies WHERE tablename='writing_expression_generation_log')
      FROM pg_class WHERE relname='writing_expression_generation_log'`) === "true:0");
    check("新表沒有授權給 anon／authenticated", one(`SELECT count(*) FROM information_schema.role_table_grants
      WHERE table_name='writing_expression_generation_log' AND grantee IN ('anon','authenticated')`) === "0");
    check("學生不能直接讀生成紀錄", !as(S, "(SELECT count(*) FROM public.writing_expression_generation_log)").ok);
    const e0 = essay("E0");
    const sr = as(S, `public.writing_expression_gen_reserve('${e0.e}', 'GENERATE', NULL)`);
    check("學生呼叫 reserve → 42501", !sr.ok && /管理員/.test(sr.err), sr.err);
    check("未登入呼叫 reserve → 拒絕", !as(ANON, `public.writing_expression_gen_reserve('${e0.e}', 'GENERATE', NULL)`).ok);
    check("老師（authenticated）不能呼叫 gen_finish", !as(T, `public.writing_expression_gen_finish(gen_random_uuid(), 'FAILED')`).ok);
    check("學生不能讀 essay_status", !as(S, `public.writing_expression_admin_essay_status('${e0.e}')`).ok);
    check("學生不能讀用量", !as(S, `public.writing_expression_admin_usage(14)`).ok);
    check("學生不能讀指定版本", !as(S, `public.writing_expression_admin_get_set(gen_random_uuid())`).ok);
    check("學生不能呼叫 quota()", !as(S, `public.writing_expression_quota()`).ok);

    console.log("\n■ 作文檢查");
    check("不存在的作文 → NOT_FOUND", reserve(uuid(), "GENERATE").code === "NOT_FOUND");
    check("草稿作文 → NOT_SUBMITTED", reserve(essay("Draft", "DRAFT").e, "GENERATE").code === "NOT_SUBMITTED");
    check("沒有文字內容 → NO_TEXT", reserve(essay("NoText", "SUBMITTED", null).e, "GENERATE").code === "NO_TEXT");
    check("還沒有教材就「重新產生」→ NOTHING_TO_REGENERATE", reserve(e0.e, "REGENERATE").code === "NOTHING_TO_REGENERATE");
    check("以上被拒絕的請求都沒有扣額度", one("SELECT count(*) FROM public.writing_expression_generation_log") === "0");

    console.log("\n■ 第一次成功");
    const r1 = reserve(e0.e, "GENERATE");
    check("reserve 成功、attempt 1", r1.ok && r1.attempt === 1, r1);
    check("requested_by 是呼叫者（auth.uid()）", one(`SELECT requested_by FROM public.writing_expression_generation_log WHERE id='${r1.job_id}'`) === TEACHER);
    check("同一篇同時第二個請求 → IN_PROGRESS", reserve(e0.e, "GENERATE").code === "IN_PROGRESS");
    const set0 = land(e0.e, e0.t);
    finish(r1.job_id!, "SUCCEEDED", { set: set0, pt: 3000, ct: 7000 });
    const st = as(T, `public.writing_expression_admin_essay_status('${e0.e}')`).value as { sets: unknown[]; job: { status: string; set_id: string }; usage_today: { calls: number; essays: number } };
    check("essay_status：1 份教材、工作 SUCCEEDED、指向教材", st.sets.length === 1 && st.job.status === "SUCCEEDED" && st.job.set_id === set0, st);
    check("今日用量 1 篇 1 次", st.usage_today.calls === 1 && st.usage_today.essays === 1, st.usage_today);
    check("已有教材再按「產生」→ EXISTS（避免重複生成）", reserve(e0.e, "GENERATE").code === "EXISTS");
    check("finish 不能重複寫（工作已結束）", !as(SVC, `public.writing_expression_gen_finish('${r1.job_id}', 'FAILED')`).ok);
    const otherE = essay("Other");
    const rx = reserve(otherE.e, "GENERATE");
    check("SUCCEEDED 的 set_id 必須屬於同一篇作文", !as(SVC, `public.writing_expression_gen_finish('${rx.job_id}', 'SUCCEEDED', '${set0}')`).ok);
    finish(rx.job_id!, "FAILED", { err: "測試" });

    console.log("\n■ 重新產生：不覆蓋已發布的版本");
    // 讓 set0 成為已發布（直接改狀態，發布流程本身由 migration 2 的測試涵蓋）
    psql(`UPDATE public.writing_expression_sets SET status='PUBLISHED', published_at=now() WHERE id='${set0}'`);
    const before = one(`SELECT md5(string_agg(v.rewrite_en || coalesce(v.translation_zh,''), '|' ORDER BY v.id)) FROM public.writing_expression_variants v
      JOIN public.writing_expression_items it ON it.id=v.item_id WHERE it.set_id='${set0}'`);
    const r2 = reserve(e0.e, "REGENERATE");
    check("REGENERATE 可以開始（每篇今天第 2 次）", r2.ok && r2.attempt === 1, r2);
    const set1 = land(e0.e, e0.t);
    finish(r2.job_id!, "SUCCEEDED", { set: set1 });
    check("新版本是另一份草稿", set1 !== set0 && one(`SELECT status FROM public.writing_expression_sets WHERE id='${set1}'`) === "DRAFT");
    check("已發布的舊版本仍然是 PUBLISHED", one(`SELECT status FROM public.writing_expression_sets WHERE id='${set0}'`) === "PUBLISHED");
    check("舊版本內容一字未動", one(`SELECT md5(string_agg(v.rewrite_en || coalesce(v.translation_zh,''), '|' ORDER BY v.id)) FROM public.writing_expression_variants v
      JOIN public.writing_expression_items it ON it.id=v.item_id WHERE it.set_id='${set0}'`) === before);
    const gs = as(T, `public.writing_expression_admin_get_set('${set1}')`).value as { set_id: string; status: string };
    check("admin_get_set 讀得到新草稿", gs?.set_id === set1 && gs.status === "DRAFT", gs?.status);
    check("admin_get（既有）仍然回傳已發布的版本", (as(T, `public.writing_expression_admin_get('${e0.e}')`).value as { set_id: string }).set_id === set0);
    check("每篇每日上限：同一篇第 3 次 → QUOTA_PER_ESSAY", reserve(e0.e, "REGENERATE").code === "QUOTA_PER_ESSAY");

    console.log("\n■ 第二次呼叫（第一次沒通過驗證）");
    const e2 = essay("Retry");
    const a1 = reserve(e2.e, "GENERATE");
    finish(a1.job_id!, "NEEDS_RETRY", { err: "驗證失敗（2 項）", ctx: { raw: { items: [] }, issues: [{ kind: "X" }] }, pt: 100, ct: 200 });
    check("NEEDS_RETRY 期間新的請求 → IN_PROGRESS", reserve(e2.e, "GENERATE").code === "IN_PROGRESS");
    const a2 = reserve(e2.e, "GENERATE", a1.job_id!);
    check("接續：attempt 2，拿回 retry_context", a2.ok && a2.attempt === 2 && (a2.retry_context as { issues: unknown[] })?.issues?.length === 1, a2);
    finish(a2.job_id!, "FAILED", { err: "第二次也沒有通過", pt: 100, ct: 200 });
    check("結束後 retry_context 清空、token 累加", one(`SELECT (retry_context IS NULL)::text || ':' || prompt_tokens || ':' || completion_tokens
      FROM public.writing_expression_generation_log WHERE id='${a1.job_id}'`) === "true:200:400");
    check("已結束的工作不能再接續 → JOB_INVALID", reserve(e2.e, "GENERATE", a1.job_id!).code === "JOB_INVALID");
    check("同一篇今天已用 2 次 → QUOTA_PER_ESSAY", reserve(e2.e, "GENERATE").code === "QUOTA_PER_ESSAY");

    console.log("\n■ 逾時殘留");
    const e3 = essay("Stale");
    const s1 = reserve(e3.e, "GENERATE");
    psql(`UPDATE public.writing_expression_generation_log SET updated_at = now() - interval '4 minutes' WHERE id='${s1.job_id}'`);
    const stale = as(T, `public.writing_expression_admin_essay_status('${e3.e}')`).value as { job: { stale: boolean } };
    check("essay_status 標出卡住的工作", stale.job.stale === true);
    const s2 = reserve(e3.e, "GENERATE");
    check("RUNNING 超過 3 分鐘自動結束，可以重新開始（算第 2 次）", s2.ok && one(`SELECT status FROM public.writing_expression_generation_log WHERE id='${s1.job_id}'`) === "FAILED", s2);
    finish(s2.job_id!, "FAILED", { err: "測試" });

    console.log("\n■ 每日上限");
    // 目前：E0 2 次、Other 1 次、Retry 2 次、Stale 2 次 = 7 次、4 篇
    const used = as(T, "public.writing_expression_admin_usage(14)").value as { today: { calls: number; essays: number } };
    check("用量：今天 7 次、4 篇", used.today.calls === 7 && used.today.essays === 4, used.today);
    const more: string[] = [];
    for (let i = 0; i < 6; i += 1) {
      const x = essay(`Q${i}`);
      const r = reserve(x.e, "GENERATE");
      if (!r.ok) throw new Error(`第 ${i} 篇不該被擋：${r.code}`);
      finish(r.job_id!, "FAILED", { err: "測試" });
      more.push(x.e);
    }
    const ess11 = essay("Eleventh");
    check("第 11 篇 → QUOTA_ESSAYS", reserve(ess11.e, "GENERATE").code === "QUOTA_ESSAYS");
    // 已經在今天名單裡的作文可以用第 2 次，直到 20 次
    let lastCode = "";
    for (const x of more) {
      const r = reserve(x, "GENERATE");
      if (!r.ok) { lastCode = r.code ?? ""; break; }
      finish(r.job_id!, "FAILED", { err: "測試" });
    }
    const after = as(T, "public.writing_expression_admin_usage(14)").value as { today: { calls: number; essays: number } };
    check("今天名單內的作文可用第 2 次；總數到 19（10 篇 × 2 − Other 少用 1）", after.today.calls === 19 && after.today.essays === 10 && lastCode === "", after.today);
    const rOther = reserve(otherE.e, "GENERATE");
    check("第 20 次可以", rOther.ok, rOther);
    finish(rOther.job_id!, "FAILED", { err: "測試" });
    check("額度用完後任何請求 → QUOTA_*", ["QUOTA_CALLS", "QUOTA_PER_ESSAY", "QUOTA_ESSAYS"].includes(reserve(ess11.e, "GENERATE").code ?? ""));
    check("昨天的紀錄不算今天的額度", (() => {
      psql(`UPDATE public.writing_expression_generation_log SET usage_day = usage_day - 1`);
      const r = reserve(ess11.e, "GENERATE");
      if (r.ok) finish(r.job_id!, "FAILED", { err: "測試" });
      return r.ok;
    })());
    const usage = as(T, "public.writing_expression_admin_usage(14)").value as { days: { day: string; calls: number }[]; recent: { essay_title: string }[] };
    check("用量紀錄：逐日彙總（昨天 20 次、今天 1 次）", usage.days.length === 2 && usage.days[1].calls === 20 && usage.days[0].calls === 1, usage.days);
    check("用量紀錄：最近的工作附作文標題", usage.recent.length > 0 && typeof usage.recent[0].essay_title === "string");

    console.log("\n■ 隔離");
    check("沒有建立任何 writing_analyses 相關物件（既有批改額度不受影響）",
      one("SELECT count(*) FROM pg_proc WHERE proname LIKE 'writing_daily_analysis%'") === "0" &&
      one("SELECT count(*) FROM pg_class WHERE relname = 'writing_analyses'") === "0");
    check("刪除作文會一起刪除它的生成紀錄（CASCADE）", (() => {
      psql(`DELETE FROM public.writing_submissions WHERE id='${e2.e}'`);
      return one(`SELECT count(*) FROM public.writing_expression_generation_log WHERE essay_id='${e2.e}'`) === "0";
    })());

    console.log("\n■ 回滾與重新套用");
    pg.applyFile("supabase/migrations/create_writing_expression_3_generation.rollback.sql");
    check("回滾後沒有 M2 物件", one(`SELECT count(*) FROM pg_proc WHERE proname IN ('writing_expression_gen_reserve','writing_expression_gen_finish',
      'writing_expression_admin_essay_status','writing_expression_admin_get_set','writing_expression_admin_usage','writing_expression_quota','writing_expression_usage_today')`) === "0"
      && one("SELECT count(*) FROM pg_class WHERE relname LIKE 'writing_expression_generation_log%'") === "0");
    check("回滾不影響既有教材", Number(one("SELECT count(*) FROM public.writing_expression_sets")) >= 2);
    pg.applyFile("supabase/migrations/create_writing_expression_3_generation.sql");
    pg.applyFile("supabase/migrations/create_writing_expression_3_generation.sql");
    check("可以重新套用、重複套用", one("SELECT count(*) FROM pg_class WHERE relname='writing_expression_generation_log'") === "1");
  } finally {
    if (process.env.KEEP_DB !== "1") pg.admin(`dropdb --if-exists ${DB}`);
  }
  console.log(fails === 0 ? "\n✅ 全部通過" : `\n❌ ${fails} 項未通過`);
  process.exit(fails === 0 ? 0 : 1);
}

main();
