/**
 * 寫作教練 —— 送給 DeepSeek 之前的去識別化
 *
 * 送出去的只有：作文題目、題目說明、作文內容、既有批改指出的錯誤原文。
 * 不送學生 id、email、姓名等任何帳號資料（請求本身只有 prompt）。
 *
 * 但學生可能把自己的資料寫進作文裡（署名、email、電話）。這一支把這些換成佔位字：
 *   email         → [email]
 *   台灣手機／市話 → [電話]
 *   學生自己的姓名（帳號上的顯示名稱）→ [姓名]
 *
 * 換掉之後的內容同時用於生成與驗證（驗證比對的原句也是換過的版本），
 * 所以老師在審核頁看到的原句會出現佔位字——這是刻意的，不是錯誤。
 */
import type { ExpressionEssayInput } from "./expressionPrompts.js";

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
// 手機：09xx-xxx-xxx、+886 9xx xxx xxx；市話：0x-xxxx-xxxx、(0x)xxxxxxx
const MOBILE = /(?:\+?886[-\s]?|0)9\d{2}[-\s]?\d{3}[-\s]?\d{3}/g;
const LANDLINE = /\(?0\d{1,2}\)?[-\s]?\d{3,4}[-\s]?\d{4}(?!\d)/g;

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** 姓名的比對：拉丁字母用字邊界、區分大小寫（避免 "Max" 吃掉 "to the max"）；中文直接比對 */
function nameRegex(name: string): RegExp | null {
  const n = name.trim();
  if (n.length < 2) return null;
  if (/^[\p{Script=Latin}\s.'-]+$/u.test(n)) {
    if (n.length < 3) return null; // 兩個字母的英文名太容易誤傷
    return new RegExp(`(?<![\\p{L}])${escapeRe(n)}(?![\\p{L}])`, "gu");
  }
  return new RegExp(escapeRe(n), "g");
}

export interface RedactionResult {
  text: string;
  emails: number;
  phones: number;
  names: number;
}

export function redactText(text: string, names: readonly string[]): RedactionResult {
  let emails = 0, phones = 0, nameHits = 0;
  let out = text.replace(EMAIL, () => { emails += 1; return "[email]"; });
  out = out.replace(MOBILE, () => { phones += 1; return "[電話]"; });
  out = out.replace(LANDLINE, () => { phones += 1; return "[電話]"; });
  // 長的名字先換：「王小明」要在「小明」之前
  const sorted = [...new Set(names.map((n) => n.trim()).filter(Boolean))].sort((a, b) => b.length - a.length);
  for (const n of sorted) {
    const re = nameRegex(n);
    if (!re) continue;
    out = out.replace(re, () => { nameHits += 1; return "[姓名]"; });
  }
  return { text: out, emails, phones, names: nameHits };
}

/**
 * 把一篇作文整理成要送出的輸入。錯誤原文也一起去識別化，並且只留下仍然逐字出現在作文裡的
 * （prompt 要求錯誤原文必須是作文的子字串）。
 */
export function redactEssayInput(
  essay: ExpressionEssayInput,
  names: readonly string[],
): { essay: ExpressionEssayInput; redactions: number } {
  const title = redactText(essay.title, names);
  const topic = essay.topic ? redactText(essay.topic, names) : null;
  const content = redactText(essay.content, names);
  const quotes = essay.knownErrorQuotes
    .map((q) => redactText(q, names).text)
    .filter((q) => q.trim().length > 0 && content.text.includes(q));
  const redactions = [title, topic, content].reduce((n, r) => n + (r ? r.emails + r.phones + r.names : 0), 0);
  return {
    essay: { title: title.text, topic: topic?.text ?? null, content: content.text, knownErrorQuotes: [...new Set(quotes)], levelHint: essay.levelHint },
    redactions,
  };
}
