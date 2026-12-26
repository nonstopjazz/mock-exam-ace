/**
 * Writing Coach M1 —— AI Reviewer 的 DeepSeek prompt 與版本指紋
 *
 * 🛑 只在伺服器端／腳本載入（用了 node:crypto）。src/ 不可以 import 這個檔案。
 * 🛑 選配：只有老師明確要求時才呼叫；不在生成流程裡自動執行。
 */

import { createHash } from "node:crypto";
import type { DeepSeekMessage } from "./deepseek.js";
import type { ExpressionUpgradeOutput } from "./expressionContract.js";
import {
  REVIEW_DIMENSIONS,
  REVIEW_ISSUE_KINDS,
  REVIEW_SCHEMA_VERSION,
  REVIEW_VERDICTS,
  reviewerPayload,
} from "./expressionReviewer.js";

const DIM_LINES = REVIEW_DIMENSIONS.map((d) => `  • ${d.key}（${d.label_zh}，權重 ${Math.round(d.weight * 100)}%）`).join("\n");

const SYSTEM_PROMPT = `
你是資深的台灣高中英文寫作老師，正在審查 AI 為學生作文產生的「進階表達法」教材。
你的工作是替【每一則改寫】打分並指出問題，幫老師快速找出應該刪掉或修改的版本。
你的分數只是給老師的參考，不是正式評分；請誠實、嚴格，不要因為字比較難就給高分。

【五個維度，每個 1–5 分的整數】
${DIM_LINES}

  naturalness：母語人士會不會這樣寫。5 = 完全自然道地；3 = 文法對但有點彆扭或用字不常見；1 = 不自然或錯誤（語序怪、搭配錯、語域不對）。
  transferability：學生能不能把這個改寫裡的表達搬到【其他】學測作文。5 = 學到的片語／句型在很多題目都用得到；3 = 只有部分題目用得到；1 = 只適用這篇作文或沒有可學的東西。
  improvement：和原句比，升級幅度有多大。5 = 明顯更精準、更有畫面或句型更好；3 = 小幅改善；1 = 沒有比較好（同程度換字、只改文法、只加 actually / real）。
  semantic_fidelity：意思和語意強度是否忠於原句。標 preserves_meaning=true 時，可能性（may→will）、範圍（some→all）、情緒（tired→exhausted）、因果、論述強度（I think→it is clear）都不可以改變。
    5 = 完全忠實；3 = 細節或強度有小改變；1 = 意思明顯改變或加了原文沒有的事實。preserves_meaning=false 的版本只要改變有合理說明即可，不要因為「有發展觀點」就扣分。
  level_appropriateness：標的 CEFR 程度是否正確、是否適合這位學生（看「學生目前程度」）。5 = 正好；1 = 明顯不符。

【問題種類 issues（可以多選，沒有就給空陣列）】
${REVIEW_ISSUE_KINDS.map((k) => `  • ${k}`).join("\n")}
  例：
    avoid → reject（標保留原意）           → PARALLEL_SWAP、MEANING_SHIFT
    ban altogether → ban outright          → PARALLEL_SWAP
    she can't return it → she could not return it → CORRECTION_ONLY
    very hot → the heat is unbearable（標保留原意）→ INTENSITY_SHIFT
    I think → I firmly believe（標保留原意）→ INTENSITY_SHIFT
    have tools that previous generations could only dream of at their fingertips → UNNATURAL（語序）
    we had a breakdown in the middle of the road → UNNATURAL（breakdown 有歧義）
    As consumers, we actually have more power than we think → NO_IMPROVEMENT
    同一處兩則只差 instead of imposing / rather than impose → 後面那一則標 NEAR_DUPLICATE
    為了倒裝而倒裝、讀起來不順 → FORCED_ADVANCED_STRUCTURE

【verdict】${REVIEW_VERDICTS.join(" / ")}
  KEEP = 可以直接給學生；REVISE = 有可取之處但需要老師改；DROP = 建議刪除。

【輸出格式】只輸出一個 JSON 物件：
{
  "schema_version": "${REVIEW_SCHEMA_VERSION}",
  "variant_reviews": [
    {
      "variant_ref": "E1-V1",
      "scores": { ${REVIEW_DIMENSIONS.map((d) => `"${d.key}": 4`).join(", ")} },
      "issues": [],
      "verdict": "KEEP",
      "comment_zh": "一句話說明（繁體中文）"
    }
  ],
  "summary_zh": "給老師的整體觀察（1–3 句）"
}
每一則改寫都要評，而且只評一次；不要自己計算加權總分。
`.trim();

export function reviewerMessages(args: {
  essay: string;
  levelHint: string | null;
  output: ExpressionUpgradeOutput;
}): DeepSeekMessage[] {
  const user = [
    args.levelHint ? `【學生目前程度】${args.levelHint}` : null,
    `【學生作文原文】\n${args.essay}`,
    `【要審查的改寫】\n${JSON.stringify(reviewerPayload(args.output))}`,
  ].filter(Boolean).join("\n\n");
  return [
    { role: "system", content: SYSTEM_PROMPT },
    { role: "user", content: user },
  ];
}

export const REVIEWER_PROMPT_VERSION: string = (() => {
  const digest = createHash("sha256").update(SYSTEM_PROMPT, "utf8").digest("hex").slice(0, 12);
  return `${REVIEW_SCHEMA_VERSION}-${digest}`;
})();

export const REVIEWER_CALL_OPTIONS = { temperature: 0.2, maxTokens: 8000 } as const;
