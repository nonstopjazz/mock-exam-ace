/**
 * Personal Writing Expression Bank（M0）的自我檢查
 *
 *   npm run verify:expression-bank
 *
 * 重點是證明：文字比對只會產生候選，【不會】讓任何項目變成 APPLIED / MASTERED。
 */

import {
  applyBankEvent,
  deriveStatus,
  detectUsageCandidates,
  initialBankState,
  usageKindFor,
  type BankItemState,
  type UsageJudgement,
} from "../api/_lib/expressionBank";
import { MOCK_ESSAY, MOCK_EXPRESSION_OUTPUT, MOCK_FOLLOWUP_ESSAY } from "../src/lib/ai-teaching/mockExpressionData";

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, extra?: unknown) {
  if (cond) { passed += 1; console.log(`  ✓ ${name}`); }
  else { failed += 1; console.log(`  ✗ ${name}`); if (extra !== undefined) console.log("    ", JSON.stringify(extra).slice(0, 600)); }
}

const L = (ref: string) => MOCK_EXPRESSION_OUTPUT.learnables.find((l) => l.learnable_ref === ref)!;
const essay2 = MOCK_FOLLOWUP_ESSAY.content;

console.log("\nA. 候選偵測（只看字面）");
{
  const c1 = detectUsageCandidates(L("L1"), essay2);
  check("a valuable tool for → EXACT 候選", c1.length === 1 && c1[0].match === "EXACT", c1);
  const c4 = detectUsageCandidates(L("L4"), essay2);
  check("Not only ... but ... also（沒倒裝，用錯）仍被抓成 FRAGMENTS 候選", c4.length === 1 && c4[0].match === "FRAGMENTS", c4);
  const c8 = detectUsageCandidates(L("L8"), essay2);
  check("instead of V-ing（寫成 instead of study）被抓成候選", c8.length === 1, c8);
  const c9 = detectUsageCandidates(L("L9"), essay2);
  check("so ... that 只抓「so nervous that」那一句，不抓沒有 that 的 so much", c9.length === 1 && c9[0].sentence.includes("so nervous that"), c9);
  const c13 = detectUsageCandidates(L("L13"), essay2);
  check("a double-edged sword → EXACT", c13.length === 1 && c13[0].match === "EXACT");
  const c6 = detectUsageCandidates(L("L6"), essay2);
  check("沒用到的 stay in touch with → 沒有候選", c6.length === 0);
  const looseHit = detectUsageCandidates({ learnable_ref: "X", kind: "PHRASE", text_en: "benefit greatly from" }, "Students benefited greatly from the camp.");
  check("字尾變化（benefited）→ LOOSE 候選", looseHit.length === 1 && looseHit[0].match === "LOOSE", looseHit);
}

