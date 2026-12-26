/**
 * Writing Coach M1 —— 改寫品質的程式檢查（純函式，前後端共用）
 *
 * 這一層只做「程式抓得準」的事；抓不準的（自然度、平行替換的細微差別）交給老師與選配的 AI Reviewer。
 * 每一條規則都用 2026-12-26 兩輪評估存下來的 554 則真實改寫校正過，數字見 docs/ai-teaching/M1_FINAL_REPORT.md。
 *
 *   semanticShifts    語意強度：可能性／確定性、數量範圍、情緒程度、因果、論述強度
 *   isCorrectionOnly  只是改文法（差別全是功能詞或同一個字的詞形）
 *   isParallelSwap    同程度的換字（think → believe、danger → risk）
 *   nearDuplicate     同一處兩個版本幾乎一樣
 *   unsupportedClaims 研究、統計、專家說法等原文沒有的「數據型」主張
 *   deviceCounts      倒裝、分裂句、句尾 which 的使用次數
 *
 * ⚠️ 本檔不可以 import node:*——前端會載入它。
 */

import { lemmaLite, normaliseEn, tokens } from "./expressionTokens.js";

// ─────────────────────────────────────────────────────────────
// 語意強度
// ─────────────────────────────────────────────────────────────

export const SEMANTIC_AXES = ["CERTAINTY", "SCOPE", "EMOTION", "CAUSALITY", "STANCE"] as const;
export type SemanticAxis = (typeof SEMANTIC_AXES)[number];

export const SEMANTIC_AXIS_LABEL_ZH: Record<SemanticAxis, string> = {
  CERTAINTY: "可能性與確定性",
  SCOPE: "數量及範圍",
  EMOTION: "情緒程度",
  CAUSALITY: "因果關係",
  STANCE: "論述強度",
};

export interface SemanticShift {
  axis: SemanticAxis;
  direction: "STRONGER" | "WEAKER" | "ADDED";
  /** 給老師看的證據：原句有什麼、改寫多了／少了什麼 */
  evidence: string;
  /**
   * 軟訊號：程式不太有把握（例如拿掉 I think——個人喜好句拿掉 I think 常常沒問題）。
   * 只當旗標給老師看，即使標了 preserves_meaning=true 也不退回。
   */
  soft?: boolean;
  /**
   * M1.1-b：只有情態動詞改變（can／could／may／might → will），沒有加 definitely 這類副詞。
   * 這是細微差異（能力、可能性 → 未來期待或預測），不退回，但也不能當成完全保留原意 → 請老師確認。
   */
  modalOnly?: boolean;
}

/** 期待、希望的語境：I hope we can … ↔ I hope we will … 只差在「能力」和「未來期待」 */
const HOPE_CONTEXT = /\b(?:hope|hopes|hoped|hoping|hopefully|wish|wishes|look forward|looking forward|dream)\b/i;
const MODAL_HEDGES = new Set(["can", "could", "may", "might"]);

/** 片語先比對（長的在前），再比對單字 */
function markers(text: string, list: readonly string[]): Set<string> {
  const t = ` ${normaliseEn(text)} `;
  const found = new Set<string>();
  for (const m of list) {
    if (t.includes(` ${m} `)) found.add(m);
  }
  return found;
}

function minus(a: Set<string>, b: Set<string>): string[] {
  return [...a].filter((x) => !b.has(x));
}

const HEDGES = [
  "may", "might", "could", "can", "perhaps", "maybe", "possibly", "probably", "likely", "seem", "seems",
  "tend to", "tends to", "it is possible", "in some cases",
] as const;
const CERTAIN = [
  "will", "must", "definitely", "certainly", "surely", "undoubtedly", "inevitably", "bound to",
  "guarantee", "guarantees", "guaranteed", "without doubt", "always",
] as const;

const UNIVERSAL = [
  "all", "every", "everyone", "everybody", "everything", "always", "never", "nobody", "no one", "none",
  "nothing",
] as const;
const PARTIAL = [
  "some", "many", "often", "sometimes", "several", "a few", "few", "most", "usually", "a lot of",
  "lots of", "certain", "part of", "in some cases", "a number of",
] as const;
/**
 * 不是「把範圍擴大成全部」的固定說法（2026-12-26 評估校正）：
 * every day 是頻率、all kinds of 是「各式各樣」、of all the trips 是最高級的比較範圍。
 * completely / whole / any 不列入 UNIVERSAL：前兩個是程度，any 多半出現在否定句（without any thought）。
 */
