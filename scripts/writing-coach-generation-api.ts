/**
 * 寫作教練 M2 —— 「產生進階表達」伺服器流程的測試（本機臨時 PostgreSQL＋假的模型，不呼叫 DeepSeek）
 *
 *   npx tsx scripts/writing-coach-generation-api.ts
 *
 * 跑的是正式的 runExpressionGeneration()，資料庫是套用了 migration 1–3 的本機 PostgreSQL。
 * Supabase client 換成一個把 rpc()／from() 轉成 SQL 的小轉接器（老師身分或 service_role），
 * 模型換成回傳「已保存的真實 DeepSeek 輸出」的假函式。
 *
 * 驗證：第一次就成功、第一次沒過 → 第二次修正成功、兩次都沒過、可重試的模型錯誤、
 *       已有教材不能重複產生、重新產生建立新草稿且不動已發布版本、學生身分被拒絕、
 *       非 GSAT（沒有開關）被拒絕、去識別化（送給模型的內容沒有 email／電話／姓名）、
 *       錯誤原文有帶給模型、失敗後不會鎖住作文。
 */
import { jlit, lit, makePg } from "./lib/localPg";
import { savedPayloads } from "./lib/savedExpressionPayload";
import { runExpressionGeneration, type GenModelCaller } from "../api/_lib/expressionGeneration";
import { redactText } from "../api/_lib/expressionPrivacy";
import { DeepSeekError, type DeepSeekMessage } from "../api/_lib/deepseek";
import type { SupabaseClient } from "@supabase/supabase-js";

const DB = process.env.DB ?? `wc_genapi_${process.pid}`;
const pg = makePg(DB);
const { psql, one, as } = pg;
const payload = savedPayloads().find((p) => p.body)!;

let fails = 0;
function check(name: string, pass: boolean, detail?: unknown) {
  if (!pass) fails += 1;
  console.log(`  ${pass ? "✓" : "✗"} ${name}${!pass && detail !== undefined ? `：${JSON.stringify(detail).slice(0, 300)}` : ""}`);
}

const TEACHER = "00000000-0000-4000-8000-0000000000a1";
const STUDENT = "00000000-0000-4000-8000-0000000000b1";
type Who = { role: "authenticated" | "service_role"; uid?: string; admin?: boolean };
const T: Who = { role: "authenticated", uid: TEACHER, admin: true };
const S: Who = { role: "authenticated", uid: STUDENT };
const SVC: Who = { role: "service_role" };

/** 把 supabase-js 用到的那一小部分轉成 SQL */
function fakeClient(who: Who): SupabaseClient {
  const rpc = async (fn: string, args: Record<string, unknown>) => {
    const parts = Object.entries(args).map(([k, v]) => `${k} => ${v === null || v === undefined ? "NULL" : typeof v === "object" ? jlit(v) : lit(String(v))}`);
    const r = as(who, `to_jsonb(public.${fn}(${parts.join(", ")}))`);
    if (!r.ok) return { data: null, error: { message: r.err, code: /權限|管理員|42501/.test(r.err) ? "42501" : "P0001" } };
    return { data: r.value, error: null };
  };
  const from = (table: string) => {
    let cols = "*"; const where: string[] = []; let order = ""; let limit = "";
    const b = {
      select(c: string) { cols = c; return b; },
      eq(c: string, v: string) { where.push(`${c} = ${lit(v)}`); return b; },
      order(c: string, o: { ascending: boolean }) { order = ` ORDER BY ${c} ${o.ascending ? "ASC" : "DESC"}`; return b; },
      limit(n: number) { limit = ` LIMIT ${n}`; return b; },
      run(single: boolean) {
        const sql = `SELECT coalesce(jsonb_agg(to_jsonb(q)), '[]'::jsonb) FROM (SELECT ${cols} FROM public.${table}${where.length ? ` WHERE ${where.join(" AND ")}` : ""}${order}${limit}) q`;
        const r = as(SVC, sql);
        if (!r.ok) return { data: null, error: { message: r.err } };
        const rows = r.value as unknown[];
        return { data: single ? rows[0] ?? null : rows, error: null };
      },
      async maybeSingle() { return b.run(true); },
      then(res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) { return Promise.resolve(b.run(false)).then(res, rej); },
    };
    return b;
  };
  const auth = { admin: { getUserById: async (id: string) => {
    const meta = one(`SELECT coalesce(raw_user_meta_data, '{}'::jsonb)::text FROM auth.users WHERE id = '${id}'`);
    return { data: { user: { id, user_metadata: JSON.parse(meta || "{}") } }, error: null };
  } } };
  return { rpc, from, auth } as unknown as SupabaseClient;
}

