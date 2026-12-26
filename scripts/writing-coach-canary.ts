/**
 * 寫作教練 —— 正式站白名單驗收用的匯入工具（service role，命令列）
 *
 * 🛑 這支腳本會寫入【正式資料庫】。必須同時滿足才會寫入：
 *    1. 網站擁有者已批准（環境變數 WRITING_COACH_PRODUCTION_APPROVED=yes）
 *    2. 加上 --execute（沒有就只印計畫，不連線寫入）
 *    3. --confirm-project 等於正式專案代號，而且 SUPABASE_URL 指向同一個專案
 *    4. --confirm-email 等於目標測試帳號的 email（防止打錯 UUID 寫到真實學生）
 *
 * 用法：
 *   # A) 匯入已保存的虛構作文教材到「測試帳號」（不呼叫 AI、不花錢）
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... WRITING_COACH_PRODUCTION_APPROVED=yes \
 *     npx tsx scripts/writing-coach-canary.ts import-saved \
 *       --student <測試帳號 UUID> --confirm-email <測試帳號 email> --confirm-project ytzspnjmkvrkbztnaomm \
 *       [--ids hw01,hm02,hs01] [--execute]
 *
 *   # B) 替一篇真實作文產生教材（付費 DeepSeek，最多 2 次呼叫；需要另外批准）
 *   ... WRITING_COACH_GENERATE_APPROVED=yes DEEPSEEK_API_KEY=... \
 *     npx tsx scripts/writing-coach-canary.ts generate --essay <作文 UUID> --confirm-project ytzspnjmkvrkbztnaomm [--execute]
 *
 * 匯入的虛構作文狀態為 DRAFT（草稿）：不會進入既有作文批改的待批改佇列與提醒，
 * 只有該測試帳號自己看得到。標題前面加上「【寫作教練驗收】」。
 *
 * 🛑 不印出任何金鑰。不傳送 LINE。不碰 writing_analyses 等既有批改資料表。
 */
import { createClient } from "@supabase/supabase-js";
import { savedPayloads } from "./lib/savedExpressionPayload";
import { EXPRESSION_PROMPT_VERSION } from "../api/_lib/expressionPrompts.js";
import { generateExpressionUpgrade, MemoryExpressionCache } from "../api/_lib/expressionUpgrade.js";

/** 正式站的 Supabase project ref（nonstopjazz's Project）。只允許這一個 */
export const PRODUCTION_PROJECT_REF = "ytzspnjmkvrkbztnaomm";
export const TITLE_PREFIX = "【寫作教練驗收】";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const arg = (name: string): string | null => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] ?? null : null; };
const has = (flag: string) => process.argv.includes(`--${flag}`);
const die = (msg: string, code = 1): never => { console.error(`❌ ${msg}`); process.exit(code); };
const mask = (email: string) => email.replace(/^(.).*(@.*)$/, "$1***$2");

export function assertProductionTarget(url: string | undefined, confirm: string | null): string {
  if (confirm !== PRODUCTION_PROJECT_REF) return die(`需要 --confirm-project ${PRODUCTION_PROJECT_REF}（確認你知道這是正式資料庫）`, 3);
  if (!url) return die("缺少 SUPABASE_URL（或 VITE_SUPABASE_URL）");
  let host: string;
  try { host = new URL(url).host; } catch { return die("SUPABASE_URL 不是合法網址"); }
  if (host !== `${PRODUCTION_PROJECT_REF}.supabase.co`) return die(`SUPABASE_URL 指向 ${host}，不是 ${PRODUCTION_PROJECT_REF}，已拒絕。`, 3);
  return url;
}

