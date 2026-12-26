/**
 * Writing Coach M1 —— staging 專用的教材產生工具（service role，命令列）
 *
 * 為什麼是命令列而不是 API：Vercel Hobby 方案最多 12 個 serverless 函式，api/ 已經滿了。
 * M1 只需要在 staging 展示「老師審核 → 學生學習 → 收藏」，不需要讓老師在網頁上按生成。
 *
 *   # 1) 虛構示範（不呼叫 AI、不花錢）：替測試學生建一篇虛構作文，落地一份虛構的 AI 輸出
 *   npx tsx scripts/writing-coach-staging.ts seed --student <測試學生 UUID>            # 只印計畫
 *   npx tsx scripts/writing-coach-staging.ts seed --student <測試學生 UUID> --execute  # 真的寫入
 *
 *   # 2) 用真的 DeepSeek 替 staging 上的一篇作文產生（付費；需要明確同意）
 *   WRITING_COACH_GENERATE_APPROVED=yes DEEPSEEK_API_KEY=... \
 *     npx tsx scripts/writing-coach-staging.ts generate --essay <作文 UUID> --execute
 *
 * 需要的環境變數：SUPABASE_URL（或 VITE_SUPABASE_URL）、SUPABASE_SERVICE_ROLE_KEY
 *
 * 🛑 只允許 gsat-staging（網址必須含 staging 的 project ref）。指向其他專案一律拒絕——
 *    production migration 還沒有經過同意，這支腳本也不可以寫入 production。
 * 🛑 不印出任何金鑰。不傳送 LINE。不碰既有作文批改的資料表。
 */
import { createClient } from "@supabase/supabase-js";
import { isExprOk, validateExpressionUpgrade } from "../api/_lib/expressionContract.js";
import { EXPRESSION_PROMPT_VERSION } from "../api/_lib/expressionPrompts.js";
import { generateExpressionUpgrade, MemoryExpressionCache } from "../api/_lib/expressionUpgrade.js";
import { MOCK_ESSAY, MOCK_EXPRESSION_OUTPUT } from "../src/lib/ai-teaching/mockExpressionData";

/** gsat-staging 的 project ref（見 docs/STAGING.md）。只允許這一個 */
export const STAGING_PROJECT_REF = "cwymrzcovgobfqxtithn";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function arg(name: string): string | null {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] ?? null : null;
}
const has = (flag: string) => process.argv.includes(`--${flag}`);
const die = (msg: string, code = 1): never => { console.error(`❌ ${msg}`); process.exit(code); };

/** 網址必須是 https://<staging ref>.supabase.co */
export function assertStagingUrl(url: string | undefined): string {
  if (!url) return die("缺少 SUPABASE_URL（或 VITE_SUPABASE_URL）");
  let host: string;
  try { host = new URL(url).host; } catch { return die("SUPABASE_URL 不是合法網址"); }
  if (host !== `${STAGING_PROJECT_REF}.supabase.co`) {
    return die(`只允許 gsat-staging（${STAGING_PROJECT_REF}）。目前指向 ${host}，已拒絕。`, 3);
  }
  return url;
}

