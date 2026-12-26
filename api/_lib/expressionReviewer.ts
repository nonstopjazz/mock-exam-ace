/**
 * Writing Coach M1 —— 選配的 AI Reviewer（資料契約與計分）
 *
 * 第二個模型呼叫，替【已通過驗證器】的改寫逐則打分，幫老師更快找到該刪的版本。
 *
 * 🛑 定位（M1 需求）：
 *   • AI 分數【僅供教師參考】，不是客觀精準的教學評分；學生端永遠看不到。
 *   • 選配：不會每篇作文自動執行，由老師在審核畫面按「請 AI 再看一次」才跑（要額外一次付費呼叫）。
 *   • 不會自動刪除、自動挑選或擋發布。最後決定永遠是老師。
 *
 * 五個維度與權重（加權後換算成 0–100，只是排序用的參考值）：
 *   Naturalness 30% / Transferability 25% / Improvement 20% / Semantic Fidelity 15% / Level Appropriateness 10%
 *
 * ⚠️ 本檔不可以 import node:*——前端會載入它。
 */

import { normaliseEn } from "./expressionTokens.js";
import type { ExpressionUpgradeOutput } from "./expressionContract.js";

export const REVIEW_SCHEMA_VERSION = "expr-review-v1" as const;

export const REVIEW_DISCLAIMER_ZH = "AI 分數僅供教師參考，不是客觀精準的教學評分；請以您的專業判斷為準。";

export const REVIEW_DIMENSIONS = [
  { key: "naturalness", label_zh: "自然度", label_en: "Naturalness", weight: 0.3 },
  { key: "transferability", label_zh: "可遷移性", label_en: "Transferability", weight: 0.25 },
  { key: "improvement", label_zh: "升級幅度", label_en: "Improvement", weight: 0.2 },
  { key: "semantic_fidelity", label_zh: "語意忠實", label_en: "Semantic Fidelity", weight: 0.15 },
  { key: "level_appropriateness", label_zh: "程度適切", label_en: "Level Appropriateness", weight: 0.1 },
] as const;
export type ReviewDimension = (typeof REVIEW_DIMENSIONS)[number]["key"];

/** 已知的品質問題。前七種是 2026-12-26 兩輪評估中老師實際會刪掉的版本 */
export const REVIEW_ISSUE_KINDS = [
  "UNNATURAL",                 // 不自然、母語人士不會這樣寫（語序、搭配、語域）
  "NO_IMPROVEMENT",            // 沒有比原句好（只加了 actually / real 這類字）
  "PARALLEL_SWAP",             // 同程度換字（think → believe、altogether → outright）
  "CORRECTION_ONLY",           // 只是把文法改對
  "MEANING_SHIFT",             // 意思變了（avoid → reject）
  "INTENSITY_SHIFT",           // 語意強度變了（可能性、範圍、情緒、因果、論述強度）
  "NEAR_DUPLICATE",            // 和同一處另一個版本幾乎一樣
  "LEVEL_MISMATCH",            // 標的程度不對，或不適合這位學生
  "FORCED_ADVANCED_STRUCTURE", // 為了用高級句型而犧牲自然或清楚
  "UNSUPPORTED_FACT",          // 加了原文沒有的事實或數據
  "NOT_TRANSFERABLE",          // 只能用在這篇作文，學生帶不走
  "GRAMMAR_ERROR",             // 改寫本身有文法錯誤
] as const;
export type ReviewIssueKind = (typeof REVIEW_ISSUE_KINDS)[number];

export const REVIEW_ISSUE_LABEL_ZH: Record<ReviewIssueKind, string> = {
  UNNATURAL: "不自然",
  NO_IMPROVEMENT: "沒有比較好",
  PARALLEL_SWAP: "同程度換字",
  CORRECTION_ONLY: "只是改文法",
  MEANING_SHIFT: "意思改變",
  INTENSITY_SHIFT: "語意強度改變",
  NEAR_DUPLICATE: "與其他版本重複",
  LEVEL_MISMATCH: "程度不符",
  FORCED_ADVANCED_STRUCTURE: "硬套高級句型",
  UNSUPPORTED_FACT: "原文沒有的事實",
  NOT_TRANSFERABLE: "帶不走",
  GRAMMAR_ERROR: "文法錯誤",
};

export const REVIEW_VERDICTS = ["KEEP", "REVISE", "DROP"] as const;
export type ReviewVerdict = (typeof REVIEW_VERDICTS)[number];
export const REVIEW_VERDICT_LABEL_ZH: Record<ReviewVerdict, string> = { KEEP: "建議保留", REVISE: "建議修改", DROP: "建議刪除" };

export type ReviewScores = Record<ReviewDimension, number>;

export interface VariantReview {
  variant_ref: string;
  /** 每個維度 1–5 的整數 */
  scores: ReviewScores;
  issues: ReviewIssueKind[];
  verdict: ReviewVerdict;
  /** 一句話說明（繁中） */
  comment_zh: string;
}

export interface ReviewOutput {
  schema_version: typeof REVIEW_SCHEMA_VERSION;
  variant_reviews: VariantReview[];
  /** 給老師的整體觀察（繁中，1–3 句） */
  summary_zh: string;
}

/** 加權分數（0–100）。由程式計算，不讓模型自己算——模型算加權常常算錯 */
export function weightedScore(scores: ReviewScores): number {
  const total = REVIEW_DIMENSIONS.reduce((sum, d) => sum + d.weight * ((scores[d.key] - 1) / 4), 0);
  return Math.round(total * 100);
}

export interface ReviewIssue { path: string; detail: string }
export type ReviewValidation = { ok: true; value: ReviewOutput } | { ok: false; issues: ReviewIssue[] };

const CJK = /[\u3400-\u9fff]/;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** 驗證 Reviewer 的輸出：每一則改寫剛好評一次、分數是 1–5 整數、列舉值正確 */
export function validateReview(raw: unknown, reviewed: ExpressionUpgradeOutput): ReviewValidation {
  const issues: ReviewIssue[] = [];
  const add = (path: string, detail: string) => issues.push({ path, detail });
  if (!isObj(raw)) return { ok: false, issues: [{ path: "$", detail: "輸出必須是 JSON 物件" }] };
  if (raw.schema_version !== REVIEW_SCHEMA_VERSION) add("schema_version", `必須是 "${REVIEW_SCHEMA_VERSION}"`);
  if (typeof raw.summary_zh !== "string") add("summary_zh", "必須是字串");
  if (!Array.isArray(raw.variant_reviews)) {
    add("variant_reviews", "必須是陣列");
    return { ok: false, issues };
  }
  const expected = new Set(reviewed.items.flatMap((it) => it.variants.map((v) => v.variant_ref)));
  const seen = new Set<string>();
  raw.variant_reviews.forEach((r, i) => {
    const p = `variant_reviews[${i}]`;
    if (!isObj(r)) { add(p, "必須是物件"); return; }
    const ref = r.variant_ref;
    if (typeof ref !== "string" || !expected.has(ref)) add(`${p}.variant_ref`, `不存在的 variant_ref：${String(ref)}`);
    else if (seen.has(ref)) add(`${p}.variant_ref`, `${ref} 評了兩次`);
    else seen.add(ref);
    if (!isObj(r.scores)) add(`${p}.scores`, "必須是物件");
    else for (const d of REVIEW_DIMENSIONS) {
      const s = r.scores[d.key];
      if (!Number.isInteger(s) || (s as number) < 1 || (s as number) > 5) add(`${p}.scores.${d.key}`, "必須是 1–5 的整數");
    }
    if (!Array.isArray(r.issues) || !r.issues.every((k) => REVIEW_ISSUE_KINDS.includes(k as ReviewIssueKind))) {
      add(`${p}.issues`, `只能是 ${REVIEW_ISSUE_KINDS.join(" / ")}`);
    } else if (new Set(r.issues).size !== r.issues.length) add(`${p}.issues`, "問題種類重複");
    if (!REVIEW_VERDICTS.includes(r.verdict as ReviewVerdict)) add(`${p}.verdict`, `只能是 ${REVIEW_VERDICTS.join(" / ")}`);
    if (typeof r.comment_zh !== "string" || !CJK.test(r.comment_zh)) add(`${p}.comment_zh`, "需要繁體中文");
  });
  for (const ref of expected) if (!seen.has(ref)) add("variant_reviews", `漏評了 ${ref}`);
  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, value: raw as unknown as ReviewOutput };
}

/** 給 Reviewer 看的精簡版教材：不含學習單位與老師備註，降低 token */
export function reviewerPayload(output: ExpressionUpgradeOutput): unknown {
  return output.items.map((it) => ({
    item_ref: it.item_ref,
    source_quote: it.source_quote,
    variants: it.variants.map((v) => ({
      variant_ref: v.variant_ref,
      rewrite_en: v.rewrite_en,
      upgrade_type: v.upgrade_type,
      level: v.level,
      preserves_meaning: v.preserves_meaning,
    })),
  }));
}

/** 依加權分數排序（低分在前），老師可以從最可能要刪的開始看 */
export function rankForTeacher(reviews: readonly VariantReview[]): Array<VariantReview & { weighted: number }> {
  return reviews.map((r) => ({ ...r, weighted: weightedScore(r.scores) })).sort((a, b) => a.weighted - b.weighted);
}

/** 評估用：比對文字時的正規化（避免空白、大小寫造成誤判） */
export function sameText(a: string, b: string): boolean {
  return normaliseEn(a) === normaliseEn(b);
}
