/**
 * Writing Coach M1 —— 教師推薦（必學表達）與學生學習清單（純函式，前後端共用）
 *
 * 老師在審核畫面：
 *   1. 把一則改寫或一個學習單位標成「推薦」，其中最重要的標成「必學」
 *   2. 每篇作文推薦 3–10 項（發布時檢查）
 *   3. 可以改寫推薦項目的繁中說明與例句（只改推薦這一層，不動 AI 原始輸出）
 *   4. 發布後，學生端出現「老師推薦的學習清單」，每一項都有「老師推薦／必學」標記，可收藏到寫作筆記
 *   5. 產生可以複製到 LINE 的訊息草稿（🛑 只產生文字，不傳送）
 *
 * 資料庫語意見 supabase/migrations/create_writing_expression_1_tables.sql 的 writing_expression_recommendations
 * 與 2_rpcs.sql 的 admin_recommend / admin_update_recommendation / admin_publish。
 *
 * ⚠️ 本檔不可以 import node:*——前端會載入它。
 */

export const RECOMMENDATION_COUNT = { min: 3, max: 10 } as const;
export const RECOMMENDATION_EXAMPLE_MAX = 3;
export const RECOMMENDATION_EXPLANATION_MAX = 400;

export const RECOMMENDATION_PRIORITIES = ["MUST_LEARN", "RECOMMENDED"] as const;
export type RecommendationPriority = (typeof RECOMMENDATION_PRIORITIES)[number];
export const RECOMMENDATION_PRIORITY_LABEL_ZH: Record<RecommendationPriority, string> = {
  MUST_LEARN: "必學",
  RECOMMENDED: "老師推薦",
};

export type RecommendationTarget = "VARIANT" | "LEARNABLE";

export interface RecommendationExample {
  example_en: string;
  translation_zh: string;
}

export interface Recommendation {
  id: string;
  target_type: RecommendationTarget;
  target_id: string;
  priority: RecommendationPriority;
  position: number;
  /** 老師版的繁中說明（預設帶入 AI 的 teaching_point_zh 或 pattern_explanation_zh） */
  explanation_zh: string;
  /** 老師版的例句（預設帶入學習單位的 transfer_examples；改寫則是空的） */
  examples: RecommendationExample[];
  /** 老師是否改過說明或例句 */
  edited: boolean;
}

const CJK = /[\u3400-\u9fff]/;

/** 老師編輯推薦內容時的檢查（與 SQL 的 CHECK 相同） */
export function recommendationEditError(r: Pick<Recommendation, "explanation_zh" | "examples">): string | null {
  const ex = r.explanation_zh.trim();
  if (!ex) return "說明不可空白";
  if (!CJK.test(ex)) return "說明請用繁體中文";
  if (ex.length > RECOMMENDATION_EXPLANATION_MAX) return `說明最多 ${RECOMMENDATION_EXPLANATION_MAX} 字`;
  if (r.examples.length > RECOMMENDATION_EXAMPLE_MAX) return `例句最多 ${RECOMMENDATION_EXAMPLE_MAX} 句`;
  for (const e of r.examples) {
    if (!e.example_en.trim()) return "例句的英文不可空白";
    if (!e.translation_zh.trim()) return "例句要附中文翻譯";
  }
  return null;
}

/** 發布前的檢查。回傳 null 代表可以發布 */
export function recommendationPublishError(recs: readonly Pick<Recommendation, "priority">[]): string | null {
  if (recs.length < RECOMMENDATION_COUNT.min) return `至少要推薦 ${RECOMMENDATION_COUNT.min} 項才能發布（目前 ${recs.length} 項）`;
  if (recs.length > RECOMMENDATION_COUNT.max) return `最多推薦 ${RECOMMENDATION_COUNT.max} 項（目前 ${recs.length} 項）`;
  return null;
}

/** 必學在前，其餘依老師排的順序 */
export function sortRecommendations<T extends Pick<Recommendation, "priority" | "position">>(recs: readonly T[]): T[] {
  return [...recs].sort((a, b) =>
    (a.priority === b.priority ? 0 : a.priority === "MUST_LEARN" ? -1 : 1) || a.position - b.position);
}

/** 學生學習清單的一項（學生端看到的樣子） */
export interface LearningListEntry {
  recommendation_id: string;
  target_type: RecommendationTarget;
  target_id: string;
  priority: RecommendationPriority;
  /** 要學的表達：學習單位用 reusable_pattern／text_en，改寫用整句 */
  headline_en: string;
  meaning_zh: string;
  explanation_zh: string;
  examples: RecommendationExample[];
  /** 出自哪一句原句（讓學生知道是從自己的作文學來的） */
  source_quote: string;
  /** 改寫的整句（學習單位的話是來源改寫），給學生看原句怎麼升級 */
  upgraded_sentence_en: string | null;
  usage_constraints: string[];
}

// ─────────────────────────────────────────────────────────────
// LINE 訊息草稿
// ─────────────────────────────────────────────────────────────

export const LINE_MESSAGE_LIMIT = 5000;

export interface LearningListLineInput {
  /** 老師自己輸入的稱呼；不給就用「同學」。不放學號、email、分數 */
  studentName: string | null;
  essayTitle: string;
  teacherNote: string | null;
  entries: readonly Pick<LearningListEntry, "priority" | "headline_en" | "meaning_zh" | "explanation_zh" | "examples">[];
}

/**
 * 把學習清單整理成 LINE 訊息草稿。
 *
 * 🛑 只產生文字，不傳送。老師按「複製」後自己貼到 LINE。
 *   • 只用老師輸入的稱呼（預設「同學」），不放學號、email、分數、作文全文
 *   • 每一項只放第一句例句，避免訊息太長
 *   • LINE 一則訊息上限 5000 字；超過就截斷並註明「其餘請到網站查看」
 */
export function buildLearningListLineDraft(input: LearningListLineInput): string {
  const name = input.studentName?.trim() || "同學";
  const lines: string[] = [`${name}你好：`, `這是你作文〈${input.essayTitle}〉的寫作學習清單，老師挑了 ${input.entries.length} 個值得帶走的表達。`];
  if (input.teacherNote?.trim()) lines.push("", `老師的話：${input.teacherNote.trim()}`);
  const sorted = [...input.entries].sort((a, b) => (a.priority === b.priority ? 0 : a.priority === "MUST_LEARN" ? -1 : 1));
  sorted.forEach((e, i) => {
    const tag = e.priority === "MUST_LEARN" ? "【必學】" : "";
    lines.push("", `${i + 1}. ${tag}${e.headline_en}`, `\u3000${e.meaning_zh}`);
    if (e.explanation_zh.trim()) lines.push(`\u3000${e.explanation_zh.trim()}`);
    const ex = e.examples[0];
    if (ex) lines.push(`\u3000例：${ex.example_en}`, `\u3000\u3000${ex.translation_zh}`);
  });
  lines.push("", "完整說明、更多例句與收藏功能，請到網站的作文頁查看。下次寫作文時試著用用看！");
  const text = lines.join("\n");
  if (text.length <= LINE_MESSAGE_LIMIT) return text;
  const tail = "\n…（內容較多，其餘請到網站查看）";
  return text.slice(0, LINE_MESSAGE_LIMIT - tail.length) + tail;
}
