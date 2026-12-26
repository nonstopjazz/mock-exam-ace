/**
 * AI Reviewer 研究腳本（M1）
 *
 *   npm run eval:expression-reviewer              不呼叫 API：程式規則基準 + Reviewer 的 token 估算
 *   REVIEWER_RUN_APPROVED=yes npm run eval:expression-reviewer -- --run [--only=s01,w04]
 *                                                 真的呼叫 DeepSeek（付費，需事先取得網站擁有者同意）
 *
 * 對象：第二輪評估最後採用的 15 份輸出（已存檔，不重新生成）。
 * 標註：scripts/eval/reviewer-ground-truth.ts。
 *
 * 量什麼：
 *   • 已知問題（PROBLEM）被抓到的比例：程式規則 vs. Reviewer
 *   • 每一種問題的召回率
 *   • 好版本（GOOD）被誤判的比例
 *   • Reviewer 加權分數能不能把 PROBLEM 排在 GOOD 前面
 *
 * 🛑 --run 沒有 REVIEWER_RUN_APPROVED=yes 時直接結束，避免誤觸付費呼叫。
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { callDeepSeek, DEFAULT_MODEL, type AttemptRecord } from "../api/_lib/deepseek";
import type { ExpressionUpgradeOutput } from "../api/_lib/expressionContract";
import { isCorrectionOnly, nearDuplicate, parallelSwapIn, semanticShifts } from "../api/_lib/expressionChecks";
import {
  REVIEW_ISSUE_KINDS,
  validateReview,
  weightedScore,
  type ReviewIssueKind,
  type ReviewOutput,
} from "../api/_lib/expressionReviewer";
import { REVIEWER_CALL_OPTIONS, REVIEWER_PROMPT_VERSION, reviewerMessages } from "../api/_lib/expressionReviewerPrompt";
import { EVAL_ESSAYS } from "./eval/expression-essays";
import { FINAL_SOURCES, GROUND_TRUTH, type GroundTruthLabel } from "./eval/reviewer-ground-truth";

const ROOT = new URL("..", import.meta.url).pathname;
const args = process.argv.slice(2);
const RUN = args.includes("--run");
const only = args.find((a) => a.startsWith("--only="))?.slice(7).split(",");

// ── 載入最後採用的 15 份輸出 ─────────────────────────────────
const finals = new Map<string, ExpressionUpgradeOutput>();
for (const [id, dir] of Object.entries(FINAL_SOURCES)) {
  const res = JSON.parse(readFileSync(join(ROOT, "docs/ai-teaching/eval", dir, "results.json"), "utf8")).results;
  const r = res.find((x: { id: string }) => x.id === id);
  if (!r) throw new Error(`${dir} 沒有 ${id}`);
  // m03 在 v3 被當時的驗證器退回兩次；以最終驗證器重驗，第二次嘗試是合格的（見 07 第 6 節），研究用它
  const out = r.status === "OK" ? r.output : [...r.attempts].reverse().find((a: { raw?: unknown }) => a.raw)?.raw;
  if (!out) throw new Error(`${dir} 沒有 ${id} 可用的輸出`);
  finals.set(id, out);
}

function findVariant(label: GroundTruthLabel) {
  const out = finals.get(label.essay)!;
  for (const it of out.items) {
    const idx = it.variants.findIndex((v) => v.variant_ref === label.ref);
    if (idx >= 0) return { item: it, idx, variant: it.variants[idx] };
  }
  return null;
}

// 標註完整性：ref 存在、expect 對得上
for (const g of GROUND_TRUTH) {
  const f = findVariant(g);
  if (!f) throw new Error(`標註錯誤：${g.essay} ${g.ref} 不存在`);
  if (!f.variant.rewrite_en.includes(g.expect)) throw new Error(`標註錯誤：${g.essay} ${g.ref} 不包含「${g.expect}」`);
}

// ── 程式規則基準 ───────────────────────────────────────────
function ruleIssues(g: GroundTruthLabel): ReviewIssueKind[] {
  const { item, idx, variant } = findVariant(g)!;
  const out = new Set<ReviewIssueKind>();
  if (isCorrectionOnly(item.source_quote, variant.rewrite_en)) out.add("CORRECTION_ONLY");
  if (parallelSwapIn(item.source_quote, variant.rewrite_en)) out.add("PARALLEL_SWAP");
  if (semanticShifts(item.source_quote, variant.rewrite_en).length > 0) out.add("INTENSITY_SHIFT");
  for (let k = 0; k < idx; k += 1) if (nearDuplicate(item.variants[k].rewrite_en, variant.rewrite_en)) out.add("NEAR_DUPLICATE");
  return [...out];
}

interface Metrics {
  problems: number;
  problems_flagged: number;
  goods: number;
  goods_flagged: number;
  per_kind: Record<string, { expected: number; caught: number }>;
}

function score(detect: (g: GroundTruthLabel) => { flagged: boolean; issues: ReviewIssueKind[] } | null): Metrics {
  const m: Metrics = { problems: 0, problems_flagged: 0, goods: 0, goods_flagged: 0, per_kind: {} };
  for (const g of GROUND_TRUTH) {
    const d = detect(g);
    if (!d) continue;
    if (g.label === "PROBLEM") {
      m.problems += 1;
      if (d.flagged) m.problems_flagged += 1;
      for (const k of g.issues) {
        m.per_kind[k] ??= { expected: 0, caught: 0 };
        m.per_kind[k].expected += 1;
        if (d.issues.includes(k)) m.per_kind[k].caught += 1;
      }
    } else {
      m.goods += 1;
      if (d.flagged) m.goods_flagged += 1;
    }
  }
  return m;
}

const baseline = score((g) => {
  const issues = ruleIssues(g);
  return { flagged: issues.length > 0, issues };
});

// ── token 估算（不呼叫 API） ────────────────────────────────
function estimateTokens(text: string): number {
  const cjk = (text.match(/[\u3400-\u9fff]/g) ?? []).length;
  return Math.round((text.length - cjk) / 4 + cjk * 0.7);
}
const ids = [...finals.keys()].filter((id) => !only || only.includes(id));
const estimate = ids.map((id) => {
  const essay = EVAL_ESSAYS.find((e) => e.id === id)!;
  const out = finals.get(id)!;
  const msgs = reviewerMessages({ essay: essay.content, levelHint: essay.levelHint, output: out });
  const variants = out.items.reduce((n, it) => n + it.variants.length, 0);
  return { id, variants, prompt_tokens_est: estimateTokens(msgs.map((m) => m.content).join("\n")), completion_tokens_est: variants * 110 };
});
const est = {
  calls: estimate.length,
  prompt_tokens_est: estimate.reduce((n, e) => n + e.prompt_tokens_est, 0),
  completion_tokens_est: estimate.reduce((n, e) => n + e.completion_tokens_est, 0),
};

const report: Record<string, unknown> = {
  reviewer_prompt_version: REVIEWER_PROMPT_VERSION,
  ground_truth: { problems: GROUND_TRUTH.filter((g) => g.label === "PROBLEM").length, goods: GROUND_TRUTH.filter((g) => g.label === "GOOD").length },
  rule_baseline: baseline,
  reviewer_cost_estimate: { ...est, note: "粗估：英文約 4 字元 1 token、中文約 0.7 token/字；輸出每則改寫約 110 token。實際以 DeepSeek 回傳的 usage 為準" },
};

console.log("\n程式規則基準（不呼叫 API）");
console.log(`  已知問題被抓到：${baseline.problems_flagged}/${baseline.problems}`);
console.log(`  好版本被誤判：${baseline.goods_flagged}/${baseline.goods}`);
for (const g of GROUND_TRUTH) {
  const issues = g.label === "GOOD" ? ruleIssues(g) : [];
  if (issues.length > 0) console.log(`    誤判：${g.essay} ${g.ref}（${issues.join("、")}）`);
}
for (const [k, v] of Object.entries(baseline.per_kind)) console.log(`    ${k.padEnd(26)} ${v.caught}/${v.expected}`);
console.log(`\nReviewer 估算：${est.calls} 次呼叫，輸入約 ${est.prompt_tokens_est.toLocaleString()} token、輸出約 ${est.completion_tokens_est.toLocaleString()} token`);

// ── 真的呼叫 Reviewer（需要明確同意） ─────────────────────────
if (RUN) {
  if (process.env.REVIEWER_RUN_APPROVED !== "yes") {
    console.error("\n🛑 --run 需要 REVIEWER_RUN_APPROVED=yes（付費呼叫，須事先取得同意）。沒有呼叫任何 API。");
    process.exit(2);
  }
  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!apiKey) throw new Error("需要 DEEPSEEK_API_KEY");
  const reviews = new Map<string, ReviewOutput>();
  const calls: Array<Record<string, unknown>> = [];
  for (const id of ids) {
    const essay = EVAL_ESSAYS.find((e) => e.id === id)!;
    const out = finals.get(id)!;
    const messages = reviewerMessages({ essay: essay.content, levelHint: essay.levelHint, output: out });
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      const tel = { attempt, isRepair: attempt > 1, offsetMs: 0, latencyMs: 0 } as AttemptRecord;
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 180_000);
      try {
        const raw = await callDeepSeek(messages, { apiKey, model: DEFAULT_MODEL, signal: ctrl.signal, ...REVIEWER_CALL_OPTIONS, telemetry: tel });
        const v = validateReview(raw, out);
        calls.push({ id, attempt, valid: v.ok, latencyMs: tel.latencyMs, promptTokens: tel.promptTokens, completionTokens: tel.completionTokens });
        if (v.ok) { reviews.set(id, v.value); break; }
        messages.push({ role: "assistant", content: JSON.stringify(raw) }, { role: "user", content: `輸出沒有通過檢查，請重新輸出完整 JSON：\n${v.issues.map((i) => `- ${i.path}：${i.detail}`).join("\n")}` });
      } catch (err) {
        calls.push({ id, attempt, error: err instanceof Error ? err.message : String(err) });
        break;
      } finally {
        clearTimeout(timer);
      }
    }
    console.log(`  ${reviews.has(id) ? "✓" : "✗"} ${id}`);
  }
  const reviewed = score((g) => {
    const r = reviews.get(g.essay)?.variant_reviews.find((x) => x.variant_ref === g.ref);
    if (!r) return null;
    return { flagged: r.verdict !== "KEEP" || r.issues.length > 0, issues: r.issues };
  });
  const ws = (label: "PROBLEM" | "GOOD") => {
    const xs = GROUND_TRUTH.filter((g) => g.label === label)
      .map((g) => reviews.get(g.essay)?.variant_reviews.find((x) => x.variant_ref === g.ref))
      .filter(Boolean).map((r) => weightedScore(r!.scores));
    return xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null;
  };
  report.reviewer = {
    model: DEFAULT_MODEL,
    metrics: reviewed,
    mean_weighted_score: { problem: ws("PROBLEM"), good: ws("GOOD") },
    calls,
    tokens: {
      prompt: calls.reduce((n, c) => n + ((c.promptTokens as number) ?? 0), 0),
      completion: calls.reduce((n, c) => n + ((c.completionTokens as number) ?? 0), 0),
    },
  };
  const dir = join(ROOT, "docs/ai-teaching/eval", `reviewer-${new Date().toISOString().slice(0, 10)}`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "reviews.json"), JSON.stringify(Object.fromEntries(reviews), null, 2));
  console.log(`\nReviewer：已知問題被抓到 ${reviewed.problems_flagged}/${reviewed.problems}，好版本被誤判 ${reviewed.goods_flagged}/${reviewed.goods}`);
}

const outPath = join(ROOT, "docs/ai-teaching/eval", RUN ? `reviewer-${new Date().toISOString().slice(0, 10)}` : "", RUN ? "report.json" : "reviewer-offline-baseline.json");
writeFileSync(outPath, JSON.stringify(report, null, 2) + "\n");
console.log(`\n寫入 ${outPath.replace(ROOT, "")}`);
void REVIEW_ISSUE_KINDS;