async function main() {
  const cmd = process.argv[2];
  if (cmd !== "import-saved" && cmd !== "generate") die("用法：writing-coach-canary.ts import-saved … | generate …（見檔案開頭說明）", 2);
  const execute = has("execute");
  const url = assertProductionTarget(process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL, arg("confirm-project"));
  if (execute && process.env.WRITING_COACH_PRODUCTION_APPROVED !== "yes") {
    die("寫入正式資料庫需要網站擁有者批准：設定 WRITING_COACH_PRODUCTION_APPROVED=yes 後再執行。", 2);
  }
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? die("缺少 SUPABASE_SERVICE_ROLE_KEY");
  const db = createClient(url, key, { auth: { persistSession: false } });

  if (cmd === "import-saved") {
    const student = arg("student");
    if (!student || !UUID.test(student)) die("需要 --student <測試帳號 UUID>");
    const confirmEmail = arg("confirm-email") ?? die("需要 --confirm-email <測試帳號 email>");
    const { data: u, error: ue } = await db.auth.admin.getUserById(student!);
    if (ue || !u?.user) die(`找不到這個帳號：${ue?.message ?? ""}`);
    if ((u!.user.email ?? "").toLowerCase() !== confirmEmail.toLowerCase()) die("--confirm-email 與這個 UUID 的 email 不符，已停止（防止寫到別人的帳號）", 3);
    const { data: grant } = await db.from("learn_feature_access").select("id").eq("feature", "writing_coach").eq("student_id", student!).maybeSingle();

    const wanted = (arg("ids") ?? "").split(",").map((x) => x.trim()).filter(Boolean);
    const all = savedPayloads().filter((p) => p.body && (wanted.length === 0 || wanted.includes(p.id)));
    if (all.length === 0) die("沒有可以匯入的作文（檢查 --ids）");
    if (all.length > 15) die("一次最多 15 篇");
    console.log(`計畫：替測試帳號 ${mask(u!.user.email ?? "")}（${student!.slice(0, 8)}…）建立 ${all.length} 篇虛構作文（DRAFT）並落地已保存的教材草稿`);
    console.log(`      ${all.map((p) => p.id).join(", ")} ｜ 不呼叫 AI、不花錢`);
    if (!grant) console.log("⚠️  這個帳號還沒有 writing_coach 授權：學生頁會顯示「還沒有對你開放」。老師頁不受影響。");
    if (!execute) { console.log("（只印計畫。加上 --execute 才會寫入正式資料庫）"); return; }

    for (const p of all) {
      const { data: essay, error: e1 } = await db.from("writing_submissions")
        .insert({ student_id: student, title: `${TITLE_PREFIX}${p.essay.title}`, essay_topic: p.essay.topic, status: "DRAFT", submission_type: "text" })
        .select("id").single();
      if (e1 || !essay) die(`${p.id} 建立作文失敗：${e1?.message}`);
      const { data: text, error: e2 } = await db.from("writing_texts").insert({ essay_id: essay!.id, content: p.essay.content, provenance: "TYPED" }).select("id").single();
      if (e2 || !text) die(`${p.id} 建立作文內容失敗：${e2?.message}`);
      const { data, error } = await db.rpc("writing_expression_record_generation", {
        p_payload: { essay_id: essay!.id, text_id: text!.id, created_by: null, ...p.body! },
      });
      if (error) die(`${p.id} 落地教材失敗：${error.message}`);
      console.log(`✅ ${p.id}：essay_id=${essay!.id}  set_id=${(data as { set_id: string }).set_id}`);
    }
    console.log("老師審核：/admin/writing-coach");
    return;
  }

  // generate：付費呼叫
  const essayId = arg("essay");
  if (!essayId || !UUID.test(essayId)) die("generate 需要 --essay <作文 UUID>");
  if (execute && process.env.WRITING_COACH_GENERATE_APPROVED !== "yes") {
    die("generate 會呼叫付費的 DeepSeek API。需要網站擁有者另外批准（WRITING_COACH_GENERATE_APPROVED=yes）。", 2);
  }
  const { data: sub, error: e1 } = await db.from("writing_submissions").select("id, student_id, title, essay_topic, status").eq("id", essayId!).single();
  if (e1 || !sub) die(`找不到作文：${e1?.message}`);
  const { data: text, error: e2 } = await db.from("writing_texts").select("id, content").eq("essay_id", essayId!)
    .order("created_at", { ascending: false }).limit(1).single();
  if (e2 || !text) die(`找不到作文內容：${e2?.message}`);
  console.log(`計畫：用 prompt ${EXPRESSION_PROMPT_VERSION} 替作文 ${essayId!.slice(0, 8)}…（${sub!.status}，${text!.content.length} 字元）產生教材，最多 2 次 DeepSeek 呼叫`);
  if (!execute) { console.log("（只印計畫。加上 --execute 才會呼叫 API 並寫入正式資料庫）"); return; }
  const apiKey = process.env.DEEPSEEK_API_KEY ?? die("缺少 DEEPSEEK_API_KEY");
  const r = await generateExpressionUpgrade({
    essay: { title: sub!.title, topic: sub!.essay_topic, content: text!.content, knownErrorQuotes: [], levelHint: null },
    ids: { essayId: essayId!, studentId: sub!.student_id, textId: text!.id },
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

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => die(e instanceof Error ? e.message : String(e)));
}
