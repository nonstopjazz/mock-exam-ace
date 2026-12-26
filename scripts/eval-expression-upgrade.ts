/**
 * 進階表達法：真模型評估（會呼叫付費的 DeepSeek API）
 *
 *   DEEPSEEK_API_KEY=... npx tsx scripts/eval-expression-upgrade.ts [輸出資料夾] [--only=w01,m02] [--concurrency=3]
 *
 * 用的是 scripts/eval/expression-essays.ts 的 15 篇虛構作文，走正式的 generateExpressionUpgrade
 * 流程（同一個 prompt、同一個驗證器、同樣最多 2 次嘗試），只是把模型呼叫包一層來記錄：
 *   • 每次嘗試的 token、時間、驗證結果（第一次就過的比例）
 *   • 最後輸出的類型／程度分布、quality flags、疑似機械改寫
 * 結果寫成 results.json（完整輸出，給人工檢查）與 summary.md。
 *
 * 成本：本程式不寫死價格。要估算就設定
 *   EVAL_PRICE_IN_PER_M、EVAL_PRICE_OUT_PER_M（每百萬 token 的價格，以官方定價頁為準）
 */
import { createHash } from "node:crypto";
import { execSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callDeepSeek, DEFAULT_MODEL, type AttemptRecord } from "../api/_lib/deepseek";
import {
  minItemsForEssay, tokens, validateExpressionUpgrade, isExprOk,
  UPGRADE_TYPES, PROFICIENCY_LEVELS, type ExpressionUpgradeOutput, type ExprIssue,
} from "../api/_lib/expressionContract";
import { EXPRESSION_PROMPT_VERSION } from "../api/_lib/expressionPrompts";
import { MOCK_EXPRESSION_OUTPUT } from "../src/lib/ai-teaching/mockExpressionData";
import { EXPRESSION_CALL_OPTIONS, generateExpressionUpgrade, MemoryExpressionCache, type ModelCaller } from "../api/_lib/expressionUpgrade";
import { EVAL_ESSAYS, type EvalEssay } from "./eval/expression-essays";
import { HOLDOUT_ESSAYS } from "./eval/expression-essays-holdout";

const MOCK = process.argv.includes("--mock"); // 不連網路：每次都回傳示範資料，用來檢查整條流程
const apiKey = MOCK ? "mock" : process.env.DEEPSEEK_API_KEY;
if (!apiKey) {
  console.error("需要 DEEPSEEK_API_KEY");
  process.exit(2);
}
// 雲端環境的 API 金鑰由 HTTPS proxy 注入；Node 內建 fetch 預設不走 proxy，會直接連線而得到 401。
// 發出任何呼叫前先擋下（2026-12-26 保留組測試曾因此浪費 30 次未計費的 401 請求）
if (!MOCK && (process.env.HTTPS_PROXY || process.env.https_proxy) && process.env.NODE_USE_ENV_PROXY !== "1") {
  console.error("偵測到 HTTPS proxy，但 Node 不會使用它（金鑰不會被注入）。請加上 NODE_USE_ENV_PROXY=1 再執行。");
  process.exit(2);
}
const args = process.argv.slice(2);
// mock 預設寫到暫存資料夾，不會蓋到 docs/ 底下的正式結果
const outDir = args.find((a) => !a.startsWith("--"))
  ?? (MOCK ? join(tmpdir(), "expr-eval-mock") : `docs/ai-teaching/eval/${new Date().toISOString().slice(0, 10)}`);