const UNIVERSAL_IDIOMS = [
  "every day", "every time", "every year", "every week", "every morning", "every night", "every single",
  "at all", "after all", "all kinds of", "all sorts of", "all walks of life", "all ages", "of all",
  "above all", "first of all", "all in all",
] as const;

const STRONG_EMOTION = [
  "thrilled", "devastated", "furious", "terrified", "ecstatic", "heartbroken", "overjoyed", "horrified",
  "desperate", "outraged", "miserable", "petrified", "elated", "crushed", "traumatized", "obsessed",
  "unbearable", "unbearably", "exhausted", "drained", "on the verge of", "beside himself", "beside herself",
  "beside myself", "beside themselves", "worried sick", "scared to death", "over the moon", "furiously",
] as const;
/** 加強語氣的副詞。原句已經有 very / so / really 時，換成 deeply / extremely 不算加強（very moved → deeply touched） */
const STRONG_INTENSIFIER = ["extremely", "incredibly", "utterly", "absolutely", "deeply", "terribly", "completely", "totally", "entirely"] as const;
const PLAIN_INTENSIFIER = ["very", "so", "really", "quite", "too", "a lot"] as const;
const MILD_EMOTION = [
  "happy", "sad", "angry", "worried", "upset", "glad", "nervous", "afraid", "scared", "excited",
  "disappointed", "bored", "tired", "unhappy", "a little", "a bit", "slightly",
] as const;

const CAUSAL = [
  "because", "therefore", "thus", "hence", "consequently", "as a result", "as a consequence",
  "lead to", "leads to", "led to", "leading to", "result in", "results in", "resulted in", "resulting in",
  "cause", "causes", "caused", "causing", "due to", "owing to", "thanks to", "so that", "which means",
  "that is why", "this is why", "which is why", "that's why", "contribute to", "contributes to", "give rise to", "gives rise to", "trigger", "triggers",
] as const;

/** 原句用 so / then / or / if 已經表達了因果或條件，改寫換成 therefore / so that 不算「多了因果」 */
const IMPLICIT_CAUSE = /(?:^|[,;]\s*|\.\s+)(?:so|then)\b|\bso (?:i|we|they|he|she|it|you|people|students|the)\b|,\s*or\b|\bif\b|\bwhen\b/i;

