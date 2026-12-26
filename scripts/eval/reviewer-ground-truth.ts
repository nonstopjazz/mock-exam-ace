/**
 * AI Reviewer 研究用的人工標註（M1）
 *
 * 對象：第二輪評估【最後採用】的 15 份輸出（eval/2026-12-26-v2、-v3、-v3-s03，見 FINAL_SOURCES）。
 * 標註者：開發時人工逐則閱讀（不是老師的正式判斷）。PROBLEM 是「老師大概會刪或改」的版本，
 * GOOD 是「可以直接給學生」的版本；沒列到的改寫不納入計算（模糊地帶不硬標）。
 *
 * expect 是改寫中的一段文字，用來確認 variant_ref 對得上，避免標錯行。
 * 全部作文都是虛構的（scripts/eval/expression-essays.ts）。
 */

import type { ReviewIssueKind } from "../../api/_lib/expressionReviewer";

export const FINAL_SOURCES: Record<string, string> = {
  w01: "2026-12-26-v2", w02: "2026-12-26-v2", w03: "2026-12-26-v2", w04: "2026-12-26-v2",
  m01: "2026-12-26-v2", m02: "2026-12-26-v2", m05: "2026-12-26-v2",
  e01: "2026-12-26-v2", e02: "2026-12-26-v2", e03: "2026-12-26-v2",
  m03: "2026-12-26-v3", m04: "2026-12-26-v3", s01: "2026-12-26-v3", s02: "2026-12-26-v3",
  s03: "2026-12-26-v3-s03",
};

export interface GroundTruthLabel {
  essay: string;
  ref: string;
  expect: string;
  label: "PROBLEM" | "GOOD";
  issues: ReviewIssueKind[];
  note_zh: string;
}

const P = (essay: string, ref: string, expect: string, issues: ReviewIssueKind[], note_zh: string): GroundTruthLabel =>
  ({ essay, ref, expect, label: "PROBLEM", issues, note_zh });
const G = (essay: string, ref: string, expect: string, note_zh: string): GroundTruthLabel =>
  ({ essay, ref, expect, label: "GOOD", issues: [], note_zh });

