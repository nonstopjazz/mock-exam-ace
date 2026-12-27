/**
 * 把老師挑選的進階表達整理成 LINE 訊息草稿。
 *
 * 🛑 只產生文字，不傳送。M0 沒有任何 LINE 串接——老師按「複製」後自己貼上。
 *    之後的 Teaching Concierge 會把這份草稿放進審核佇列（見 05_TEACHING_CONCIERGE.md）。
 *
 * 規則：
 *   • 只用學生的稱呼（不放學號、email、分數）
 *   • 每一處最多列 2 則，避免一則訊息太長
 *   • LINE 一則訊息上限 5000 字；超過就截斷並註明「其餘請到網站查看」
 */

import { UPGRADE_TYPE_LABEL_ZH, type UpgradeType } from "./expressionContract";

export interface LineDraftInput {
  studentName: string;
  essayTitle: string;
  teacherNote: string | null;
  items: Array<{ source_quote: string; variants: Array<{ rewrite_en: string; translation_zh: string; upgrade_type: UpgradeType }> }>;
  learnables: Array<{ text_en: string; meaning_zh: string }>;
}

export const LINE_MESSAGE_LIMIT = 5000;
const PER_ITEM = 2;

export function buildLineDraft(input: LineDraftInput): string {
  const lines: string[] = [];
  lines.push(`${input.studentName} 你好：`);
  lines.push(`這是你這次作文〈${input.essayTitle}〉的進階表達練習 ✍️`);
  if (input.teacherNote) lines.push("", `老師的話：${input.teacherNote}`);

  input.items.forEach((it, i) => {
    lines.push("", `【${i + 1}】你的原句：`, it.source_quote);
    it.variants.slice(0, PER_ITEM).forEach((v) => {
      lines.push(`→ ${v.rewrite_en}`, `\u3000（${UPGRADE_TYPE_LABEL_ZH[v.upgrade_type]}）${v.translation_zh}`);
    });
  });

  if (input.learnables.length > 0) {
    lines.push("", "📌 這次值得收藏的表達：");
    input.learnables.slice(0, 8).forEach((l) => lines.push(`・${l.text_en}\u3000${l.meaning_zh}`));
  }
  lines.push("", "完整說明與收藏功能請到網站打開這篇作文，切換到「進階表達法」。");

  const text = lines.join("\n");
  if (text.length <= LINE_MESSAGE_LIMIT) return text;
  const tail = "\n…（內容較多，其餘請到網站查看）";
  return text.slice(0, LINE_MESSAGE_LIMIT - tail.length) + tail;
}