const STANCE_STRONG = [
  "there is no doubt", "undeniably", "it is clear that", "it is obvious", "without question", "must",
  "it is essential", "beyond doubt", "no one can deny", "it goes without saying", "there is no denying",
  "clearly", "obviously", "it is undeniable", "firmly believe", "strongly believe", "undoubtedly",
  "unquestionably", "without a doubt",
] as const;
/** 本身就是加強語氣的確定副詞：就算原句沒有 may / might，加上去也是把話說得更滿 */
const CERTAIN_ADVERBS = ["definitely", "certainly", "undoubtedly", "inevitably", "surely", "unquestionably", "without doubt"] as const;
/** 說話者表明「這是我的看法」的標記。改寫把它整個拿掉，主張就變成斷言 */
const OPINION_MARKERS = ["i think", "i believe", "i feel", "in my opinion", "in my view", "personally", "as far as i am concerned"] as const;
/** 改寫仍然保留說話者立場的寫法（I do not think / I doubt / for me …），就不算拿掉看法 */
const STILL_OPINION = /\bi (?:do not |don't |still |firmly |strongly )?(?:think|believe|feel|doubt|see|consider|agree|disagree|argue)\b|\b(?:for|to) me\b|\bin my (?:opinion|view)\b|\bpersonally\b|\bas far as i am concerned\b/i;
const STANCE_WEAK = [
  "i think", "i believe", "i feel", "in my opinion", "maybe", "perhaps", "it seems", "should", "might",
  "personally", "to some extent",
] as const;

function stripIdioms(text: string): string {
  let t = ` ${normaliseEn(text)} `;
  for (const i of UNIVERSAL_IDIOMS) t = t.split(` ${i} `).join(" ");
  return t;
}

/**
 * 改寫相對於原句的語意強度變化。
 * 刻意只抓「多了一個原句沒有的強／弱標記，而且原句對應的標記不見了」——兩邊都有同一個標記時不算。
 */
export function semanticShifts(source: string, rewrite: string): SemanticShift[] {
  const out: SemanticShift[] = [];

  const hS = markers(source, HEDGES), hR = markers(rewrite, HEDGES);
  const cS = markers(source, CERTAIN), cR = markers(rewrite, CERTAIN);
  const certAdded = minus(cR, cS), hedgeDropped = minus(hS, hR);
  const advAdded = minus(markers(rewrite, CERTAIN_ADVERBS), markers(source, CERTAIN_ADVERBS));
  if (certAdded.length > 0 && hedgeDropped.length > 0 && advAdded.length === 0
    && certAdded.every((w) => w === "will") && hedgeDropped.every((w) => MODAL_HEDGES.has(w))) {
    const hope = HOPE_CONTEXT.test(source);
    out.push({
      axis: "CERTAINTY", direction: "STRONGER", soft: true, modalOnly: true,
      evidence: hope
        ? `原句「${hedgeDropped.join("、")}」→ 改寫「will」：在期待語境（hope／wish）中，從「能夠」變成「將會」，差異很小，但不完全相同`
        : `原句「${hedgeDropped.join("、")}」→ 改寫「will」：從能力或可能性，變成對未來的預測，語氣略為肯定`,
    });
  } else if (certAdded.length > 0 && hedgeDropped.length > 0) {
    out.push({ axis: "CERTAINTY", direction: "STRONGER", evidence: `原句「${hedgeDropped.join("、")}」→ 改寫「${certAdded.join("、")}」` });
  } else if (advAdded.length > 0) {
    out.push({ axis: "CERTAINTY", direction: "STRONGER", evidence: `改寫多了「${advAdded.join("、")}」，把話說得更肯定` });
  }
  const hedgeAdded = minus(hR, hS), certDropped = minus(cS, cR);
  if (hedgeAdded.length > 0 && certDropped.length > 0) {
    out.push({ axis: "CERTAINTY", direction: "WEAKER", evidence: `原句「${certDropped.join("、")}」→ 改寫「${hedgeAdded.join("、")}」` });
  }

  // 原句「任何地方」出現過的全稱字都不算新增（every time → with every wash）
  const uS = markers(source, UNIVERSAL), uR = markers(stripIdioms(rewrite), UNIVERSAL);
  const pS = markers(source, PARTIAL), pR = markers(rewrite, PARTIAL);
  const uniAdded = minus(uR, uS);
  if (uniAdded.length > 0 && (minus(pS, pR).length > 0 || uS.size === 0)) {
    out.push({ axis: "SCOPE", direction: "STRONGER", evidence: `改寫多了「${uniAdded.join("、")}」，範圍變成全部／從不` });
  }
  const uniDropped = minus(uS, uR), partAdded = minus(pR, pS);
  if (uniDropped.length > 0 && partAdded.length > 0) {
    out.push({ axis: "SCOPE", direction: "WEAKER", evidence: `原句「${uniDropped.join("、")}」→ 改寫「${partAdded.join("、")}」` });
  }

  const eS = markers(source, STRONG_EMOTION), eR = markers(rewrite, STRONG_EMOTION);
  const emoAdded = minus(eR, eS);
  const iS = markers(source, STRONG_INTENSIFIER), iR = markers(rewrite, STRONG_INTENSIFIER);
  if (markers(source, PLAIN_INTENSIFIER).size === 0) emoAdded.push(...minus(iR, iS));
  if (emoAdded.length > 0) {
    out.push({ axis: "EMOTION", direction: "STRONGER", evidence: `改寫多了強烈的情緒字「${emoAdded.join("、")}」` });
  }
  const mR = markers(rewrite, MILD_EMOTION);
  if (eS.size > 0 && minus(eS, eR).length > 0 && minus(mR, markers(source, MILD_EMOTION)).length > 0) {
    out.push({ axis: "EMOTION", direction: "WEAKER", evidence: `原句的強烈情緒「${minus(eS, eR).join("、")}」被減弱` });
  }

  const kS = markers(source, CAUSAL), kR = markers(rewrite, CAUSAL);
  if (kS.size === 0 && !IMPLICIT_CAUSE.test(source) && kR.size > 0) {
    out.push({ axis: "CAUSALITY", direction: "ADDED", evidence: `原句沒有因果，改寫多了「${[...kR].join("、")}」` });
  }

  const sS = markers(source, STANCE_STRONG), sR = markers(rewrite, STANCE_STRONG);
  const wS = markers(source, STANCE_WEAK), wR = markers(rewrite, STANCE_WEAK);
  const strongAdded = minus(sR, sS).filter((x) => !(CERTAIN_ADVERBS as readonly string[]).includes(x));
  const oS = markers(source, OPINION_MARKERS), oR = markers(rewrite, OPINION_MARKERS);
  if (strongAdded.length > 0 && (minus(wS, wR).length > 0 || oS.size > 0)) {
    out.push({ axis: "STANCE", direction: "STRONGER", evidence: `原句「${[...minus(wS, wR), ...oS].join("、")}」→ 改寫「${strongAdded.join("、")}」` });
  } else if (oS.size > 0 && oR.size === 0 && !STILL_OPINION.test(rewrite)) {
    out.push({ axis: "STANCE", direction: "STRONGER", soft: true, evidence: `拿掉了「${[...oS].join("、")}」，看法變成斷言` });
  }

  return out;
}

// ─────────────────────────────────────────────────────────────
// 只是改文法
// ─────────────────────────────────────────────────────────────

/** 功能詞：冠詞、代名詞、be/do/have、助動詞、介系詞、not。這些字的增減幾乎都是文法修正 */
const FUNCTION_WORDS = new Set([
  "a", "an", "the", "i", "we", "you", "he", "she", "it", "they", "me", "us", "him", "her", "them",
  "my", "our", "your", "his", "its", "their", "be", "do", "have", "not", "can", "will", "may", "shall",
  "to", "of", "in", "on", "at", "for", "with", "by", "from", "about", "into", "than", "that", "there",
  "this", "these", "those", "some", "any", "which", "who",
]);

/** 時態／否定縮寫：could ↔ can、can't ↔ can not。比對前先攤平 */
const MODAL_BASE: Record<string, string[]> = {
  could: ["can"], would: ["will"], might: ["may"], should: ["shall"],
  "can't": ["can", "not"], cannot: ["can", "not"], "couldn't": ["can", "not"], "don't": ["do", "not"],
  "doesn't": ["do", "not"], "didn't": ["do", "not"], "won't": ["will", "not"], "isn't": ["be", "not"],
  "aren't": ["be", "not"], "wasn't": ["be", "not"], "weren't": ["be", "not"], "haven't": ["have", "not"],
  "hasn't": ["have", "not"], "it's": ["it", "be"], "i'm": ["i", "be"], "they're": ["they", "be"], "we're": ["we", "be"],
};

function punctuationSkeleton(s: string): string {
  return s.replace(/[.!?]+\s*$/, "").replace(/[^,;:—–()-]/g, "");
}

function lemmaTokens(s: string): string[] {
  return tokens(s).flatMap((w) => MODAL_BASE[w] ?? [w]).map(lemmaLite);
}

/** 以字為單位的編輯腳本：回傳被刪掉與被加入的字（LCS） */
export function wordDiff(a: string[], b: string[]): { removed: string[]; added: string[] } {
  const n = a.length, m = b.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const removed: string[] = [], added: string[] = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { i += 1; j += 1; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { removed.push(a[i]); i += 1; }
    else { added.push(b[j]); j += 1; }
  }
  while (i < n) { removed.push(a[i]); i += 1; }
  while (j < m) { added.push(b[j]); j += 1; }
  return { removed, added };
}

/**
 * 改寫和原句的差別是否全是「功能詞的增減」或「同一個字換詞形」。
 *   she can't return it → she could not return it            ✓ 只是改文法
 *   when we shopping online → when we shop online            ✓
 *   So I think we should be careful → Therefore, I think …   ✗（換了連接詞，算銜接升級）
 * 差別超過 3 個字就不算（那已經是重寫）。
 */
/** 描述過去反覆發生的事的時間詞 */
const HABITUAL_MARKERS = /\b(?:every|each|always|often|usually|sometimes|whenever|regularly|all summer|on weekends)\b/i;

/**
 * 改寫用 would + 原形動詞 表示過去習慣（I helped him → I would help him）。
 *   HABITUAL：原句有「每天、總是」這類時間詞，可以直接接受
 *   UNSURE：用了 would，但程式看不出是不是過去習慣 → 請老師確認
 *   null：不是這種改寫
 */
export function habitualWould(source: string, rewrite: string): "HABITUAL" | "UNSURE" | null {
  // 只有「同一個動詞前面加上 would／used to」才算（helped → would help）；假設語氣的 would 不算
  const { removed, added } = wordDiff(lemmaTokens(source), lemmaTokens(rewrite));
  const habitual = removed.length === 0 && (JSON.stringify(added) === '["will"]' && /\bwould\b/i.test(rewrite) || JSON.stringify(added) === '["used","to"]');
  if (!habitual) return null;
  return HABITUAL_MARKERS.test(source) ? "HABITUAL" : "UNSURE";
}

export function isCorrectionOnly(source: string, rewrite: string): boolean {
  // 過去習慣的 would 是寫法升級，不是改錯（另由 habitualWould 決定是否請老師確認）
  if (habitualWould(source, rewrite) !== null) return false;
  const a = lemmaTokens(source), b = lemmaTokens(rewrite);
  if (a.length === 0 || b.length === 0) return false;
  const { removed, added } = wordDiff(a, b);
  if (removed.length + added.length === 0) return true;
  if (removed.length + added.length > 3) return false;
  // 標點骨架不同代表句構改了（an AI tutor, available at any time …, can.），不是單純改文法
  if (punctuationSkeleton(source) !== punctuationSkeleton(rewrite)) return false;
  return [...removed, ...added].every((w) => FUNCTION_WORDS.has(w));
}

// ─────────────────────────────────────────────────────────────
// 同程度的換字
// ─────────────────────────────────────────────────────────────

/**
 * 換了沒有比較好（甚至改了意思）的字。只列評估中真的出現過、而且老師一致認為沒有教學價值的組合，
 * 寧可漏抓（交給老師與 Reviewer），不要誤殺真正的升級（important → crucial 不在這裡）。
 */
const SAME_LEVEL_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ["think", "believe"], ["think", "feel"], ["believe", "feel"], ["danger", "risk"], ["avoid", "reject"],
  ["big", "large"], ["start", "begin"], ["very", "really"], ["also", "too"], ["maybe", "perhaps"],
  ["altogether", "outright"], ["choose", "select"], ["quickly", "fast"], ["often", "frequently"],
  ["help", "aid"], ["children", "kids"], ["mistake", "error"], ["job", "work"],
];

const SAME_LEVEL = new Set(SAME_LEVEL_PAIRS.flatMap(([a, b]) => [`${a}|${b}`, `${b}|${a}`]));

export function isParallelSwap(from: string, to: string): boolean {
  return SAME_LEVEL.has(`${lemmaLite(from)}|${lemmaLite(to)}`) || SAME_LEVEL.has(`${from}|${to}`);
}

/** 句子裡所有「只換一個字」的位置（允許其他地方完全相同） */
export function parallelSwapIn(source: string, rewrite: string): [string, string] | null {
  const a = tokens(source), b = tokens(rewrite);
  const { removed, added } = wordDiff(a, b);
  if (removed.length === 1 && added.length === 1 && isParallelSwap(removed[0], added[0])) return [removed[0], added[0]];
  return null;
}

// ─────────────────────────────────────────────────────────────
// 同一處兩個版本幾乎一樣
// ─────────────────────────────────────────────────────────────

/**
 * 詞形還原後只差 ≤ 2 個字，而且兩句都夠長（≥ 6 字）。
 *   instead of imposing a blanket ban on … ↔ rather than impose a blanket ban on …  ✓ 幾乎一樣
 */
export function nearDuplicate(a: string, b: string): boolean {
  const ta = lemmaTokens(a), tb = lemmaTokens(b);
  if (ta.length < 6 || tb.length < 6) return false;
  const { removed, added } = wordDiff(ta, tb);
  return Math.max(removed.length, added.length) <= 2;
}

// ─────────────────────────────────────────────────────────────
// 原文沒有的數據型主張
// ─────────────────────────────────────────────────────────────

/** study 不列入（I would study until two 是動詞）；studies 只算 studies show / studies have */
const CLAIM_MARKERS = [
  "research", "researchers", "a study", "the study", "studies show", "studies have", "studies suggest",
  "survey", "surveys", "statistics", "statistic", "data show",
  "data shows", "according to", "experts", "scientists", "scientific", "a report", "reports show",
  "percent", "per cent", "the majority of", "a majority of", "on average", "evidence shows", "it is estimated",
  "proven", "proved",
] as const;

/** 改寫中出現、但作文裡沒有的研究／統計／專家說法 */
export function unsupportedClaims(rewrite: string, essay: string): string[] {
  const inEssay = markers(essay, CLAIM_MARKERS);
  const found = minus(markers(rewrite, CLAIM_MARKERS), inEssay);
  // M1.1：According to + 原文本來就有的消息來源（the store owner told her …）不是捏造的權威說法
  if (found.includes("according to")) {
    const after = normaliseEn(rewrite).split("according to ")[1]?.split(" ").filter((w) => !["the", "a", "an", "my", "his", "her", "their", "our"].includes(w)).slice(0, 2) ?? [];
    const essayWords = new Set(normaliseEn(essay).split(" "));
    if (after.length > 0 && after.some((w) => essayWords.has(w))) return found.filter((x) => x !== "according to");
  }
  return found;
}

// ─────────────────────────────────────────────────────────────
// 進階句型的使用次數
// ─────────────────────────────────────────────────────────────

/** so + 形容詞、such 開頭的倒裝太少見，列進來誤判較多（Such changes would … 不是倒裝） */
const INVERSION_TRIGGER = /^(?:not only|only (?:by|when|if|after|through|then|in|with|once)|hardly|scarcely|seldom|rarely|never|little|no sooner|not until|under no circumstances|nowhere)\b/i;
const AUX = new Set(["do", "does", "did", "have", "has", "had", "can", "could", "will", "would", "is", "are", "was", "were", "should", "must", "may", "might"]);

function sentencesOf(text: string): string[] {
  return text.split(/(?<=[.!?;])\s+/).map((s) => s.trim()).filter(Boolean);
}

/** 句首（或句首插入語之後）的否定／限定副詞後面接助動詞 → 倒裝 */
export function hasInversion(text: string): boolean {
  return sentencesOf(text).some((s) => {
    const clauses = [s, ...s.split(/,\s+/).slice(1)];
    return clauses.some((c) => {
      const m = c.match(INVERSION_TRIGGER);
      if (!m) return false;
      const rest = tokens(c.slice(m[0].length)).slice(0, 6);
      return rest.some((w) => AUX.has(w));
    });
  });
}

/** 分裂句：It is/was X that/who …（排除 It is important that 這類形容詞外置主詞）、What … is/was … */
const EXTRAPOSED_ADJ = /^(?:important|clear|obvious|true|essential|necessary|possible|impossible|likely|unlikely|said|believed|crucial|vital|evident|undeniable|apparent|no wonder|a pity|a shame|natural|surprising|strange|certain|known|hoped|expected|time)\b/i;
export function hasCleft(text: string): boolean {
  return sentencesOf(text).some((s) => {
    const it = s.match(/\bit (?:is|was) (.{1,80}?) (?:that|who)\b/i);
    if (it && !EXTRAPOSED_ADJ.test(it[1]) && !/^(?:not|no|so|too|very)\b/i.test(it[1])) return true;
    return /^what\b[^.?!]{3,80}\b(?:is|was)\b/i.test(s);
  });
}

/** 句尾補充的 ", which …"（原句沒有的才算） */
export function addsWhichTail(source: string, rewrite: string): boolean {
  return /,\s*which\b/i.test(rewrite) && !/,\s*which\b/i.test(source);
}

export interface DeviceCounts { inversion: number; cleft: number; whichTail: number }

export const MAX_DEVICE_PER_OUTPUT = 2;

export function deviceCounts(pairs: ReadonlyArray<{ source: string; rewrite: string }>): DeviceCounts {
  const c: DeviceCounts = { inversion: 0, cleft: 0, whichTail: 0 };
  for (const { source, rewrite } of pairs) {
    if (hasInversion(rewrite) && !hasInversion(source)) c.inversion += 1;
    if (hasCleft(rewrite) && !hasCleft(source)) c.cleft += 1;
    if (addsWhichTail(source, rewrite)) c.whichTail += 1;
  }
  return c;
}

/** 兩段英文是否共用 n 個連續的字（判斷「遷移例句」是不是只是把原作文抄過來） */
export function sharesNgram(a: string, b: string, n: number): boolean {
  const ta = tokens(a), tb = tokens(b);
  if (ta.length < n || tb.length < n) return false;
  const grams = new Set<string>();
  for (let i = 0; i + n <= tb.length; i += 1) grams.add(tb.slice(i, i + n).join(" "));
  for (let i = 0; i + n <= ta.length; i += 1) if (grams.has(ta.slice(i, i + n).join(" "))) return true;
  return false;
}