console.log("\nB. 狀態機：沒有判斷就不會升到 APPLIED");
const SRC = MOCK_ESSAY.essay_id;
const savedAt = "2026-12-21T10:00:00+08:00";
const judge = (over: Partial<UsageJudgement>): UsageJudgement => ({
  learnable_ref: "L1",
  essay_id: MOCK_FOLLOWUP_ESSAY.essay_id,
  essay_submitted_at: MOCK_FOLLOWUP_ESSAY.submitted_at,
  sentence: "Club activities can be a valuable tool for students to grow.",
  usage: "USED_AUTONOMOUSLY",
  judged_by: "AI",
  reason_zh: "搭配正確，且題目沒有要求使用。",
  ...over,
});
{
  let s: BankItemState = initialBankState(SRC);
  check("初始 EXPOSED", s.status === "EXPOSED");
  s = applyBankEvent(s, { type: "SAVE", at: savedAt });
  check("收藏 → SAVED", s.status === "SAVED");
  s = applyBankEvent(s, { type: "PRACTICE", at: "2026-12-22T10:00:00+08:00" });
  check("練習 → PRACTICED", s.status === "PRACTICED");

  const incorrect = applyBankEvent(s, { type: "JUDGEMENT", judgement: judge({ usage: "USED_INCORRECTLY", reason_zh: "Not only 放句首沒有倒裝。" }) });
  check("用錯 → 維持 PRACTICED", incorrect.status === "PRACTICED");
  const prompted = applyBankEvent(s, { type: "JUDGEMENT", judgement: judge({ usage: "USED_WITH_PROMPT", reason_zh: "題目要求使用。" }) });
  check("在提示下使用 → 不算自主，維持 PRACTICED", prompted.status === "PRACTICED");
  const inSource = applyBankEvent(s, { type: "JUDGEMENT", judgement: judge({ essay_id: SRC }) });
  check("在來源作文裡出現 → 不算", inSource.status === "PRACTICED");
  const noReason = applyBankEvent(s, { type: "JUDGEMENT", judgement: judge({ reason_zh: "  " }) });
  check("沒有理由的判斷 → 不算證據", noReason.status === "PRACTICED");
  const before = applyBankEvent(s, { type: "JUDGEMENT", judgement: judge({ essay_submitted_at: "2026-12-01T00:00:00+08:00" }) });
  check("早於收藏時間的作文 → 不算", before.status === "PRACTICED");

  const applied = applyBankEvent(s, { type: "JUDGEMENT", judgement: judge({}) });
  check("新作文自主正確使用（AI 判斷）→ APPLIED", applied.status === "APPLIED");

  const sameEssayAgain = applyBankEvent(applied, { type: "JUDGEMENT", judgement: judge({ judged_by: "TEACHER" }) });
  check("同一篇作文再確認一次 → 仍是 APPLIED（需要兩篇不同作文）", sameEssayAgain.status === "APPLIED");

  const secondAi = applyBankEvent(applied, { type: "JUDGEMENT", judgement: judge({ essay_id: "essay-3", essay_submitted_at: "2027-02-01T00:00:00+08:00" }) });
  check("兩篇都只有 AI 判斷 → 仍是 APPLIED（至少一筆要老師確認）", secondAi.status === "APPLIED");

  const mastered = applyBankEvent(secondAi, { type: "JUDGEMENT", judgement: judge({ essay_id: "essay-3", essay_submitted_at: "2027-02-01T00:00:00+08:00", judged_by: "TEACHER" }) });
  check("兩篇不同作文 + 一筆老師確認 → MASTERED", mastered.status === "MASTERED");

  const afterMistake = applyBankEvent(mastered, { type: "JUDGEMENT", judgement: judge({ essay_id: "essay-4", usage: "USED_INCORRECTLY", essay_submitted_at: "2027-03-01T00:00:00+08:00" }) });
  check("精熟後一次用錯 → 不降級（狀態只往上）", afterMistake.status === "MASTERED");
  check("deriveStatus 與事件推進一致", deriveStatus(mastered) === "MASTERED");
}

console.log("\nC. 四種運用情況");
{
  const js: UsageJudgement[] = [
    judge({ learnable_ref: "L1" }),
    judge({ learnable_ref: "L4", usage: "USED_INCORRECTLY", reason_zh: "缺少倒裝" }),
    judge({ learnable_ref: "L9", usage: "USED_WITH_PROMPT", reason_zh: "老師在題目中提示" }),
  ];
  const e = MOCK_FOLLOWUP_ESSAY.essay_id;
  check("L1 → 自主正確使用", usageKindFor("L1", e, js) === "USED_AUTONOMOUSLY");
  check("L4 → 用了但不正確", usageKindFor("L4", e, js) === "USED_INCORRECTLY");
  check("L9 → 在提示下使用", usageKindFor("L9", e, js) === "USED_WITH_PROMPT");
  check("L6 → 曾經看過", usageKindFor("L6", e, js) === "SEEN_ONLY");
}

console.log(`\n${passed} 通過，${failed} 失敗`);
if (failed > 0) process.exit(1);