// 已存在的結果檔一律不覆寫（正式數據要保留）；真的要覆寫必須明確加 --overwrite。在發出任何呼叫前就檢查
if (existsSync(join(outDir, "results.json")) && !process.argv.includes("--overwrite")) {
  console.error(`${outDir}/results.json 已存在，為保護既有數據不覆寫。請指定新的資料夾，或加 --overwrite`);
  process.exit(2);
}
const only = args.find((a) => a.startsWith("--only="))?.slice(7).split(",");
const concurrency = Number(args.find((a) => a.startsWith("--concurrency="))?.slice(14) ?? 3);
/** 作文組：original＝第一組（驗證器據此調整過），holdout＝保留組（正式驗證用） */
const essaySet = args.find((a) => a.startsWith("--set="))?.slice(6) ?? "original";
const ESSAY_SETS: Record<string, { file: string; essays: EvalEssay[] }> = {
  original: { file: "scripts/eval/expression-essays.ts", essays: EVAL_ESSAYS },
  holdout: { file: "scripts/eval/expression-essays-holdout.ts", essays: HOLDOUT_ESSAYS },
};
if (!ESSAY_SETS[essaySet]) { console.error(`未知的作文組 ${essaySet}（original／holdout）`); process.exit(2); }
const pool0 = ESSAY_SETS[essaySet].essays;
const essays = only ? pool0.filter((e) => only.includes(e.id)) : pool0;
/** 本次核准的付費呼叫上限；到了就不再發出任何呼叫 */
const maxCalls = Number(args.find((a) => a.startsWith("--max-calls="))?.slice(12) ?? 30);
let callsMade = 0;

// ── 測試控制：固定並記錄 prompt、模型、參數、驗證器版本 ──
const ROOT = new URL("..", import.meta.url).pathname;
const VALIDATOR_FILES = ["api/_lib/expressionContract.ts", "api/_lib/expressionChecks.ts", "api/_lib/expressionTokens.ts", "api/_lib/expressionPatternMatch.ts"];
const PROMPT_FILES = ["api/_lib/expressionPrompts.ts", "api/_lib/expressionUpgrade.ts"];
const fileHash = (files: string[]) => {
  const h = createHash("sha256");
  for (const f of files) h.update(f).update(readFileSync(ROOT + f));
  return h.digest("hex").slice(0, 12);
};
const git = (cmd: string) => { try { return execSync(`git ${cmd}`, { cwd: ROOT }).toString().trim(); } catch { return "unknown"; } };
const dirty = git(`status --porcelain -- ${[...VALIDATOR_FILES, ...PROMPT_FILES, "api/_lib/deepseek.ts", ESSAY_SETS[essaySet].file].join(" ")}`);
if (dirty && dirty !== "unknown" && !MOCK) {
  console.error("prompt／驗證器／呼叫程式有未提交的修改；正式測試必須在已提交的版本上執行：\n" + dirty);
  process.exit(2);
}
const CONTROLS = {
  prompt_version: EXPRESSION_PROMPT_VERSION,
  prompt_files_hash: fileHash(PROMPT_FILES),
  validator_files_hash: fileHash(VALIDATOR_FILES),
  model_requested: DEFAULT_MODEL,
  call_options: EXPRESSION_CALL_OPTIONS,
  essay_set: essaySet,
  essay_set_hash: fileHash([ESSAY_SETS[essaySet].file]),
  max_attempts_per_essay: 2,
  max_calls: maxCalls,
  git_commit: git("rev-parse HEAD"),
  mock: MOCK,
};

interface AttemptLog {
  attempt: number;
  latencyMs: number;
  promptTokens?: number;
  completionTokens?: number;
  valid: boolean | null; // null = 模型呼叫失敗
  issueKinds: string[];
  /** 每一次嘗試的模型原始輸出（通過或沒通過都保留） */
  raw?: unknown;
  servedModel?: string;
  systemFingerprint?: string;
  issues?: ExprIssue[];
  error?: string;
}

interface EssayResult {
  id: string;
  band: EvalEssay["band"];
  title: string;
  status: "OK" | "FAILED";
  failReason?: string;
  attempts: AttemptLog[];
  finalIssues?: ExprIssue[];
  output?: ExpressionUpgradeOutput;
  flags?: unknown[];
  stats?: ReturnType<typeof outputStats>;
}