const output = payload.body!.output;
let sent: DeepSeekMessage[][] = [];
const modelOk: GenModelCaller = async (m, tel) => { sent.push(m); tel.promptTokens = 3000; tel.completionTokens = 7000; return structuredClone(output); };
const modelBadThenOk = (): GenModelCaller => { let n = 0; return async (m, tel) => { sent.push(m); n += 1; tel.promptTokens = 10; tel.completionTokens = 20; return n === 1 ? { items: [] } : structuredClone(output); }; };
const modelBad: GenModelCaller = async (m) => { sent.push(m); return { items: [] }; };
const model503: GenModelCaller = async (m) => { sent.push(m); throw new DeepSeekError("DeepSeek 回應 503", true, "HTTP_ERROR"); };
const ENV = { VITE_FEATURE_WRITING_COACH: "on" };

function essay(title: string, content = payload.essay.content) {
  const e = one(`INSERT INTO public.writing_submissions (student_id, title, essay_topic, status, submitted_at)
    VALUES ('${STUDENT}', ${lit(title)}, ${lit(payload.essay.topic)}, 'SUBMITTED', now()) RETURNING id`);
  one(`INSERT INTO public.writing_texts (essay_id, content, provenance) VALUES ('${e}', ${lit(content)}, 'TYPED') RETURNING id`);
  return e;
}
const run = (essayId: string, body: Record<string, unknown>, model: GenModelCaller, who = T, env: Record<string, string | undefined> = ENV) =>
  runExpressionGeneration({ admin: fakeClient(SVC), caller: fakeClient(who), essayId, userId: who.uid!, apiKey: "test", body, model, env });
const job = (e: string) => as(T, `public.writing_expression_admin_essay_status('${e}')`).value as { sets: { set_id: string; status: string }[]; job: { status: string; calls: number; error: string } | null; usage_today: { calls: number } };

