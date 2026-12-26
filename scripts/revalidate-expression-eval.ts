/**
 * 用新的驗證器重新驗證已保存的模型輸出（不呼叫任何 API）
 *
 *   npx tsx scripts/revalidate-expression-eval.ts docs/ai-teaching/eval/2026-12-26-m1.1-v3/results.json
 *
 * 🛑 不連網路、不花錢：只讀已保存的 raw 輸出。
 * 🛑 不改動原本的正式結果檔；重新驗證的結果另外寫成 revalidated-*.json，並標明「重新驗證（非正式）」。
 *
 * 注意：第二次嘗試的輸出，是模型在「舊驗證器」的修正指示下產生的；
 * 新驗證器若第一次就通過，正式流程根本不會發出第二次呼叫。所以首次通過率才是主要指標。
 */

import { createHash } from "node:crypto";
import { execSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { isExprOk, minItemsForEssay, validateExpressionUpgrade } from "../api/_lib/expressionContract";
import { EVAL_ESSAYS } from "./eval/expression-essays";
import { HOLDOUT_ESSAYS } from "./eval/expression-essays-holdout";

const file = process.argv[2];
if (!file) { console.error("用法：npx tsx scripts/revalidate-expression-eval.ts <results.json>"); process.exit(1); }

const ROOT = new URL("..", import.meta.url).pathname;
const VALIDATOR_FILES = ["api/_lib/expressionContract.ts", "api/_lib/expressionChecks.ts", "api/_lib/expressionTokens.ts", "api/_lib/expressionPatternMatch.ts"];
const validatorHash = createHash("sha256").update(VALIDATOR_FILES.map((f) => readFileSync(join(ROOT, f), "utf8")).join("\n")).digest("hex").slice(0, 12);
const gitCommit = execSync("git rev-parse --short HEAD", { cwd: ROOT }).toString().trim();

interface Attempt { attempt: number; raw?: unknown; valid?: boolean; issueKinds?: string[] }
interface Result { id: string; band: string; title: string; status: string; attempts: Attempt[] }
const official = JSON.parse(readFileSync(file, "utf8")) as { summary: Record<string, unknown>; results: Result[] };

type Variant = { variant_ref: string; rewrite_en: string; upgrade_type: string };
type Item = { item_ref: string; source_quote: string; variants: Variant[] };
type Learnable = { learnable_ref: string; text_en: string; transfer_examples: unknown[] };
type Output = { items: Item[]; learnables: Learnable[] };

function counts(o: Output | undefined) {
  const items = o?.items ?? [];
  const learnables = o?.learnables ?? [];
  return {
    items: items.length,
    variants: items.reduce((n, it) => n + (it.variants?.length ?? 0), 0),
    learnables: learnables.length,
    examples: learnables.reduce((n, l) => n + (l.transfer_examples?.length ?? 0), 0),
  };
}

const rows = [];
for (const r of official.results) {
  const essay = [...EVAL_ESSAYS, ...HOLDOUT_ESSAYS].find((e) => e.id === r.id);
  if (!essay) throw new Error(`找不到作文 ${r.id}`);
  const minItems = minItemsForEssay(essay.content);
  const attempts = r.attempts.filter((a) => a.raw !== undefined).map((a) => {
    const v = validateExpressionUpgrade(a.raw, essay.content, { minItems });
    const before = counts(a.raw as Output);
    const after = isExprOk(v) ? counts(v.value as unknown as Output) : null;
    const flagged = new Set<string>();
    if (isExprOk(v)) for (const f of v.flags) { const m = f.path.match(/^items\[(\d+)\]\.variants\[(\d+)\]/); if (m) flagged.add(`${m[1]}.${m[2]}`); }
    const cleanVariants = isExprOk(v)
      ? (v.value.items as unknown as Item[]).reduce((n, it, i) => n + it.variants.filter((_, j) => !flagged.has(`${i}.${j}`)).length, 0)
      : 0;
    return {
      attempt: a.attempt,
      official_valid: a.valid === true,
      official_issue_kinds: a.issueKinds ?? [],
      revalidated_ok: v.ok,
      blockers: v.ok ? [] : v.issues.map((x) => ({ kind: x.kind, path: x.path, detail: x.detail })),
      rejected: v.rejected.map((x) => ({ unit: x.unit, ref: x.ref, kind: x.kind, detail: x.detail, removed: x.removed })),
      review: v.review.map((x) => ({ kind: x.kind, path: x.path, detail: x.detail })),
      before,
      after,
      variants_without_flags: cleanVariants,
      kept_variants: after ? (v.ok ? (v.value.items as unknown as Item[]).flatMap((it) => it.variants.map((x) => x.variant_ref)) : []) : [],
      kept_learnables: after && v.ok ? (v.value.learnables as unknown as Learnable[]).map((l) => `${l.learnable_ref} ${l.text_en}`) : [],
    };
  });
  rows.push({ id: r.id, band: r.band, title: r.title, official_status: r.status, min_items: minItems, attempts });
}

// ── 統計 ────────────────────────────────────────────────────
const first = rows.map((r) => r.attempts[0]);
const firstPass = first.filter((a) => a.revalidated_ok).length;
const withinTwo = rows.filter((r) => r.attempts.some((a) => a.revalidated_ok)).length;
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const firstOk = first.filter((a) => a.revalidated_ok);
const itemStats = {
  variants_before: sum(first.map((a) => a.before.variants)),
  variants_kept: sum(firstOk.map((a) => a.after!.variants)),
  learnables_before: sum(first.map((a) => a.before.learnables)),
  learnables_kept: sum(firstOk.map((a) => a.after!.learnables)),
  examples_before: sum(first.map((a) => a.before.examples)),
  examples_kept: sum(firstOk.map((a) => a.after!.examples)),
};

const summary = {
  label: "重新驗證（非正式）——只用已保存的輸出，沒有新的 API 呼叫；正式 v3 數據見 results.json",
  source_file: file,
  validator_files_hash: validatorHash,
  git_commit_at_run: gitCommit,
  essays: rows.length,
  first_attempt_pass: `${firstPass}/${rows.length}`,
  within_two_pass: `${withinTwo}/${rows.length}`,
  item_stats_first_attempt: itemStats,
  per_essay: rows.map((r) => {
    const a = r.attempts.find((x) => x.revalidated_ok) ?? r.attempts[0];
    return {
      id: r.id, band: r.band, official: r.official_status,
      first_attempt: r.attempts[0].revalidated_ok ? "PASS" : `BLOCK(${r.attempts[0].blockers.map((b) => b.kind).join(",")})`,
      used_attempt: a.attempt,
      variants: a.after ? `${a.after.variants}/${a.before.variants}` : `0/${a.before.variants}`,
      variants_without_flags: a.variants_without_flags,
      learnables: a.after ? `${a.after.learnables}/${a.before.learnables}` : `0/${a.before.learnables}`,
      rejected: a.rejected.length,
      review: a.review.length,
    };
  }),
};

const out = join(dirname(file), process.argv[3] ?? "revalidated-m1.1-severity.json");
writeFileSync(out, JSON.stringify({ summary, results: rows }, null, 2) + "\n");
console.log(JSON.stringify(summary, null, 2));
console.log(`\n寫入 ${out}`);