async function main() {
  const cmd = process.argv[2];
  if (cmd !== "seed" && cmd !== "generate") {
    die("用法：writing-coach-staging.ts seed --student <UUID> [--execute] | generate --essay <UUID> [--execute]", 2);
  }
  const url = assertStagingUrl(process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL);
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? die("缺少 SUPABASE_SERVICE_ROLE_KEY");
  const execute = has("execute");
  const db = createClient(url, key, { auth: { persistSession: false } });

  if (cmd === "seed") {
    const student = arg("student");
    if (!student || !UUID.test(student)) die("seed 需要 --student <測試學生 UUID>");
    const v = validateExpressionUpgrade(MOCK_EXPRESSION_OUTPUT, MOCK_ESSAY.content);
    if (!isExprOk(v)) die("虛構輸出沒有通過驗證（程式錯誤）");
    console.log(`計畫：替學生 ${student.slice(0, 8)}… 建立虛構作文「${MOCK_ESSAY.title}」並落地虛構教材（不呼叫 AI）`);
    if (!execute) { console.log("（只印計畫。加上 --execute 才會寫入 staging）"); return; }

    const { data: essay, error: e1 } = await db.from("writing_submissions")
      .insert({ student_id: student, title: `${MOCK_ESSAY.title}（寫作教練示範）`, essay_topic: MOCK_ESSAY.topic, status: "SUBMITTED", submitted_at: new Date().toISOString() })
      .select("id").single();
    if (e1 || !essay) die(`建立作文失敗：${e1?.message}`);
    const { data: text, error: e2 } = await db.from("writing_texts")
      .insert({ essay_id: essay!.id, content: MOCK_ESSAY.content, provenance: "TYPED" }).select("id").single();
    if (e2 || !text) die(`建立作文內容失敗：${e2?.message}`);

    const { data, error } = await db.rpc("writing_expression_record_generation", {
      p_payload: {
        essay_id: essay!.id, text_id: text!.id, created_by: null,
        provenance: {
          provider: "deepseek", model: "（虛構示範，未呼叫 AI）", prompt_version: `${MOCK_EXPRESSION_OUTPUT.schema_version}-seed`,
          schema_version: MOCK_EXPRESSION_OUTPUT.schema_version, input_hash: "0".repeat(48) + Date.now().toString(16).padStart(16, "0"),
          generated_at: new Date().toISOString(), attempts: 1,
        },
        output: MOCK_EXPRESSION_OUTPUT, flags: v.flags,
      },
    });
    if (error) die(`落地教材失敗：${error.message}`);
    console.log(`✅ 已建立：essay_id=${essay!.id}  set_id=${(data as { set_id: string }).set_id}`);
    console.log(`   老師審核：/admin/writing-coach/${essay!.id}`);
    return;
  }

  // generate：付費呼叫
  const essayId = arg("essay");
  if (!essayId || !UUID.test(essayId)) die("generate 需要 --essay <作文 UUID>");
  if (process.env.WRITING_COACH_GENERATE_APPROVED !== "yes") {
    die("generate 會呼叫付費的 DeepSeek API。需要網站擁有者明確同意後，設定 WRITING_COACH_GENERATE_APPROVED=yes 再執行。", 2);
  }
  const apiKey = process.env.DEEPSEEK_API_KEY ?? die("缺少 DEEPSEEK_API_KEY");
  const { data: sub, error: e1 } = await db.from("writing_submissions").select("id, student_id, title, essay_topic").eq("id", essayId).single();
  if (e1 || !sub) die(`找不到作文：${e1?.message}`);
  const { data: text, error: e2 } = await db.from("writing_texts").select("id, content").eq("essay_id", essayId)
    .order("created_at", { ascending: false }).limit(1).single();
  if (e2 || !text) die(`找不到作文內容：${e2?.message}`);
  console.log(`計畫：用 prompt ${EXPRESSION_PROMPT_VERSION} 替作文 ${essayId.slice(0, 8)}… 產生教材（最多 2 次呼叫）`);
  if (!execute) { console.log("（只印計畫。加上 --execute 才會呼叫 API 並寫入 staging）"); return; }

  const r = await generateExpressionUpgrade({
    essay: { title: sub!.title, topic: sub!.essay_topic, content: text!.content, knownErrorQuotes: [], levelHint: null },
    ids: { essayId, studentId: sub!.student_id, textId: text!.id },
    cache: new MemoryExpressionCache(),
    apiKey,
  });
  if (r.status !== "OK") die(`生成失敗（${r.reason}）：${r.detail}`);
  const ok = r as Extract<typeof r, { status: "OK" }>;
  const { data, error } = await db.rpc("writing_expression_record_generation", {
    p_payload: { essay_id: essayId, text_id: text!.id, created_by: null, provenance: ok.provenance, output: ok.output, flags: ok.flags },
  });
  if (error) die(`落地教材失敗：${error.message}`);
  console.log(`✅ ${(data as { deduped: boolean }).deduped ? "已存在相同輸入的教材" : "已建立"}：set_id=${(data as { set_id: string }).set_id}（嘗試 ${ok.provenance.attempts} 次）`);
}

// 被測試 import 時不執行
if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => die(e instanceof Error ? e.message : String(e)));
}
