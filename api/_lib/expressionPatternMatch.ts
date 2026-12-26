/**
 * 學習句型比對（M1.1 驗證器修正）
 *
 * 判斷「一段英文是否真的用到某個片語／搭配詞／句型」。原則（2026-12-26 老師確認）：
 *   • 詞形變化不但可以接受，還應該鼓勵——那正是可遷移的證據：
 *       breed → breeds / bred / breeding、run → ran、take → took / taken
 *   • 時態、語態、人稱、助動詞、代名詞、所有格、單複數、冠詞都可以變
 *   • 句型裡的佔位符（sb / sth / one's / S / V / O / N / V-ing / 中文說明 / ...）可以換成任何內容
 *   • 「A／B」「A / B」表示替代選項，用到任一個就算
 *   • 比對成功 ≠ 英文自然、語意正確；那部分仍由 Reviewer 或老師確認
 *   • 程式判斷不了 → UNCERTAIN（交給老師看），不要直接退回
 *
 * 回傳三種結果：
 *   MATCH      所有固定片段依序出現（允許詞形變化、片段內插入少量字）
 *   UNCERTAIN  核心字有一部分出現、或順序不同（被動、倒裝）——程式無法確定
 *   NONE       核心字幾乎都沒出現——確定沒有用到
 *
 * ⚠️ 本檔不可以 import node:*——前端會載入它。
 */

import { tokens } from "./expressionTokens.js";

export type PatternMatch = "MATCH" | "UNCERTAIN" | "NONE";

// ── 詞形還原 ────────────────────────────────────────────────

const IRREGULAR: Record<string, string> = {
  has: "have", having: "have", does: "do", went: "go", gone: "go", took: "take", taken: "take", did: "do", done: "do", made: "make", had: "have",
  was: "be", were: "be", is: "be", are: "be", am: "be", been: "be", being: "be", "'s": "be", "'re": "be", "'m": "be",
  gave: "give", given: "give", got: "get", gotten: "get", came: "come", saw: "see", seen: "see", kept: "keep",
  left: "leave", felt: "feel", found: "find", brought: "bring", thought: "think", told: "tell", said: "say",
  ran: "run", began: "begin", begun: "begin", became: "become", spent: "spend", built: "build", held: "hold",
  met: "meet", paid: "pay", lost: "lose", won: "win", wore: "wear", worn: "wear", grew: "grow", grown: "grow",
  knew: "know", known: "know", drew: "draw", drawn: "draw", fell: "fall", fallen: "fall", broke: "break",
  broken: "break", chose: "choose", chosen: "choose", wrote: "write", written: "write", taught: "teach",
  caught: "catch", bought: "buy", sought: "seek", led: "lead", meant: "mean", stood: "stand",
  understood: "understand", bred: "breed", fed: "feed", fled: "flee", shed: "shed", struck: "strike",
  stricken: "strike", sent: "send", lent: "lend", bent: "bend", slept: "sleep", swept: "sweep", wept: "weep",
  sold: "sell", heard: "hear", laid: "lay", lay: "lie", lain: "lie", lied: "lie", lies: "lie", lying: "lie",
  rose: "rise", risen: "rise", shook: "shake", shaken: "shake", spoke: "speak", spoken: "speak", stole: "steal",
  stolen: "steal", forgot: "forget", forgotten: "forget", forgave: "forgive", forgiven: "forgive", hid: "hide",
  hidden: "hide", bit: "bite", bitten: "bite", rode: "ride", ridden: "ride", drove: "drive", driven: "drive",
  threw: "throw", thrown: "throw", flew: "fly", flown: "fly", ate: "eat", eaten: "eat", drank: "drink",
  drunk: "drink", sang: "sing", sung: "sing", swam: "swim", swum: "swim", woke: "wake", woken: "wake",
  dealt: "deal", dug: "dig", hung: "hang", stuck: "stick", spun: "spin", "won't": "will", "wouldn't": "would",
  "can't": "can", "couldn't": "could", "don't": "do", "doesn't": "do", "didn't": "do", "isn't": "be", "aren't": "be",
  "wasn't": "be", "weren't": "be", "hasn't": "have", "haven't": "have", "hadn't": "have",
  children: "child", people: "person", men: "man", women: "woman", feet: "foot", teeth: "tooth", lives: "life",
  wives: "wife", knives: "knife", leaves: "leaf", mice: "mouse", geese: "goose",
};

/** 代名詞與所有格歸成同一類：support one's family ↔ support our family；help sb ↔ help them */
const POSSESSIVE = new Set(["my", "your", "his", "her", "its", "our", "their", "one's", "ones", "sb's", "someone's", "somebody's"]);
const OBJECT_PRONOUN = new Set(["me", "you", "him", "her", "it", "us", "them"]);
const REFLEXIVE = new Set(["myself", "yourself", "himself", "herself", "itself", "ourselves", "yourselves", "themselves", "oneself"]);
/** 冠詞與數量限定詞可以隨用法變動 */
const DROPPABLE = new Set(["a", "an", "the"]);