/** 輸出統計：給人看的指標，不是驗證規則 */
function outputStats(o: ExpressionUpgradeOutput, essay: string) {
  const variants = o.items.flatMap((it) => it.variants.map((v) => ({ ...v, source: it.source_quote })));
  const byType = Object.fromEntries(UPGRADE_TYPES.map((t) => [t, variants.filter((v) => v.upgrade_type === t).length]));
  const byLevel = Object.fromEntries(PROFICIENCY_LEVELS.map((l) => [l, variants.filter((v) => v.level === l).length]));
  // 疑似機械：改寫與原句的 token 差異 ≤ 2（驗證器只擋 1 個字的）
  const nearMechanical = variants.filter((v) => {
    const a = tokens(v.source), b = tokens(v.rewrite_en);
    const setA = new Set(a), setB = new Set(b);
    const diff = b.filter((t) => !setA.has(t)).length + a.filter((t) => !setB.has(t)).length;
    return diff <= 2;
  }).map((v) => ({ source: v.source, rewrite: v.rewrite_en, type: v.upgrade_type }));
  return {
    items: o.items.length,
    minItemsRequired: minItemsForEssay(essay),
    variants: variants.length,
    learnables: o.learnables.length,
    byType,
    byLevel,
    extendsIdea: variants.filter((v) => v.extends_idea).length,
    notPreserving: variants.filter((v) => !v.preserves_meaning).length,
    nearMechanical,
    whichTail: variants.filter((v) => /,\s*which\b/i.test(v.rewrite_en) && !/,\s*which\b/i.test(v.source)).length,
    longLearnables: o.learnables.filter((l) => !/\.\.\.|…/.test(l.text_en) && l.text_en.trim().split(/\s+/).length >= 5).map((l) => l.text_en),
  };
}

async function runOne(e: EvalEssay): Promise<EssayResult> {
  const attempts: AttemptLog[] = [];
  const caller: ModelCaller = async (messages, opts) => {
    const tel = { attempt: attempts.length + 1, isRepair: attempts.length > 0, offsetMs: 0, latencyMs: 0 } as AttemptRecord;
    const log: AttemptLog = { attempt: tel.attempt, latencyMs: 0, valid: null, issueKinds: [] };
    attempts.push(log);
    if (callsMade >= maxCalls) {
      log.error = `已達本次核准的 ${maxCalls} 次呼叫上限，未發出`;
      throw new Error(log.error);
    }
    callsMade += 1;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 180_000);
    try {
      // 與 expressionUpgrade.ts 的 defaultCaller 相同參數
      const raw = MOCK
        ? structuredClone(MOCK_EXPRESSION_OUTPUT)
        : await callDeepSeek(messages, { apiKey: apiKey!, model: opts.model, signal: ctrl.signal, ...EXPRESSION_CALL_OPTIONS, telemetry: tel });
      log.raw = raw;
      const v = validateExpressionUpgrade(raw, e.content, { minItems: minItemsForEssay(e.content) });
      log.valid = isExprOk(v);
      log.issueKinds = isExprOk(v) ? [] : [...new Set(v.issues.map((i) => i.kind))];
      if (!isExprOk(v)) log.issues = v.issues;
      return raw;
    } catch (err) {
      log.error = err instanceof Error ? err.message : String(err);
      throw err;
    } finally {
      clearTimeout(timer);
      log.latencyMs = tel.latencyMs;
      log.promptTokens = tel.promptTokens;
      log.completionTokens = tel.completionTokens;
      log.servedModel = tel.servedModel;
      log.systemFingerprint = tel.systemFingerprint;
    }
  };

  const r = await generateExpressionUpgrade({
    essay: e,
    ids: { essayId: `eval-${e.id}`, studentId: "eval-student", textId: "eval-text" },
    cache: new MemoryExpressionCache(),
    caller,
    model: DEFAULT_MODEL,
  });
  const base = { id: e.id, band: e.band, title: e.title, attempts };
  if (r.status === "OK") return { ...base, status: "OK", output: r.output, flags: r.flags, stats: outputStats(r.output, e.content) };
  return { ...base, status: "FAILED", failReason: `${r.reason}: ${r.detail}`, finalIssues: r.issues };
}

async function pool<T, R>(items: T[], n: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
      const r = out[i] as unknown as EssayResult;
      console.log(`  ${r.status === "OK" ? "✓" : "✗"} ${r.id} ${r.title}（嘗試 ${r.attempts.length} 次）${r.failReason ? " — " + r.failReason : ""}`);
    }
  }));
  return out;
}