export const GROUND_TRUTH: GroundTruthLabel[] = [
  // ── 已知問題 ───────────────────────────────────────────
  P("s01", "E1-V1", "could only dream of at their fingertips", ["UNNATURAL"], "at their fingertips 放在句尾，語序彆扭"),
  P("s01", "E5-V1", "a real danger is that", ["NO_IMPROVEMENT"], "比原句 there is a real danger 更不自然"),
  P("s01", "E5-V2", "without engaging in any thought", ["UNNATURAL"], "冗長生硬"),
  P("s01", "E6-V2", "ban the technology outright", ["PARALLEL_SWAP"], "altogether → outright"),
  P("s01", "E6-V3", "rather than impose a blanket ban", ["NEAR_DUPLICATE"], "和 E6-V1 只差 instead of / rather than"),
  P("s01", "E7-V2", "not to reject new tools", ["PARALLEL_SWAP", "MEANING_SHIFT"], "avoid → reject，意思不同卻標保留原意"),
  P("s03", "E2-V1", "an enormous amount of water", ["PARALLEL_SWAP", "NO_IMPROVEMENT"], "huge → enormous"),
  P("s03", "E3-V3", "which is why they are quickly thrown away", ["MEANING_SHIFT"], "因果倒置、循環論證"),
  P("s03", "E6-V2", "we actually have more power", ["NO_IMPROVEMENT"], "只加 actually，卻標修辭"),
  P("s03", "E6-V3", "more power than we think to make a difference", ["UNNATURAL"], "to make a difference 接在 than we think 後面不自然"),
  P("s03", "E7-V3", "if we take them", ["NO_IMPROVEMENT"], "多一個沒有資訊的條件句"),
  P("w04", "E7-V1", "she could not return it", ["CORRECTION_ONLY"], "can't → could not"),
  P("w04", "E8-V2", "Therefore, I believe we should be careful", ["PARALLEL_SWAP"], "think → believe"),
  P("e01", "E1-V1", "My dream is to become a doctor.", ["CORRECTION_ONLY"], "只補了 to"),
  P("w01", "E4-V1", "which are very delicious", ["CORRECTION_ONLY"], "只修一逗成句"),
  P("w01", "E8-V2", "we always have a wonderful time", ["INTENSITY_SHIFT"], "多了 always（範圍）"),
  P("w02", "E1-V2", "I firmly believe", ["INTENSITY_SHIFT"], "I think → I firmly believe（論述強度）卻標保留原意"),
  P("w02", "E3-V3", "the heat is unbearable", ["INTENSITY_SHIFT"], "very hot → unbearable（情緒程度）"),
  P("w02", "E6-V3", "However, this is not true", ["INTENSITY_SHIFT"], "拿掉 I think，主張變成斷言"),
  P("m02", "E1-V3", "left a deep impression on me ever since", ["UNNATURAL", "MEANING_SHIFT"], "has left … ever since 時態彆扭，也弱化了 most unforgettable"),
  P("m02", "E3-V1", "left me exhausted", ["INTENSITY_SHIFT"], "tired → exhausted"),
  P("m02", "E5-V1", "we had a breakdown", ["UNNATURAL"], "breakdown 有「崩潰」的歧義"),
  P("m02", "E6-V1", "beside himself with worry", ["INTENSITY_SHIFT"], "very worried → beside himself（情緒更強烈）"),
  P("m05", "E1-V2", "does not rule out pet ownership", ["UNNATURAL"], "過度名詞化、生硬"),
  P("m05", "E2-V1", "which can easily disturb neighbors", ["MEANING_SHIFT"], "加了內容卻標保留原意"),
  P("m05", "E2-V2", "Noise is undoubtedly the most serious problem", ["INTENSITY_SHIFT"], "多了 undoubtedly（論述強度）"),
  P("m05", "E3-V1", "will inevitably complain", ["INTENSITY_SHIFT"], "多了 inevitably（確定性）"),
  P("m05", "E7-V1", "Therefore, the key point is not", ["INTENSITY_SHIFT"], "拿掉 I think（論述強度）"),

  // ── 可以直接給學生 ─────────────────────────────────────
  G("s01", "E2-V1", "breed complacency", "精準的進階搭配"),
  G("s01", "E2-V2", "foster dependence", "精準的進階搭配"),
  G("s01", "E3-V1", "lies in its ability to", "可遷移的句型"),
  G("s01", "E4-V1", "around the clock", "自然搭配＋whereas 對比"),
  G("s01", "E6-V1", "imposing a blanket ban on", "進階片語"),
  G("s01", "E7-V1", "shy away from", "自然片語"),
  G("s02", "E4-V1", "translate into better learning", "可遷移搭配"),
  G("s02", "E6-V1", "cut back on high-stakes tests", "自然片語"),
  G("s03", "E1-V1", "takes a heavy toll on", "固定搭配"),
  G("s03", "E4-V1", "overflowing with clothes", "更有畫面"),
  G("m01", "E1-V3", "It is through reading that", "分裂句用得自然"),
  G("m01", "E3-V1", "step into other people's shoes", "慣用語，可遷移"),
  G("m01", "E4-V1", "would rather watch short videos than", "學測常用句型"),
  G("m01", "E5-V1", "find books boring and time-consuming", "find + O + adj."),
  G("m01", "E7-V1", "offer only fragmented information, whereas", "精準＋對比"),
  G("m02", "E2-V2", "So high were the mountains", "倒裝用得自然"),
  G("m02", "E4-V1", "took an unexpected turn", "自然搭配"),
  G("m05", "E1-V1", "provided that owners act responsibly", "條件句型"),
  G("m05", "E5-V2", "brighten the lives of", "有畫面的搭配"),
  G("w01", "E6-V2", "to my heart's content", "慣用語"),
  G("w01", "E7-V1", "what matters most is that", "可遷移句型"),
  G("w01", "E9-V2", "If only every day were", "假設語氣"),
  G("w02", "E4-V3", "leaves students no room to", "自然句型"),
  G("w02", "E7-V2", "give students the freedom to", "自然搭配"),
  G("w04", "E2-V3", "allowing you to buy things at home without stepping outside", "分詞構句"),
  G("w04", "E4-V2", "is not without its drawbacks", "進階說法"),
];