/**
 * 一個字可能的原形（取聯集再比對，比單一詞形還原穩定）：
 *   breed / breeds / bred / breeding → 都含 "breed"；take / took / taken / taking → 都含 "take"
 */
export function forms(word: string): Set<string> {
  const w = word.toLowerCase().replace(/'s$/, "");
  const out = new Set<string>([w]);
  if (POSSESSIVE.has(word.toLowerCase())) return new Set(["<poss>"]);
  if (REFLEXIVE.has(w)) return new Set(["<refl>"]);
  if (OBJECT_PRONOUN.has(w)) return new Set(["<obj>"]);
  if (IRREGULAR[w]) out.add(IRREGULAR[w]);
  const strip = (suffix: string, add = "") => { if (w.length > suffix.length + 1 && w.endsWith(suffix)) out.add(w.slice(0, -suffix.length) + add); };
  strip("s"); strip("es"); strip("ies", "y"); strip("ied", "y"); strip("ed"); strip("d"); strip("ing"); strip("ing", "e");
  for (const f of [...out]) {
    if (/([bdgmnprtl])\1$/.test(f) && f.length > 3) out.add(f.slice(0, -1)); // running → runn → run
    if (f.endsWith("ie")) out.add(f.slice(0, -2) + "y");                     // lying → ly? 由不規則表處理
  }
  return out;
}

/** 保留給舊呼叫端：取一個代表形式 */
export function lemma(word: string): string {
  const f = forms(word);
  const w = word.toLowerCase();
  if (f.has("<poss>") || f.has("<refl>") || f.has("<obj>")) return [...f][0];
  return IRREGULAR[w] ?? [...f].sort((a, b) => a.length - b.length)[0];
}

function textLemmas(text: string): Set<string>[] {
  return tokens(text).filter((w) => !DROPPABLE.has(w)).map(forms);
}

// ── 句型解析 ────────────────────────────────────────────────

/** 佔位符：這個位置可以放任何內容 */
const PLACEHOLDER_WORD = /^(?:sb\.?|sth\.?|someone|somebody|something|one's|oneself|sb's|someone's|s|v|o|n|vi|vt|adj\.?|adjective|adv\.?|adverb|noun|verb|subject|object|v-ing|ving|v-ed|doing|p\.?p\.?|to-v|a|b|x|y|clause|n\.?|o\.?)$/i;
const CJK = /[\u3400-\u9fff]/;
const ELLIPSIS = /^(?:\.{2,}|…+)$/;

type Token = { kind: "word"; alts: string[] } | { kind: "gap" };

/** 一個「替代版本」是一串 Token；gap 代表可以放任何內容 */
type Sequence = Token[];

/** 把一段文字切成 Token（處理佔位符、中文、刪節號、字層級的 A／B） */
function tokenizePatternPart(part: string): Sequence {
  const out: Sequence = [];
  const pieces = part
    .replace(/[（(][^）)]*[）)]/g, " _GAP_ ")            // 括號內是補充說明
    .replace(/\[[^\]]*\]/g, " _GAP_ ")                  // [ ] 是可換的位置
    .replace(/(\.{2,}|…+)/g, " $1 ")
    .replace(/\+/g, " _GAP_ ")
    .split(/\s+/)
    .filter(Boolean);
  for (const raw of pieces) {
    if (raw === "_GAP_" || ELLIPSIS.test(raw) || CJK.test(raw)) { pushGap(out); continue; }
    const words = raw.split(/[／/]/).map((w) => w.replace(/^[^A-Za-z']+|[^A-Za-z'.-]+$/g, "")).filter(Boolean);
    if (words.length === 0) { pushGap(out); continue; }
    const real = words.filter((w) => !PLACEHOLDER_WORD.test(w));
    if (real.length < words.length) { pushGap(out); if (real.length === 0) continue; }
    const alts = [...new Set(real.flatMap((w) => tokens(w)).filter((w) => !DROPPABLE.has(w)))];
    if (alts.length === 0) continue;
    // 多字的單一 piece（例如 time-consuming 被 tokens 拆開）→ 依序加入
    if (real.length === 1 && alts.length > 1) for (const a of alts) out.push({ kind: "word", alts: [a] });
    else out.push({ kind: "word", alts });
  }
  return out;
}

function pushGap(seq: Sequence) {
  if (seq.length > 0 && seq[seq.length - 1].kind === "gap") return;
  seq.push({ kind: "gap" });
}

/**
 * 一個句型可能有多種讀法，全部列出來，用到任一種就算：
 *   1. 整段用 / ／ 切成「片語層級」的替代：cut fares / lower fares、be soaked／get soaked
 *   2. 字層級的替代：this argument／idea does not hold
 * 兩種讀法都試，避免猜錯斜線的範圍。
 */
export function patternReadings(pattern: string): Sequence[] {
  const readings: Sequence[] = [];
  const add = (s: Sequence) => { if (s.some((t) => t.kind === "word")) readings.push(s); };
  add(tokenizePatternPart(pattern)); // 字層級
  // 片語層級：依「+」分段，每段內用斜線切成替代，各段組合（最多 16 種）
  const segments = pattern.split("+");
  let combos: string[][] = [[]];
  for (const seg of segments) {
    const alts = seg.split(/[／/]/).map((x) => x.trim()).filter(Boolean);
    const next: string[][] = [];
    for (const c of combos) for (const a of alts.length ? alts : [""]) next.push([...c, a]);
    combos = next.slice(0, 16);
  }
  if (combos.length > 1) for (const c of combos) add(tokenizePatternPart(c.join(" + ")));
  // 整句層級：step into + sb's shoes／see the world through + sb's eyes。只收至少兩個實字的部分，避免單字（time）就算數
  const whole = pattern.split(/[／/]/).map((x) => x.trim());
  if (whole.length > 1) for (const w of whole) {
    const seq = tokenizePatternPart(w);
    if (seq.filter((t) => t.kind === "word").length >= 2) add(seq);
  }
  return readings;
}

// ── 比對 ────────────────────────────────────────────────────

/** 片段內允許插入的字數（助動詞、副詞、not、形容詞：can breed、has really stayed、take a heavy toll） */
const MAX_INNER_GAP = 3;

/** 功能字：不算「核心字」 */
const FUNCTION_WORDS = new Set([
  "to", "of", "in", "on", "at", "for", "with", "by", "from", "into", "onto", "as", "and", "or", "but", "that",
  "be", "do", "have", "<poss>", "<obj>", "<refl>", "it", "this", "there", "not", "so", "than", "is", "will", "can",
]);

function fragmentsOf(seq: Sequence): Token[][] {
  const frags: Token[][] = [[]];
  for (const t of seq) {
    if (t.kind === "gap") { if (frags[frags.length - 1].length) frags.push([]); }
    else frags[frags.length - 1].push(t);
  }
  return frags.filter((f) => f.length > 0);
}

/** 句型裡的字（alts 任一）是否等於文中的字（比對可能原形的聯集） */
function wordHit(alts: string[], f: Set<string>): boolean {
  return alts.some((a) => { for (const x of forms(a)) if (f.has(x)) return true; return false; });
}

function matchSequence(seq: Sequence, t: Set<string>[]): boolean {
  const frags = fragmentsOf(seq);
  if (frags.length === 0) return false;
  let cursor = 0;
  for (const frag of frags) {
    let end = -1;
    for (let start = cursor; start < t.length && end < 0; start += 1) {
      if (frag[0].kind !== "word" || !wordHit(frag[0].alts, t[start])) continue;
      let pos = start, ok = true;
      for (let k = 1; k < frag.length; k += 1) {
        const want = frag[k] as { kind: "word"; alts: string[] };
        let next = pos + 1, gap = 0;
        while (next < t.length && !wordHit(want.alts, t[next]) && gap < MAX_INNER_GAP) { next += 1; gap += 1; }
        if (next >= t.length || !wordHit(want.alts, t[next])) { ok = false; break; }
        pos = next;
      }
      if (ok) end = pos;
    }
    if (end < 0) return false;
    cursor = end + 1;
  }
  return true;
}

function coreWords(seq: Sequence): string[][] {
  return seq
    .filter((t): t is { kind: "word"; alts: string[] } => t.kind === "word")
    .filter((t) => !t.alts.every((a) => [...forms(a)].some((x) => FUNCTION_WORDS.has(x))))
    .map((t) => t.alts);
}

export interface PatternMatchDetail {
  result: PatternMatch;
  /** 有出現的核心字比例（UNCERTAIN / NONE 時給老師參考） */
  coreCoverage: number;
}

/**
 * 判斷 text 是否用到 pattern（可以同時給多個寫法，例如 text_en 與 reusable_pattern，任一個 MATCH 就算）
 */
export function matchPattern(patterns: string | string[], text: string): PatternMatchDetail {
  const list = (Array.isArray(patterns) ? patterns : [patterns]).filter((p) => p && p.trim());
  const t = textLemmas(text);
  let bestCoverage = 0;
  let judged = false;
  for (const p of list) {
    for (const seq of patternReadings(p)) {
      if (matchSequence(seq, t)) return { result: "MATCH", coreCoverage: 1 };
      const core = coreWords(seq);
      if (core.length === 0) continue;
      judged = true;
      const hit = core.filter((alts) => t.some((f) => wordHit(alts, f))).length;
      bestCoverage = Math.max(bestCoverage, hit / core.length);
    }
  }
  // 核心字有一半以上出現（順序不同、被動、倒裝、換了說法）→ 程式無法確定
  // 句型只有符號、沒有實字（例如 ..., V-ing ...）→ 程式判斷不了
  if (!judged || bestCoverage >= 0.5) return { result: "UNCERTAIN", coreCoverage: bestCoverage };
  return { result: "NONE", coreCoverage: bestCoverage };
}

/** 句型的所有實字（給「例句與原文重複」的檢查排除用） */
export function patternWords(patterns: string[]): Set<string> {
  const out = new Set<string>();
  for (const p of patterns) for (const seq of patternReadings(p)) for (const t of seq) if (t.kind === "word") t.alts.forEach((a) => forms(a).forEach((x) => out.add(x)));
  return out;
}

export { textLemmas };