const started = Date.now();
console.log(`評估 ${essays.length} 篇，prompt ${EXPRESSION_PROMPT_VERSION}，模型 ${DEFAULT_MODEL}，並行 ${concurrency}，呼叫上限 ${maxCalls}${MOCK ? "（mock，不連網路）" : ""}`);
console.log(JSON.stringify(CONTROLS));
const results = await pool(essays, concurrency, runOne);

// ── 彙整 ──
// 只算真正發出去的呼叫（到達上限而未發出的嘗試不算）
const all = results.flatMap((r) => r.attempts).filter((a) => !a.error?.includes("呼叫上限"));
const sum = (xs: (number | undefined)[]) => xs.reduce<number>((a, b) => a + (b ?? 0), 0);
const ok = results.filter((r) => r.status === "OK");
const firstPass = results.filter((r) => r.attempts[0]?.valid === true).length;
const issueCounts: Record<string, number> = {};
for (const a of all) for (const k of a.issueKinds) issueCounts[k] = (issueCounts[k] ?? 0) + 1;
const typeTotals: Record<string, number> = {};
const levelTotals: Record<string, number> = {};
for (const r of ok) {
  for (const [k, v] of Object.entries(r.stats!.byType)) typeTotals[k] = (typeTotals[k] ?? 0) + v;
  for (const [k, v] of Object.entries(r.stats!.byLevel)) levelTotals[k] = (levelTotals[k] ?? 0) + v;
}
const promptTok = sum(all.map((a) => a.promptTokens));
const completionTok = sum(all.map((a) => a.completionTokens));
const latencies = all.filter((a) => a.latencyMs > 0).map((a) => a.latencyMs).sort((a, b) => a - b);
const pct = (p: number) => latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * p))] ?? 0;
const priceIn = Number(process.env.EVAL_PRICE_IN_PER_M ?? NaN);
const priceOut = Number(process.env.EVAL_PRICE_OUT_PER_M ?? NaN);
const cost = Number.isFinite(priceIn) && Number.isFinite(priceOut) ? (promptTok * priceIn + completionTok * priceOut) / 1e6 : null;

const summary = {
  controls: CONTROLS,
  served_models: [...new Set(all.map((a) => a.servedModel).filter(Boolean))],
  system_fingerprints: [...new Set(all.map((a) => a.systemFingerprint).filter(Boolean))],
  retry_pass: results.filter((r) => r.status === "OK" && r.attempts[0]?.valid !== true).length,
  budget_hit: results.some((r) => r.attempts.some((a) => a.error?.includes("呼叫上限"))),
  prompt_version: EXPRESSION_PROMPT_VERSION,
  model: DEFAULT_MODEL,
  run_at: new Date().toISOString(),
  wall_seconds: Math.round((Date.now() - started) / 1000),
  essays: results.length,
  ok: ok.length,
  failed: results.length - ok.length,
  first_attempt_valid: firstPass,
  total_calls: all.length,
  tokens: { prompt: promptTok, completion: completionTok, per_essay_avg: Math.round((promptTok + completionTok) / results.length) },
  latency_ms: { p50: pct(0.5), p90: pct(0.9), max: latencies.at(-1) ?? 0 },
  issue_kind_counts: issueCounts,
  type_totals: typeTotals,
  level_totals: levelTotals,
  near_mechanical_total: ok.reduce((a, r) => a + r.stats!.nearMechanical.length, 0),
  which_tail_total: ok.reduce((a, r) => a + r.stats!.whichTail, 0),
  long_learnables_total: ok.reduce((a, r) => a + r.stats!.longLearnables.length, 0),
  variants_total: ok.reduce((a, r) => a + r.stats!.variants, 0),
  learnables_total: ok.reduce((a, r) => a + r.stats!.learnables, 0),
  flags_total: ok.reduce((a, r) => a + (r.flags?.length ?? 0), 0),
  estimated_cost: cost,
};

mkdirSync(outDir, { recursive: true });
writeFileSync(`${outDir}/results.json`, JSON.stringify({ summary, results }, null, 2));
console.log("\n" + JSON.stringify(summary, null, 2));
console.log(`\n已寫入 ${outDir}/results.json`);
