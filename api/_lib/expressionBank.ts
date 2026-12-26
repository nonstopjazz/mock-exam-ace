/**
 * Personal Writing Expression Bank（個人寫作表達筆記）—— 狀態與運用判斷（M0）
 *
 * 純函式，前後端共用（不可 import node:*）。
 *
 * ══════════════════════════════════════════════════════════════
 * 🛑 核心原則：文字比對只能產生「候選」，不能判定精熟
 * ══════════════════════════════════════════════════════════════
 *
 * 學生的新作文裡出現 "not only ... but also" 不代表他學會了：
 *   • 可能用錯（Not only they help…，少了倒裝）
 *   • 可能是老師在題目裡要求使用的（在提示下使用）
 *   • 可能是巧合（so ... that 兩個常見字剛好出現在同一句）
 *
 * 所以流程分三層：
 *   1. detectUsageCandidates —— 只用字面找出「可能用到」的句子（高召回、低精確）
 *   2. 判斷（UsageJudgement）—— 由 AI 判斷或老師確認：用得對不對、是不是自主
 *   3. nextBankStatus —— 只吃【已判斷】的證據推進狀態，而且 MASTERED 需要
 *      至少兩篇不同作文、且至少一筆由老師確認
 */

import { normaliseEn, patternFragments, type LearnableKind } from "./expressionContract.js";

export const BANK_STATUSES = ["EXPOSED", "SAVED", "PRACTICED", "APPLIED", "MASTERED"] as const;
export type BankStatus = (typeof BANK_STATUSES)[number];

export const BANK_STATUS_LABEL_ZH: Record<BankStatus, string> = {
  EXPOSED: "已接觸",
  SAVED: "已收藏",
  PRACTICED: "已練習",
  APPLIED: "自主運用",
  MASTERED: "已精熟",
};

/** 四種運用情況。需求明確要求區分這四種。 */
export const USAGE_KINDS = [
  "SEEN_ONLY",            // 曾經看過，新作文沒用到
  "USED_INCORRECTLY",     // 使用了但不正確
  "USED_WITH_PROMPT",     // 在提示下使用（題目或老師要求使用）
  "USED_AUTONOMOUSLY",    // 在新作文中自主、正確使用
] as const;
export type UsageKind = (typeof USAGE_KINDS)[number];

export const USAGE_KIND_LABEL_ZH: Record<UsageKind, string> = {
  SEEN_ONLY: "曾經看過",
  USED_INCORRECTLY: "用了但不正確",
  USED_WITH_PROMPT: "在提示下使用",
  USED_AUTONOMOUSLY: "自主正確使用",
};

export interface BankLearnable {
  learnable_ref: string;
  kind: LearnableKind;
  text_en: string;
}

export interface UsageCandidate {
  learnable_ref: string;
  /** 候選句（逐字出自新作文） */
  sentence: string;
  /** EXACT：整段一字不差；FRAGMENTS：句型的固定片段依序出現；LOOSE：去掉字尾變化後出現 */
  match: "EXACT" | "FRAGMENTS" | "LOOSE";
}

function sentencesOf(text: string): string[] {
  return text.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
}

/** 粗略的字尾還原：用來抓「用了但形式錯」的候選，不是詞形分析 */
function stem(word: string): string {
  return word.replace(/(ing|ed|es|s)$/u, "");
}
function stemmed(s: string): string {
  return normaliseEn(s).split(" ").map(stem).join(" ");
}

/** 片段是否依序出現在句子裡 */
function inOrder(sentence: string, frags: string[]): boolean {
  let from = 0;
  const padded = ` ${sentence} `;
  for (const f of frags) {
    const at = padded.indexOf(` ${f} `, from);
    if (at < 0) return false;
    from = at + f.length + 1;
  }
  return true;
}

/**
 * 找出新作文中「可能用到」某個學習單位的句子。
 *
 * ⚠️ 回傳的是候選。呼叫端不可以把候選直接當成「已運用」。
 */
export function detectUsageCandidates(learnable: BankLearnable, essay: string): UsageCandidate[] {
  const out: UsageCandidate[] = [];
  const isPattern = learnable.kind === "PATTERN";
  const frags = isPattern ? patternFragments(learnable.text_en) : [normaliseEn(learnable.text_en)];
  if (frags.length === 0) return out;
  const stemFrags = frags.map((f) => f.split(" ").map(stem).join(" "));

  for (const sentence of sentencesOf(essay)) {
    const n = normaliseEn(sentence);
    if (!isPattern && inOrder(n, frags)) {
      out.push({ learnable_ref: learnable.learnable_ref, sentence, match: "EXACT" });
    } else if (isPattern && inOrder(n, frags)) {
      out.push({ learnable_ref: learnable.learnable_ref, sentence, match: "FRAGMENTS" });
    } else if (inOrder(stemmed(sentence), stemFrags)) {
      out.push({ learnable_ref: learnable.learnable_ref, sentence, match: "LOOSE" });
    }
  }
  return out;
}