async function main() {
  console.log(`本機資料庫：${DB}`);
  pg.admin(`dropdb --if-exists ${DB}`);
  pg.admin(`createdb ${DB}`);
  try {
    pg.applyFile("tests/sql/_writing_local_harness.sql");
    psql(`CREATE TABLE IF NOT EXISTS public.user_profiles (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE, display_name text, product text NOT NULL DEFAULT 'gsat');
          CREATE TABLE IF NOT EXISTS public.writing_error_findings (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), essay_id uuid, finding_index int, quote text);`);
    for (const f of ["create_learn_classes_tasks", "create_learn_feature_access", "fix_class_membership_left_at", "create_writing_submissions", "create_writing_texts",
      "create_writing_expression_1_tables", "create_writing_expression_2_rpcs", "create_writing_expression_3_generation"]) pg.applyFile(`supabase/migrations/${f}.sql`);
    psql(`ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS raw_user_meta_data jsonb;
          INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES ('${TEACHER}', 'teacher@gen.test', NULL),
            ('${STUDENT}', 'student@gen.test', '{"full_name": "Chen Wei-Ting"}');
          INSERT INTO public.user_profiles (user_id, display_name) VALUES ('${STUDENT}', '陳薇婷');`);

    console.log("\n■ 拒絕");
    const e1 = essay("E1");
    let [st, body] = await run(e1, {}, modelOk, T, {});
    check("沒有開關（TOEIC／KIDS）→ 403，沒有呼叫模型", st === 403 && sent.length === 0, body);
    [st, body] = await run(e1, {}, modelOk, S);
    check("學生身分 → 403（資料庫 is_admin 擋下），沒有呼叫模型", st === 403 && sent.length === 0, body);
    [st, body] = await run(e1, { jobId: "abc" }, modelOk);
    check("jobId 格式錯誤 → 400", st === 400, body);

    console.log("\n■ 第一次就成功");
    sent = [];
    [st, body] = await run(e1, {}, modelOk);
    const ok1 = body as { status: string; set_id: string; attempts: number };
    check("SUCCEEDED、1 次呼叫", st === 200 && ok1.status === "SUCCEEDED" && ok1.attempts === 1 && sent.length === 1, body);
    let j = job(e1);
    check("落地成一份草稿、工作 SUCCEEDED、token 記錄", j.sets.length === 1 && j.sets[0].status === "DRAFT" && j.job?.status === "SUCCEEDED"
      && one(`SELECT prompt_tokens || '/' || completion_tokens FROM public.writing_expression_generation_log WHERE essay_id='${e1}'`) === "3000/7000", j);
    check("教材記錄 created_by＝老師、prompt 版本＝已驗收的 v3", one(`SELECT created_by || ' ' || prompt_version FROM public.writing_expression_sets WHERE id='${ok1.set_id}'`)
      .startsWith(TEACHER + " expr-v2-"));
    sent = [];
    [st, body] = await run(e1, {}, modelOk);
    check("已有教材再按 → 409 EXISTS，沒有呼叫模型", st === 409 && (body as { code: string }).code === "EXISTS" && sent.length === 0, body);

    console.log("\n■ 重新產生：不覆蓋已發布的版本");
    psql(`UPDATE public.writing_expression_sets SET status='PUBLISHED', published_at=now() WHERE id='${ok1.set_id}'`);
    psql(`UPDATE public.writing_expression_variants v SET rewrite_en = rewrite_en || ' (teacher edit)' FROM public.writing_expression_items it
          WHERE it.id = v.item_id AND it.set_id = '${ok1.set_id}' AND v.position = 0`);
    const fp = () => one(`SELECT md5(string_agg(v.rewrite_en, '|' ORDER BY v.id)) FROM public.writing_expression_variants v
          JOIN public.writing_expression_items it ON it.id = v.item_id WHERE it.set_id = '${ok1.set_id}'`);
    const before = fp();
    [st, body] = await run(e1, { regenerate: true }, modelOk);
    const ok2 = body as { status: string; set_id: string };
    check("REGENERATE → 新的一份草稿（同樣的模型輸出也不會讀回舊版本）", st === 200 && ok2.status === "SUCCEEDED" && ok2.set_id !== ok1.set_id, body);
    check("已發布的舊版本仍然 PUBLISHED，老師的修改一字未動", fp() === before && one(`SELECT status FROM public.writing_expression_sets WHERE id='${ok1.set_id}'`) === "PUBLISHED");
    [st, body] = await run(e1, { regenerate: true }, modelOk);
    check("同一篇今天第 3 次 → 429 QUOTA_PER_ESSAY", st === 429 && (body as { code: string }).code === "QUOTA_PER_ESSAY", body);

    console.log("\n■ 第一次沒通過 → 第二次修正");
    const e2 = essay("E2");
    sent = [];
    const m = modelBadThenOk();
    [st, body] = await run(e2, {}, m);
    const nr = body as { status: string; job_id: string };
    check("第一次 → NEEDS_RETRY（附 job_id）", st === 200 && nr.status === "NEEDS_RETRY" && !!nr.job_id, body);
    [st, body] = await run(e2, {}, m);
    check("沒有帶 jobId 的新請求 → 409 IN_PROGRESS", st === 409 && (body as { code: string }).code === "IN_PROGRESS", body);
    [st, body] = await run(e2, { jobId: nr.job_id }, m);
    check("第二次（帶 jobId）→ SUCCEEDED、attempts 2", st === 200 && (body as { status: string; attempts: number }).status === "SUCCEEDED" && (body as { attempts: number }).attempts === 2, body);
    const repair = sent[sent.length - 1];
    check("第二次帶著上一次的輸出與缺漏清單（修正，而不是從零開始）", repair.length === sent[0].length + 2
      && repair[repair.length - 2].role === "assistant" && /沒有通過驗證/.test(String(repair[repair.length - 1].content)));
    check("token 兩次累加", one(`SELECT prompt_tokens || '/' || completion_tokens FROM public.writing_expression_generation_log WHERE id='${nr.job_id}'`) === "20/40");

    console.log("\n■ 兩次都沒過／模型錯誤");
    const e3 = essay("E3");
    [st, body] = await run(e3, {}, modelBad);
    const nr3 = body as { job_id: string };
    [st, body] = await run(e3, { jobId: nr3.job_id }, modelBad);
    check("兩次都沒過 → FAILED，訊息清楚", st === 422 && (body as { status: string }).status === "FAILED", body);
    j = job(e3);
    check("工作 FAILED、沒有建立教材、作文沒有被鎖住（狀態不是進行中）", j.job?.status === "FAILED" && j.sets.length === 0, j);
    const e4 = essay("E4");
    [st, body] = await run(e4, {}, model503);
    check("可重試的模型錯誤 → NEEDS_RETRY", (body as { status: string }).status === "NEEDS_RETRY", body);
    [st, body] = await run(e4, { jobId: (body as { job_id: string }).job_id }, model503);
    check("第二次仍然錯誤 → 502 FAILED", st === 502 && (body as { status: string }).status === "FAILED", body);

    console.log("\n■ 去識別化與錯誤原文");
    const quote = payload.essay.content.split(/(?<=[.!?])\s+/)[1];
    const pii = `${payload.essay.content} My name is Chen Wei-Ting (陳薇婷). Email me at amy.chen@example.com or call 0912-345-678.`;
    const e5 = essay("E5 by Chen Wei-Ting", pii);
    psql(`INSERT INTO public.writing_error_findings (essay_id, finding_index, quote) VALUES ('${e5}', 0, ${lit(quote)}), ('${e5}', 1, 'not in essay at all')`);
    sent = [];
    [st, body] = await run(e5, {}, modelOk);
    const all = JSON.stringify(sent[0]);
    check("送出的內容沒有 email、電話、學生姓名", !/amy\.chen@example\.com|0912-345-678|Chen Wei-Ting|陳薇婷/.test(all), all.slice(-400));
    check("改成佔位字", /\[email\]/.test(all) && /\[電話\]/.test(all) && /\[姓名\]/.test(all));
    check("送出的內容沒有學生 id／email／作文 id", !all.includes(STUDENT) && !all.includes("student@gen.test") && !all.includes(e5));
    check("既有批改的錯誤原文有帶給模型；不在作文裡的不帶", all.includes(quote.slice(0, 30)) && !all.includes("not in essay at all"));
    check("回應報告遮掉幾處", (body as { redactions: number }).redactions >= 4, body);
    check("redactText 不誤傷一般單字（Max 規則）", redactText("I tried my max effort.", ["Max"]).text === "I tried my max effort.");

    console.log("\n■ 用量");
    const usage = as(T, "public.writing_expression_admin_usage(14)").value as { today: { calls: number; essays: number }; recent: unknown[] };
    // E1 2 次、E2 2 次、E3 2 次、E4 2 次、E5 1 次
    check("今日用量 9 次、5 篇", usage.today.calls === 9 && usage.today.essays === 5, usage.today);
  } finally {
    if (process.env.KEEP_DB !== "1") pg.admin(`dropdb --if-exists ${DB}`);
  }
  console.log(fails === 0 ? "\n✅ 全部通過" : `\n❌ ${fails} 項未通過`);
  process.exit(fails === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });
