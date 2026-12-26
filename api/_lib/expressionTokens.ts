/**
 * 英文比對用的基本文字工具（純函式，前後端共用）。
 * 從 expressionContract.ts 拆出來，讓 expressionChecks.ts 可以使用而不形成循環 import。
 *
 * ⚠️ 本檔不可以 import node:*——前端會載入它。
 */

/** 比對用：小寫、去標點、空白正規化 */
export function normaliseEn(s: string): string {
  return s
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^a-z0-9' ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function tokens(s: string): string[] {
  const n = normaliseEn(s);
  return n ? n.split(" ") : [];
}


const IRREGULAR: Record<string, string> = {
  went: "go", gone: "go", goes: "go", took: "take", taken: "take", did: "do", does: "do", done: "do",
  made: "make", had: "have", has: "have", was: "be", were: "be", is: "be", are: "be", am: "be", been: "be", being: "be",
  gave: "give", given: "give", got: "get", gotten: "get", came: "come", saw: "see", seen: "see", kept: "keep",
  left: "leave", felt: "feel", found: "find", brought: "bring", thought: "think", told: "tell", said: "say",
  ran: "run", began: "begin", begun: "begin", became: "become", spent: "spend", built: "build", held: "hold",
  met: "meet", paid: "pay", lost: "lose", won: "win", wore: "wear", worn: "wear", grew: "grow", grown: "grow",
  knew: "know", known: "know", drew: "draw", drawn: "draw", fell: "fall", fallen: "fall", broke: "break",
  broken: "break", chose: "choose", chosen: "choose", wrote: "write", written: "write", taught: "teach",
  caught: "catch", bought: "buy", sought: "seek", led: "lead", meant: "mean", stood: "stand", understood: "understand",
};

export function lemmaLite(word: string): string {
  let s = IRREGULAR[word] ?? word;
  if (s.length > 4 && /ie[sd]$/.test(s)) return s.slice(0, -3) + "y";
  if (s.length > 5 && s.endsWith("ing")) s = s.slice(0, -3);
  else if (s.length > 4 && s.endsWith("ed")) s = s.slice(0, -2);
  else if (s.length > 4 && /(sses|shes|ches|xes|zes)$/.test(s)) s = s.slice(0, -2);
  else if (s.length > 3 && s.endsWith("s") && !s.endsWith("ss")) s = s.slice(0, -1);
  if (/([bdgmnprt])\1$/.test(s)) s = s.slice(0, -1);
  if (s.length > 3 && s.endsWith("e")) s = s.slice(0, -1);
  return s;
}