/** 一筆已判斷的運用證據（由 AI 判斷或老師確認） */
export interface UsageJudgement {
  learnable_ref: string;
  essay_id: string;
  /** 新作文的提交時間 */
  essay_submitted_at: string;
  sentence: string;
  usage: Exclude<UsageKind, "SEEN_ONLY">;
  judged_by: "AI" | "TEACHER";
  /** 判斷理由（中文）。不可為空——沒有理由的判斷不能當證據 */
  reason_zh: string;
}

export interface BankItemState {
  status: BankStatus;
  /** 這個表達最初出自哪一篇作文（在那篇裡出現不算「自主運用」） */
  source_essay_id: string;
  saved_at: string | null;
  practice_count: number;
  judgements: UsageJudgement[];
}

export type BankEvent =
  | { type: "SAVE"; at: string }
  | { type: "PRACTICE"; at: string }
  | { type: "JUDGEMENT"; judgement: UsageJudgement };

export const MASTERY_RULE = {
  /** 至少幾篇【不同】作文的自主正確使用 */
  minDistinctEssays: 2,
  /** 其中至少幾筆由老師確認 */
  minTeacherConfirmed: 1,
} as const;

/** 已計入的自主正確使用：不在來源作文、有理由、晚於收藏（若有收藏） */
function countableAutonomous(state: BankItemState): UsageJudgement[] {
  return state.judgements.filter((j) =>
    j.usage === "USED_AUTONOMOUSLY" &&
    j.essay_id !== state.source_essay_id &&
    j.reason_zh.trim().length > 0 &&
    (state.saved_at === null || j.essay_submitted_at >= state.saved_at));
}

/** 依目前證據算出「應該」在哪個狀態。狀態只會往上，不會因為一次用錯就降級。 */
export function deriveStatus(state: BankItemState): BankStatus {
  const autonomous = countableAutonomous(state);
  const distinct = new Set(autonomous.map((j) => j.essay_id)).size;
  const teacherConfirmed = autonomous.filter((j) => j.judged_by === "TEACHER").length;

  if (distinct >= MASTERY_RULE.minDistinctEssays && teacherConfirmed >= MASTERY_RULE.minTeacherConfirmed) return "MASTERED";
  if (distinct >= 1) return "APPLIED";
  if (state.practice_count > 0) return "PRACTICED";
  if (state.saved_at !== null) return "SAVED";
  return "EXPOSED";
}

const rank = (s: BankStatus) => BANK_STATUSES.indexOf(s);

export function applyBankEvent(state: BankItemState, event: BankEvent): BankItemState {
  let next: BankItemState;
  switch (event.type) {
    case "SAVE":
      next = { ...state, saved_at: state.saved_at ?? event.at };
      break;
    case "PRACTICE":
      next = { ...state, practice_count: state.practice_count + 1 };
      break;
    case "JUDGEMENT":
      next = { ...state, judgements: [...state.judgements, event.judgement] };
      break;
  }
  const derived = deriveStatus(next);
  return { ...next, status: rank(derived) > rank(state.status) ? derived : state.status };
}

export function initialBankState(sourceEssayId: string): BankItemState {
  return { status: "EXPOSED", source_essay_id: sourceEssayId, saved_at: null, practice_count: 0, judgements: [] };
}

/** 給畫面用：一筆學習項目在某篇新作文裡屬於哪一種運用情況 */
export function usageKindFor(learnableRef: string, essayId: string, judgements: readonly UsageJudgement[]): UsageKind {
  const mine = judgements.filter((j) => j.learnable_ref === learnableRef && j.essay_id === essayId);
  if (mine.some((j) => j.usage === "USED_AUTONOMOUSLY")) return "USED_AUTONOMOUSLY";
  if (mine.some((j) => j.usage === "USED_WITH_PROMPT")) return "USED_WITH_PROMPT";
  if (mine.some((j) => j.usage === "USED_INCORRECTLY")) return "USED_INCORRECTLY";
  return "SEEN_ONLY";
}
