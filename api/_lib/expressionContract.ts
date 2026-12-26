/**
 * Writing Expression Upgrade（作文進階表達法）—— 資料契約與驗證
 *
 * M0 原型。這個模組是【唯一真實來源】：伺服器（api/）與前端（src/ 透過
 * src/lib/ai-teaching/expressionContract.ts re-export）共用同一份定義。
 * 理由同 api/_lib/taxonomy.ts：Vercel 函式不能 import src/，反過來可以。
 *
 * ══════════════════════════════════════════════════════════════
 * 這一層要擋的東西（每一條都對應 docs/ai-teaching/03_WRITING_COACH_SPEC.md 的需求）
 * ══════════════════════════════════════════════════════════════
 *
 *   1. 原句必須【逐字】出自學生作文 —— 沿用 analysisContract 的 quoteAppearsInEssay。
 *      學生點開「你的原句」看到一句自己沒寫過的話，整份教材就失去信任。
 *   2. 5–10 處、每處 3–5 種改寫。
 *   3. 不可以只是機械式同義字替換：
 *        • 每一處至少涵蓋 2 種改寫類型
 *        • 整份至少涵蓋 4 種改寫類型
 *        • LEXICAL 不得超過全部改寫的 40%（「難字 ≠ 高品質」）
 *        • 非 LEXICAL 的改寫若只換了一個字，判定為假的類型標籤
 *   4. 不捏造事實：改寫出現作文裡沒有的阿拉伯數字一律退回（假統計數據是最常見的捏造）。
 *      多出來的專有名詞較難判斷，只標成 quality_flags 給老師看，不退回。
 *   5. 「是否保留原意」「是否發展觀點」兩個布林值要彼此一致，
 *      不保留原意時必須說明多了／少了什麼。
 *   6. 可獨立學習的單字／片語／句型必須真的出現在它宣稱的來源改寫裡。
 *
 * 🛑 驗證失敗 → 呼叫端把缺漏清單餵回模型重試一次；再失敗 → FAILED。
 *    任何情況下伺服器都【不幫模型補資料】（與既有作文分析的原則相同）。
 *
 * ⚠️ 本檔不可以 import node:*——前端會載入它。
 */

import { quoteAppearsInEssay } from "./analysisContract.js";
import { lemmaLite, normaliseEn, tokens } from "./expressionTokens.js";
import {
  deviceCounts,
  habitualWould,
  isCorrectionOnly,
  MAX_DEVICE_PER_OUTPUT,
  nearDuplicate,
  parallelSwapIn,
  semanticShifts,
  SEMANTIC_AXIS_LABEL_ZH,
  unsupportedClaims,
  type SemanticAxis,
} from "./expressionChecks.js";
import { forms, matchPattern, patternWords, textLemmas } from "./expressionPatternMatch.js";

export { lemmaLite, normaliseEn, tokens } from "./expressionTokens.js";

/**
 * expr-v2（M1）：學習單位多了 reusable_pattern / pattern_explanation_zh / usage_constraints / transfer_examples，
 * 拿掉 example_en；每處改寫改成 2–4 個（通常 3 個）。
 */
export const EXPRESSION_SCHEMA_VERSION = "expr-v2" as const;

/** 七種改寫類型。順序就是畫面上的顯示順序。 */
export const UPGRADE_TYPES = [
  "LEXICAL",          // 精準用字
  "COLLOCATION",      // 搭配詞
  "STRUCTURAL",       // 句型重組
  "RHETORICAL",       // 修辭
  "IDEA_DEVELOPMENT", // 論述發展
  "CONCISION",        // 精簡
  "COHERENCE",        // 上下文銜接
] as const;
export type UpgradeType = (typeof UPGRADE_TYPES)[number];

export const UPGRADE_TYPE_LABEL_ZH: Record<UpgradeType, string> = {
  LEXICAL: "精準用字",
  COLLOCATION: "搭配詞",
  STRUCTURAL: "句型重組",
  RHETORICAL: "修辭",
  IDEA_DEVELOPMENT: "論述發展",
  CONCISION: "精簡",
  COHERENCE: "上下文銜接",
};

/**
 * 適合程度。用 CEFR 而不是自創等級：學測英文的參照（大考中心、教科書）都用 CEFR，
 * 老師一看就懂。A2 = 基礎、B1 = 學測中段、B2 = 學測高分、C1 = 超出學測但可欣賞。
 */
export const PROFICIENCY_LEVELS = ["A2", "B1", "B2", "C1"] as const;
export type ProficiencyLevel = (typeof PROFICIENCY_LEVELS)[number];

export const PROFICIENCY_LABEL_ZH: Record<ProficiencyLevel, string> = {
  A2: "基礎",
  B1: "學測中段",
  B2: "學測高分",
  C1: "進階欣賞",
};

/** 可以獨立收藏學習的單位 */
export const LEARNABLE_KINDS = ["WORD", "PHRASE", "COLLOCATION", "PATTERN", "EXPRESSION"] as const;
export type LearnableKind = (typeof LEARNABLE_KINDS)[number];

export const LEARNABLE_KIND_LABEL_ZH: Record<LearnableKind, string> = {
  WORD: "單字",
  PHRASE: "片語",
  COLLOCATION: "搭配詞",
  PATTERN: "句型",
  EXPRESSION: "寫作表達",
};

export const ITEM_COUNT = { min: 5, max: 10 } as const;
/** M1：三種高品質版本就夠，不強迫五種；真的只有兩個好版本時可以只給兩個 */
export const VARIANT_COUNT = { min: 2, max: 4 } as const;
export const VARIANT_TARGET = 3;
export const MIN_DISTINCT_TYPES_PER_ITEM = 2;
export const MIN_DISTINCT_TYPES_OVERALL = 4;
export const MAX_LEXICAL_SHARE = 0.4;
export const LEARNABLE_COUNT = { min: 3, max: 12 } as const;
/** 每個學習單位 2–3 句不同主題的遷移例句 */
export const TRANSFER_EXAMPLE_COUNT = { min: 2, max: 3 } as const;
export const USAGE_CONSTRAINT_COUNT = { min: 1, max: 3 } as const;
/** 學習單位（不含 ... 等可替換位置）最多幾個字；PATTERN 放寬 */
export const LEARNABLE_MAX_WORDS = 6;
export const PATTERN_MAX_WORDS = 10;

// ─────────────────────────────────────────────────────────────
// 型別
// ─────────────────────────────────────────────────────────────

export interface ExpressionVariant {
  /** E{n}-V{m}，例如 E2-V3。收藏與教師編輯都靠它追溯 */
  variant_ref: string;
  rewrite_en: string;
  translation_zh: string;
  teaching_point_zh: string;
  upgrade_type: UpgradeType;
  level: ProficiencyLevel;
  usage_context_zh: string;
  /** 是否完全保留原文意思 */
  preserves_meaning: boolean;
  /** 是否額外發展原本的觀點 */
  extends_idea: boolean;
  /** preserves_meaning=false 時必填：多了或少了什麼。不可以是新事實 */
  meaning_change_note_zh: string | null;
}

export interface ExpressionItem {
  /** E1…E10 */
  item_ref: string;
  /** 逐字出自作文 */
  source_quote: string;
  /** 為什麼這一處值得教（給老師與學生看的中文） */
  why_selected_zh: string;
  variants: ExpressionVariant[];
}

/** 遷移例句：把同一個表達用在【另一個學測題目】 */
export interface TransferExample {
  /** 例句的題目／情境，例如「環境保護」「科技與學習」。同一個學習單位的例句主題不可重複 */
  topic_zh: string;
  example_en: string;
  translation_zh: string;
}

export interface Learnable {
  /** L1…L12 */
  learnable_ref: string;
  kind: LearnableKind;
  /** 字典形式的標題，例如 "impose a blanket ban on"。固定的部分必須出現在來源改寫中 */
  text_en: string;
  meaning_zh: string;
  /**
   * 可以套用的骨架，用 ... / N / V-ing / sb / sth 或中文標出可替換的位置，
   * 例如 "impose a blanket ban on + N"、"It is ... that ..."、"What makes ... + 最高級 + is ..."
   */
  reusable_pattern: string;
  /** 這個句型／片語怎麼用、為什麼比較好（繁中） */
  pattern_explanation_zh: string;
  /** 使用限制：語域、搭配、常見錯誤（繁中，1–3 條），例如「較正式，口語少用」「後面接名詞或 V-ing」 */
  usage_constraints: string[];
  /** 2–3 句不同主題的例句 */
  transfer_examples: TransferExample[];
  /** 這個學習單位出自哪幾個改寫 */
  source_variant_refs: string[];
}

export interface ExpressionUpgradeOutput {
  schema_version: typeof EXPRESSION_SCHEMA_VERSION;
  items: ExpressionItem[];
  learnables: Learnable[];
  /** 給老師的一段整體說明（中文）。不給學生看 */
  notes_for_teacher_zh: string;
}

export const QUALITY_FLAG_KINDS = [
  "POSSIBLE_NEW_PROPER_NOUN", // 原文沒有的人名、地名、機構 → 擋發布，老師確認後才能挑選
  "SEMANTIC_SHIFT",           // 語意強度變了（可能性、範圍、情緒、因果、論述強度）
  "NEAR_DUPLICATE",           // 同一處有兩個幾乎一樣的版本
  "LONG_REWRITE",             // 改寫超過原句三倍長
  "NEEDS_REVIEW",             // M1.1：程式無法確定（句型變化、例句、使用限制…），請老師確認
] as const;
export type QualityFlagKind = (typeof QUALITY_FLAG_KINDS)[number];

/**
 * 驗證通過但值得老師留意的事情，只顯示在教師端。
 * blocks_publish=true 的旗標：這一則在老師明確確認（或改寫後重新檢查）之前不能挑選、不能發布。
 *
 * 原文沒有的【數據】（數字、數量詞、研究／統計／專家說法）不走旗標：一律驗證失敗、退回重做，
 * 不論模型有沒有標「意思有調整」（M1 需求：未經原文支持的數據不得直接發布）。
 */
export interface QualityFlag {
  path: string;
  kind: QualityFlagKind;
  detail: string;
  blocks_publish: boolean;
  /** SEMANTIC_SHIFT 才有 */
  axis?: SemanticAxis;
}

export type ExprIssueKind =
  | "MALFORMED"
  | "WRONG_SCHEMA_VERSION"
  | "COUNT_OUT_OF_RANGE"
  | "QUOTE_NOT_IN_ESSAY"
  | "DUPLICATE_SOURCE"
  | "DUPLICATE_REF"
  | "DUPLICATE_REWRITE"
  | "REWRITE_SAME_AS_SOURCE"
  | "INVALID_ENUM"
  | "MISSING_TEXT"
  | "NOT_CHINESE"
  | "TOO_FEW_TYPES"
  | "LEXICAL_OVERUSE"
  | "MECHANICAL_SWAP"
  | "MEANING_FLAGS_INCONSISTENT"
  | "FABRICATED_NUMBER"
  | "UNKNOWN_SOURCE_REF"
  | "LEARNABLE_NOT_IN_SOURCE"
  // M1
  | "UNSUPPORTED_DATA"
  | "CORRECTION_ONLY"
  | "PARALLEL_SWAP"
  | "SEMANTIC_SHIFT"
  | "DEVICE_OVERUSE"
  | "LEARNABLE_TOO_LONG"
  | "TRANSFER_EXAMPLE_INVALID"
  // M1.1
  | "PATTERN_UNCERTAIN"        // 程式無法確定是否正確用到句型 → 老師確認
  | "TRANSFER_EXAMPLE_OVERLAP" // 例句和原文共用一段（扣掉句型本身的字之後）→ 老師確認
  | "SOURCE_REMOVED"           // 學習單位指向的改寫都被退回了
  | "TOO_FEW_USABLE"           // 退回有問題的項目後，可用的處數不夠
  | "LABEL_REPAIRED"
  // M1.1-b（2026-12-26 老師確認：不以替換字數判斷教學價值；程式判斷不了就交給老師）
  | "MODAL_NUANCE"             // can／may → will：可能性、能力、未來期待的細微差異，不能算完全保留原意 → 老師確認
  | "SINGLE_WORD_VALUE"        // 只換一個字，教學價值（字義、搭配、語域）由老師確認
  | "HABITUAL_WOULD_CHECK";    // 用 would 表示過去習慣，但程式看不出上下文 → 老師確認          // 類型標籤用了近義的非正式名稱（PATTERN → STRUCTURAL），已自動修正，請老師確認

/**
 * M1.1 問題嚴重程度（2026-12-26 老師確認）：
 *   BLOCKER      阻擋發布、整份重新生成：捏造事實或數字、原句不在作文中、JSON 結構錯誤、資料完整性
 *   ITEM_REJECT  只退回那一個項目（一則改寫／一處／一個學習單位／一句例句），其他合格項目保留
 *   NEEDS_REVIEW 保留，標給老師確認：細微語意、自然度、使用限制、程式無法確認的句型變化
 */
export type ExprSeverity = "BLOCKER" | "ITEM_REJECT" | "NEEDS_REVIEW";

export interface ExprIssue {
  readonly kind: ExprIssueKind;
  readonly path: string;
  readonly detail: string;
}

/** 被退回的單一項目（其他合格項目保留） */
export interface RejectedEntry {
  /** 被移除的單位 */
  unit: "item" | "variant" | "learnable" | "transfer_example";
  /** 方便辨認：E3、E3-V2、L4、L4 的第 2 句例句 */
  ref: string;
  kind: ExprIssueKind;
  detail: string;
  /** 被移除的內容（給老師對照、研究用） */
  removed: unknown;
}

export type ExprValidation =
  | { ok: true; value: ExpressionUpgradeOutput; flags: QualityFlag[]; rejected: RejectedEntry[]; review: ExprIssue[] }
  | { ok: false; issues: ExprIssue[]; rejected: RejectedEntry[]; review: ExprIssue[] };

export function isExprOk(
  r: ExprValidation,
): r is { ok: true; value: ExpressionUpgradeOutput; flags: QualityFlag[]; rejected: RejectedEntry[]; review: ExprIssue[] } {
  return r.ok === true;
}

// ─────────────────────────────────────────────────────────────
// 文字工具（純函式，前後端共用）
// ─────────────────────────────────────────────────────────────

const CJK = /[\u3400-\u9fff]/;

/**
 * 兩句是否只差「一個字換成另一個字」。
 * 這是機械式同義字替換最典型的樣子：I think → I believe、good → beneficial。
 */
export function isSingleWordSwap(a: string, b: string): boolean {
  return swappedWords(a, b) !== null;
}

/** 介系詞：介系詞互換交給老師判斷（搭配升級或改錯） */
const PREPOSITIONS = new Set(["of", "with", "in", "on", "at", "for", "to", "from", "by", "about", "into", "onto", "over", "under", "through", "toward", "towards", "among", "between", "within", "without", "during"]);

/** 兩個字只是同一個字的詞形變化（go／went、help／helps） */
export function isInflectionSwap(a: string, b: string): boolean {
  const fa = forms(a);
  for (const x of forms(b)) if (fa.has(x)) return true;
  return false;
}

/** 只差一個字時回傳 [原字, 新字]，否則 null */
export function swappedWords(a: string, b: string): [string, string] | null {
  const ta = tokens(a);
  const tb = tokens(b);
  if (ta.length !== tb.length || ta.length === 0) return null;
  let at = -1;
  for (let i = 0; i < ta.length; i += 1) {
    if (ta[i] !== tb[i]) {
      if (at >= 0) return null;
      at = i;
    }
  }
  return at >= 0 ? [ta[at], tb[at]] : null;
}

/**
 * 連接詞。換一個連接詞（and → yet）改變的是句子之間的邏輯關係，
 * 這正是 COHERENCE 要教的東西，所以允許標成 COHERENCE（2026-12-26 評估 v2 發現的誤擋）。
 */
const CONNECTIVES = new Set([
  "and", "but", "yet", "so", "or", "while", "whereas", "although", "though", "because", "since", "as",
  "otherwise", "however", "therefore", "thus", "hence", "moreover", "furthermore", "besides", "also",
  "nevertheless", "nonetheless", "meanwhile", "instead", "still", "then", "when", "if", "unless", "once", "until",
]);

/** 作文裡出現過的所有阿拉伯數字（含小數、百分比的數字部分） */
function numbersIn(s: string): Set<string> {
  return new Set((s.match(/\d+(?:[.,]\d+)?/g) ?? []).map((x) => x.replace(",", "")));
}

/**
 * 拼出來的數量詞（two、dozens、thousands…）。one 不列入（each one、the one 太常見）。
 * 2026-12-26 評估：a huge amount of water → thousands of liters of water 而且標「保留原意」（該擋）；
 * many different customers → dozens of customers、標「意思有調整」（老師看一下即可）。
 */
function numberWordsIn(s: string): Set<string> {
  return new Set((s.toLowerCase().match(NUMBER_WORD) ?? []).map((w) => w.replace(/s$/, "")));
}

const NUMBER_WORD = /\b(?:two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundreds?|thousands?|millions?|billions?|dozens?|percent)\b/g;

/** 句中（非句首）大寫開頭的字，粗略當成專有名詞候選 */
const CAPITAL_ALLOWLIST = new Set(["I", "I'm", "I've", "I'd", "I'll", "English", "Chinese", "Taiwan", "Taiwanese"]);
function midSentenceCapitals(s: string): string[] {
  const out: string[] = [];
  const parts = s.split(/(?<=[.!?])\s+/);
  for (const sentence of parts) {
    const words = sentence.split(/\s+/).slice(1);
    for (const w of words) {
      const clean = w.replace(/^[^A-Za-z]+|[^A-Za-z']+$/g, "");
      if (/^[A-Z][a-z]/.test(clean) && !CAPITAL_ALLOWLIST.has(clean)) out.push(clean);
    }
  }
  return out;
}

/** 句型的固定片段：用 ... / … / [ ] 隔開的部分各自都要出現 */
export function patternFragments(text: string): string[] {
  return text
    .split(/\.{3}|…|\[[^\]]*\]|\bsb\b|\bsth\b|\bV-ing\b|\bN\b/i)
    .map((f) => normaliseEn(f))
    .filter((f) => f.length > 0);
}

/**
 * 學習單位常寫成「字典形式」，改寫裡用的是變化後的形式：
 *   take its toll ↔ took its toll、support one's family ↔ support our family。
 * 2026-12-26 真模型評估中，25 次「學習單位不在改寫中」有 24 次是這個原因，不是模型捏造。
 *
 * 規則（刻意保守）：
 *   • 任何 kind 都可以用 ... / … / [ ] / sb / sth / one's / someone / something / 中文說明 當作「這裡可以換字」
 *   • 每個字先做粗略詞形還原（不規則動詞表 + 去掉 -ing/-ed/-s/-e）
 *   • 每個固定片段的字要依序出現，片段內最多允許插入 2 個字（What matters most to me, though, is that）
 *   • 片段之間不限距離，但要依序
 * 仍會擋：people in need ↔ patients in need（字不一樣）
 */
const WILDCARD = /(?:\.{3}|…)(?:(?:ing|ed|s)\b)?|\bdo(?:ing)?\s+sth\b|\bp\.p\.?|\b[ABXYSO]\b|\[[^\]]*\]|\([^)]*\)|[\u3400-\u9fff]+|\b(?:sb'?s?|sth|one's|oneself|someone'?s?|somebody'?s?|something|V-ing|to V|adj|N|V)\b/;

/** 把學習單位切成「固定片段」，每段是詞形還原後的字 */
/** 「A + B + C」寫法中代表可替換位置的詞（只在含 + 時才當成佔位詞，避免誤殺 be subject to 這類真搭配） */
const PLUS_PLACEHOLDERS = /^(?:adjective|adj|adverb|adv|s|subject|v|verb|n|noun|o|object|sb|sth|someone|something|p\.p|pp|人|事|物)$/i;

/** 冠詞隨用法變動（keep a promise ↔ kept the promises），比對時兩邊都略過。this／that 不略過（so ... that ... 要靠 that）；fill the gap ↔ fill that gap 靠片段內的小間隙 */
const DETERMINERS = new Set(["a", "an", "the"]);

export function learnableFragments(raw: string): string[][] {
  // 括號裡是補充說明（全形、半形都算），不是固定的字：look up + 資訊（+ online / in a dictionary）
  const text = raw.replace(/[（(][^）)]*[）)]/g, " ");
  const segments = text.includes("+")
    ? text.split("+").map((x) => x.trim()).filter((x) => !PLUS_PLACEHOLDERS.test(x.replace(/\.$/, "")))
    : [text];
  return segments
    .flatMap((seg) => seg.split(new RegExp(WILDCARD.source, "g")))
    .map((f) => normaliseEn(f.replace(/\+/g, " ")).split(" ").filter((w) => w && !DETERMINERS.has(w)).map(lemmaLite))
    .filter((f) => f.length > 0);
}

const MAX_GAP_IN_FRAGMENT = 2;

/** 學習單位是否出現在一段英文中（依序、詞形還原、片段內小間隙） */
export function learnableAppearsIn(learnableText: string, text: string): boolean {
  const frags = learnableFragments(learnableText);
  if (frags.length === 0) return false;
  const t = tokens(text).filter((w) => !DETERMINERS.has(w)).map(lemmaLite);
  let cursor = 0;
  for (const frag of frags) {
    let matchedEnd = -1;
    for (let start = cursor; start < t.length && matchedEnd < 0; start += 1) {
      if (t[start] !== frag[0]) continue;
      let pos = start, gap = 0, ok = true;
      for (let k = 1; k < frag.length; k += 1) {
        let next = pos + 1;
        while (next < t.length && t[next] !== frag[k] && gap < MAX_GAP_IN_FRAGMENT) { next += 1; gap += 1; }
        if (next >= t.length || t[next] !== frag[k]) { ok = false; break; }
        pos = next;
      }
      if (ok) matchedEnd = pos;
    }
    if (matchedEnd < 0) return false;
    cursor = matchedEnd + 1;
  }
  return true;
}

// ─────────────────────────────────────────────────────────────
// 驗證
// ─────────────────────────────────────────────────────────────

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
function str(v: unknown): v is string {
  return typeof v === "string" && v.trim().length > 0;
}

export interface ValidateOptions {
  /**
   * 最少幾處。預設 5。作文太短（句子不到 5 句）時由呼叫端放寬，
   * 避免逼模型把同一句拆成好幾處來湊數。
   */
  minItems?: number;
}

/**
 * 依作文長度決定最少幾處：句子數與 5 取小，但至少 3。
 * M1.1：作文本身不到 3 句（例如兩句的 e01）就以句子數為準，不逼模型湊數。
 */
export function minItemsForEssay(essay: string): number {
  const sentences = essay.split(/(?<=[.!?])\s+/).filter((s) => tokens(s).length >= 2).length;
  return Math.max(1, Math.min(ITEM_COUNT.min, Math.max(3, sentences), sentences || 1));
}

/** 學習單位固定部分的字數（不含 ... / sb / sth / 中文等可替換位置） */
export function fixedWordCount(text: string): number {
  return learnableFragments(text).reduce((n, f) => n + f.length, 0);
}

/**
 * 例句裡「不屬於句型本身」的字，有多少比例落在和作文共用的 4 字片段裡（0～1）。
 * 句型本身的字不算：not whether … but whether 本來就出自原文。
 */
function essayOverlap(example: string, essay: string, own: Set<string>): number {
  const ex = tokens(example);
  const essayTokens = tokens(essay);
  const grams = new Set<string>();
  for (let n = 0; n + 4 <= essayTokens.length; n += 1) grams.add(essayTokens.slice(n, n + 4).join(" "));
  const isOwn = ex.map((w) => [...(textLemmas(w)[0] ?? new Set<string>())].some((x) => own.has(x)));
  const covered = new Array(ex.length).fill(false);
  for (let n = 0; n + 4 <= ex.length; n += 1) {
    const window = ex.slice(n, n + 4);
    if (isOwn.slice(n, n + 4).every(Boolean)) continue; // 整段都是句型本身
    if (grams.has(window.join(" "))) for (let k = n; k < n + 4; k += 1) covered[k] = true;
  }
  const free = ex.filter((_, k) => !isOwn[k]).length;
  if (free === 0) return 0;
  return ex.filter((_, k) => covered[k] && !isOwn[k]).length / free;
}

function validateTransferExamples(
  l: Record<string, unknown>,
  lp: string,
  essay: string,
  add: (kind: ExprIssueKind, path: string, detail: string) => void,
): void {
  const ex = l.transfer_examples;
  if (!Array.isArray(ex) || ex.length < TRANSFER_EXAMPLE_COUNT.min || ex.length > TRANSFER_EXAMPLE_COUNT.max) {
    add("COUNT_OUT_OF_RANGE", `${lp}.transfer_examples`, `需要 ${TRANSFER_EXAMPLE_COUNT.min}–${TRANSFER_EXAMPLE_COUNT.max} 句不同主題的例句`);
    return;
  }
  const topics = new Set<string>();
  const texts = new Set<string>();
  ex.forEach((e, k) => {
    const ep = `${lp}.transfer_examples[${k}]`;
    if (!isObj(e)) { add("MALFORMED", ep, "必須是物件"); return; }
    if (!str(e.topic_zh) || !CJK.test(e.topic_zh)) add("PATTERN_UNCERTAIN", `${ep}.topic_zh`, "例句缺少繁體中文的主題");
    else if (topics.has(e.topic_zh.trim())) add("PATTERN_UNCERTAIN", `${ep}.topic_zh`, `主題「${e.topic_zh}」重複；例句最好示範用在不同題目`);
    else topics.add(e.topic_zh.trim());
    if (!str(e.translation_zh) || !CJK.test(e.translation_zh)) add("NOT_CHINESE", `${ep}.translation_zh`, "需要繁體中文翻譯");
    if (!str(e.example_en)) { add("MISSING_TEXT", `${ep}.example_en`, "缺少例句"); return; }
    const t = normaliseEn(e.example_en);
    if (texts.has(t)) add("TRANSFER_EXAMPLE_INVALID", `${ep}.example_en`, "例句重複");
    texts.add(t);
    const pattern = str(l.reusable_pattern) ? l.reusable_pattern : "";
    const headword = str(l.text_en) ? l.text_en : "";
    // M1.1：詞形、時態、人稱、代名詞、冠詞變化與 A／B 替代選項都算用到；程式判斷不了 → 老師確認，不退回
    const m = matchPattern([headword, pattern], e.example_en);
    if (m.result === "NONE") {
      add("TRANSFER_EXAMPLE_INVALID", `${ep}.example_en`, `例句沒有用到這個學習單位（「${headword || pattern}」）`);
    } else if (m.result === "UNCERTAIN") {
      add("PATTERN_UNCERTAIN", `${ep}.example_en`, `程式無法確定例句是否用到「${headword || pattern}」（可能換了說法或語序），請老師確認`);
    }
    // 例句與原文重複：扣掉句型本身的字（not whether … but whether 本來就出自原文）
    const overlap = essayOverlap(e.example_en, essay, patternWords([headword, pattern]));
    if (overlap >= 0.6) {
      add("TRANSFER_EXAMPLE_INVALID", `${ep}.example_en`, "例句幾乎是抄學生作文；遷移例句要換一個題目");
    } else if (overlap > 0) {
      add("TRANSFER_EXAMPLE_OVERLAP", `${ep}.example_en`, "例句和學生作文共用一段文字（不含句型本身），請老師確認是否真的換了題目");
    }
    if (unsupportedClaims(e.example_en, "").length > 0) {
      add("TRANSFER_EXAMPLE_INVALID", `${ep}.example_en`, "例句不要使用「研究顯示／統計指出」這類說法，學生會學到捏造證據");
    }
  });
}

/** 單次檢查：列出所有問題（不分嚴重程度）與品質旗標。validateExpressionUpgrade 會依嚴重程度處理 */
export function collectExpressionIssues(
  raw: unknown,
  essay: string,
  options: ValidateOptions = {},
): { issues: ExprIssue[]; flags: QualityFlag[] } {
  const issues: ExprIssue[] = [];
  const flags: QualityFlag[] = [];
  const add = (kind: ExprIssueKind, path: string, detail: string) => issues.push({ kind, path, detail });

  if (!isObj(raw)) return { issues: [{ kind: "MALFORMED", path: "$", detail: "輸出必須是 JSON 物件" }], flags };
  if (raw.schema_version !== EXPRESSION_SCHEMA_VERSION) {
    add("WRONG_SCHEMA_VERSION", "schema_version", `必須是 "${EXPRESSION_SCHEMA_VERSION}"`);
  }
  if (!Array.isArray(raw.items)) {
    add("MALFORMED", "items", "items 必須是陣列");
    return { issues, flags };
  }
  if (!Array.isArray(raw.learnables)) add("MALFORMED", "learnables", "learnables 必須是陣列");
  if (typeof raw.notes_for_teacher_zh !== "string") add("MISSING_TEXT", "notes_for_teacher_zh", "必須是字串（可以簡短）");

  const minItems = options.minItems ?? ITEM_COUNT.min;
  if (raw.items.length < minItems || raw.items.length > ITEM_COUNT.max) {
    add("COUNT_OUT_OF_RANGE", "items", `需要 ${minItems}–${ITEM_COUNT.max} 處，實際 ${raw.items.length} 處`);
  }

  const essayNumbers = numbersIn(essay);
  const essayNumberWords = numberWordsIn(essay);
  const essayLower = essay.toLowerCase();
  const seenSources = new Set<string>();
  const seenRefs = new Set<string>();
  const variantText = new Map<string, string>();
  const typeCount = new Map<UpgradeType, number>();
  const devicePairs: Array<{ source: string; rewrite: string }> = [];
  let variantTotal = 0;

  raw.items.forEach((item, i) => {
    const p = `items[${i}]`;
    if (!isObj(item)) { add("MALFORMED", p, "必須是物件"); return; }

    if (!str(item.item_ref)) add("MISSING_TEXT", `${p}.item_ref`, "缺少 item_ref（E1、E2…）");
    else if (seenRefs.has(item.item_ref)) add("DUPLICATE_REF", `${p}.item_ref`, `${item.item_ref} 重複`);
    else seenRefs.add(item.item_ref);

    const source = item.source_quote;
    if (!str(source)) {
      add("MISSING_TEXT", `${p}.source_quote`, "缺少原句");
    } else {
      if (!quoteAppearsInEssay(essay, source)) {
        add("QUOTE_NOT_IN_ESSAY", `${p}.source_quote`, `「${source}」不是作文中連續、逐字的一段。必須照抄，不可修正拼字或文法`);
      }
      const key = normaliseEn(source);
      if (seenSources.has(key)) add("DUPLICATE_SOURCE", `${p}.source_quote`, "同一段原文被選了兩次");
      seenSources.add(key);
    }
    if (!str(item.why_selected_zh) || !CJK.test(item.why_selected_zh)) {
      add("NOT_CHINESE", `${p}.why_selected_zh`, "需要繁體中文說明這一處的教學價值");
    }

    if (!Array.isArray(item.variants)) { add("MALFORMED", `${p}.variants`, "必須是陣列"); return; }
    if (item.variants.length < VARIANT_COUNT.min || item.variants.length > VARIANT_COUNT.max) {
      add("COUNT_OUT_OF_RANGE", `${p}.variants`, `每一處需要 ${VARIANT_COUNT.min}–${VARIANT_COUNT.max} 種改寫，實際 ${item.variants.length}`);
    }

    const itemTypes = new Set<UpgradeType>();
    const itemRewrites = new Set<string>();
    const itemTexts: Array<{ ref: string; text: string }> = [];
    let swaps = 0;

    item.variants.forEach((v, j) => {
      const vp = `${p}.variants[${j}]`;
      if (!isObj(v)) { add("MALFORMED", vp, "必須是物件"); return; }
      variantTotal += 1;

      if (!str(v.variant_ref)) add("MISSING_TEXT", `${vp}.variant_ref`, "缺少 variant_ref（例如 E1-V1）");
      else if (seenRefs.has(v.variant_ref)) add("DUPLICATE_REF", `${vp}.variant_ref`, `${v.variant_ref} 重複`);
      else seenRefs.add(v.variant_ref);

      const type = v.upgrade_type as UpgradeType;
      if (!UPGRADE_TYPES.includes(type)) {
        add("INVALID_ENUM", `${vp}.upgrade_type`, `必須是 ${UPGRADE_TYPES.join(" / ")} 其中之一`);
      } else {
        itemTypes.add(type);
        typeCount.set(type, (typeCount.get(type) ?? 0) + 1);
      }
      if (!PROFICIENCY_LEVELS.includes(v.level as ProficiencyLevel)) {
        add("INVALID_ENUM", `${vp}.level`, `必須是 ${PROFICIENCY_LEVELS.join(" / ")} 其中之一`);
      }

      const rewrite = v.rewrite_en;
      if (!str(rewrite)) {
        add("MISSING_TEXT", `${vp}.rewrite_en`, "缺少英文改寫");
      } else {
        if (str(v.variant_ref)) variantText.set(v.variant_ref, rewrite);
        const nr = normaliseEn(rewrite);
        if (str(source) && nr === normaliseEn(source)) {
          add("REWRITE_SAME_AS_SOURCE", `${vp}.rewrite_en`, "改寫與原句相同");
        }
        if (itemRewrites.has(nr)) add("DUPLICATE_REWRITE", `${vp}.rewrite_en`, "同一處出現重複的改寫");
        itemRewrites.add(nr);
        for (const prev of itemTexts) {
          if (nearDuplicate(prev.text, rewrite)) {
            flags.push({ path: `${vp}.rewrite_en`, kind: "NEAR_DUPLICATE", blocks_publish: false, detail: `和 ${prev.ref} 幾乎一樣，兩則留一則即可` });
            break;
          }
        }
        itemTexts.push({ ref: str(v.variant_ref) ? v.variant_ref : `#${j + 1}`, text: rewrite });

        const swap = str(source) ? swappedWords(source, rewrite) : null;
        if (swap) {
          swaps += 1;
          const connectiveSwap = CONNECTIVES.has(swap[0]) && CONNECTIVES.has(swap[1]);
          if (PREPOSITIONS.has(swap[0]) && PREPOSITIONS.has(swap[1])) {
            // 介系詞互換在下面的改錯檢查一起處理（交給老師），這裡不重複標
          } else if (isInflectionSwap(swap[0], swap[1])) {
            // go → went、help → helps：只是詞形，屬於改錯
            if (type !== "LEXICAL") add("MECHANICAL_SWAP", `${vp}`, `只改了詞形（${swap[0]} → ${swap[1]}），這是改錯，不是表達升級`);
          } else if (type === "LEXICAL" || type === "COLLOCATION" || (type === "COHERENCE" && connectiveSwap)) {
            // M1.1-b：只換一個字也可能有教學價值（更精準、更進階、更自然的搭配、更適合的語域）→ 保留，請老師確認
            add("SINGLE_WORD_VALUE", `${vp}`, `只換了一個字（${swap[0]} → ${swap[1]}），請老師確認是否帶來更精準的字義、更自然的搭配或更適合的語域`);
          } else {
            // 其他類型一定標錯了：validateExpressionUpgrade 會先自動改標籤，走到這裡代表沒有改到
            add("MECHANICAL_SWAP", `${vp}`, connectiveSwap
              ? `只換了連接詞（${swap[0]} → ${swap[1]}）卻標成 ${type}。換連接詞請標 COHERENCE，並說明邏輯關係怎麼變`
              : `只換了一個字（${swap[0]} → ${swap[1]}）卻標成 ${type}。單字替換請標 LEXICAL 或 COLLOCATION，並說明為什麼更好`);
          }
        }

        for (const n of numbersIn(rewrite)) {
          if (!essayNumbers.has(n)) {
            add("FABRICATED_NUMBER", `${vp}.rewrite_en`, `出現作文裡沒有的數字「${n}」。不可以替學生捏造數據或事實`);
          }
        }
        // M1：原文沒有的數量詞、研究／統計說法，不論是否標「意思有調整」一律退回
        for (const w of numberWordsIn(rewrite)) {
          if (!essayNumberWords.has(w)) {
            add("UNSUPPORTED_DATA", `${vp}.rewrite_en`, `加了作文裡沒有的數量「${w}」。原文沒有的數據不可以出現在改寫中（即使標成意思有調整也不行）；請改回原文的說法`);
          }
        }
        for (const c of unsupportedClaims(rewrite, essay)) {
          add("UNSUPPORTED_DATA", `${vp}.rewrite_en`, `出現作文裡沒有的「${c}」這類研究／統計／專家說法。不可以替學生捏造證據`);
        }
        for (const cap of midSentenceCapitals(rewrite)) {
          if (!essayLower.includes(cap.toLowerCase())) {
            flags.push({ path: `${vp}.rewrite_en`, kind: "POSSIBLE_NEW_PROPER_NOUN", blocks_publish: true, detail: `「${cap}」不在原文中，請確認不是捏造的人名、地名或機構；確認前不能發布這一則` });
          }
        }
        if (str(source) && tokens(rewrite).length > Math.max(40, tokens(source).length * 3)) {
          flags.push({ path: `${vp}.rewrite_en`, kind: "LONG_REWRITE", blocks_publish: false, detail: "改寫長度超過原句三倍，學生可能難以吸收" });
        }

        if (str(source) && nr !== normaliseEn(source)) {
          if (habitualWould(source, rewrite) === "UNSURE") {
            add("HABITUAL_WOULD_CHECK", `${vp}.rewrite_en`, "改寫用 would 表示過去習慣，請老師確認上下文確實是反覆發生的事（不是假設語氣）");
          }
          const prepSwap = swappedWords(source, rewrite);
          if (prepSwap && PREPOSITIONS.has(prepSwap[0]) && PREPOSITIONS.has(prepSwap[1])) {
            // a person with wisdom → of wisdom：介系詞的選擇可能是改錯，也可能是更自然的搭配，程式分不出來 → 老師確認
            add("SINGLE_WORD_VALUE", `${vp}`, `只換了介系詞（${prepSwap[0]} → ${prepSwap[1]}），請老師確認這是更自然的搭配，還是單純改錯`);
          } else if (isCorrectionOnly(source, rewrite)) {
            add("CORRECTION_ONLY", vp, "這個版本只是把文法改對（差別都是冠詞、時態、介系詞等），沒有表達上的升級。改錯可以寫進 teaching_point_zh，但不能單獨當成一個版本");
          }
          const par = parallelSwapIn(source, rewrite);
          if (par) {
            add("PARALLEL_SWAP", vp, `${par[0]} → ${par[1]} 是同一程度的換字，沒有比較好（甚至改了意思）。請刪掉或換成真正的升級`);
          }
          for (const sh of semanticShifts(source, rewrite)) {
            const strongerClaim = sh.direction === "STRONGER" && (sh.axis === "CERTAINTY" || sh.axis === "STANCE") && !sh.soft;
            if (sh.modalOnly && v.preserves_meaning === true) {
              add("MODAL_NUANCE", `${vp}.rewrite_en`, `${sh.evidence}。標成完全保留原意不夠精確，請老師確認`);
            } else if (v.preserves_meaning === true && strongerClaim) {
              add("SEMANTIC_SHIFT", `${vp}.rewrite_en`, `${SEMANTIC_AXIS_LABEL_ZH[sh.axis]}變強了（${sh.evidence}），卻標成完全保留原意。請保留原句的語氣強度，或改標 preserves_meaning=false 並說明`);
            } else {
              flags.push({ path: `${vp}.rewrite_en`, kind: "SEMANTIC_SHIFT", blocks_publish: false, axis: sh.axis, detail: `${SEMANTIC_AXIS_LABEL_ZH[sh.axis]}：${sh.evidence}` });
            }
          }
          devicePairs.push({ source, rewrite });
        }
      }

      for (const field of ["translation_zh", "teaching_point_zh", "usage_context_zh"] as const) {
        if (!str(v[field]) || !CJK.test(v[field] as string)) add("NOT_CHINESE", `${vp}.${field}`, "需要繁體中文");
      }

      if (typeof v.preserves_meaning !== "boolean" || typeof v.extends_idea !== "boolean") {
        add("MALFORMED", vp, "preserves_meaning 與 extends_idea 必須是布林值");
      } else {
        if (type === "IDEA_DEVELOPMENT" && !v.extends_idea) {
          add("MEANING_FLAGS_INCONSISTENT", vp, "IDEA_DEVELOPMENT 一定是發展了觀點，extends_idea 必須是 true");
        }
        if (v.extends_idea && v.preserves_meaning) {
          add("MEANING_FLAGS_INCONSISTENT", vp, "發展了觀點就不是「完全保留原意」，preserves_meaning 必須是 false");
        }
        if (!v.preserves_meaning && (!str(v.meaning_change_note_zh) || !CJK.test(v.meaning_change_note_zh as string))) {
          add("MEANING_FLAGS_INCONSISTENT", `${vp}.meaning_change_note_zh`, "沒有完全保留原意時，必須用中文說明多了或少了什麼");
        }
      }
    });

    if (item.variants.length >= VARIANT_COUNT.min && itemTypes.size < MIN_DISTINCT_TYPES_PER_ITEM) {
      add("TOO_FEW_TYPES", `${p}.variants`, `每一處至少要有 ${MIN_DISTINCT_TYPES_PER_ITEM} 種不同的改寫類型，避免只是換字`);
    }
    if (item.variants.length > 0 && swaps === item.variants.length) {
      add("MECHANICAL_SWAP", `${p}.variants`, "這一處的每個改寫都只換了一個字，請加入句型、搭配或銜接層次的改寫");
    }
  });

  if (typeCount.size < MIN_DISTINCT_TYPES_OVERALL && raw.items.length >= minItems) {
    add("TOO_FEW_TYPES", "items", `整份至少要涵蓋 ${MIN_DISTINCT_TYPES_OVERALL} 種改寫類型，目前只有 ${typeCount.size} 種`);
  }
  const dc = deviceCounts(devicePairs);
  const overused = ([["inversion", "倒裝句"], ["cleft", "分裂句（It is … that / What … is）"], ["whichTail", "句尾補充的 , which …"]] as const)
    .filter(([k]) => dc[k] > MAX_DEVICE_PER_OUTPUT)
    .map(([k, zh]) => `${zh} ${dc[k]} 則`);
  if (overused.length > 0) {
    add("DEVICE_OVERUSE", "items", `${overused.join("、")}，每一種整份最多 ${MAX_DEVICE_PER_OUTPUT} 則。高級句型要用在最適合的地方，其他版本改用搭配詞、精準用字或銜接`);
  }
  const lexical = typeCount.get("LEXICAL") ?? 0;
  if (variantTotal > 0 && lexical / variantTotal > MAX_LEXICAL_SHARE) {
    add("LEXICAL_OVERUSE", "items", `LEXICAL 佔 ${lexical}/${variantTotal}，超過 ${MAX_LEXICAL_SHARE * 100}%。困難字彙不是高品質表達的唯一標準`);
  }

  if (Array.isArray(raw.learnables)) {
    if (raw.learnables.length < LEARNABLE_COUNT.min || raw.learnables.length > LEARNABLE_COUNT.max) {
      add("COUNT_OUT_OF_RANGE", "learnables", `需要 ${LEARNABLE_COUNT.min}–${LEARNABLE_COUNT.max} 個學習單位，實際 ${raw.learnables.length}`);
    }
    raw.learnables.forEach((l, k) => {
      const lp = `learnables[${k}]`;
      if (!isObj(l)) { add("MALFORMED", lp, "必須是物件"); return; }
      if (!str(l.learnable_ref)) add("MISSING_TEXT", `${lp}.learnable_ref`, "缺少 learnable_ref（L1、L2…）");
      else if (seenRefs.has(l.learnable_ref)) add("DUPLICATE_REF", `${lp}.learnable_ref`, `${l.learnable_ref} 重複`);
      else seenRefs.add(l.learnable_ref);
      if (!LEARNABLE_KINDS.includes(l.kind as LearnableKind)) add("INVALID_ENUM", `${lp}.kind`, `必須是 ${LEARNABLE_KINDS.join(" / ")}`);
      if (!str(l.text_en)) add("MISSING_TEXT", `${lp}.text_en`, "缺少英文");
      if (!str(l.meaning_zh) || !CJK.test(l.meaning_zh)) add("NOT_CHINESE", `${lp}.meaning_zh`, "需要繁體中文");
      if (str(l.text_en)) {
        const words = fixedWordCount(l.text_en);
        const max = l.kind === "PATTERN" ? PATTERN_MAX_WORDS : LEARNABLE_MAX_WORDS;
        if (words > max) {
          add("LEARNABLE_TOO_LONG", `${lp}.text_en`, `「${l.text_en}」固定的部分有 ${words} 個字（上限 ${max}）。學習單位要短、能搬到別的題目；整句請改成 PATTERN 並用 ... 標出可替換的位置`);
        }
      }
      if (!str(l.reusable_pattern)) add("MISSING_TEXT", `${lp}.reusable_pattern`, "缺少可套用的骨架（例如 impose a blanket ban on + N）");
      if (!str(l.pattern_explanation_zh) || !CJK.test(l.pattern_explanation_zh)) add("NOT_CHINESE", `${lp}.pattern_explanation_zh`, "需要繁體中文說明怎麼用、為什麼好");
      if (!Array.isArray(l.usage_constraints) || l.usage_constraints.length < USAGE_CONSTRAINT_COUNT.min || l.usage_constraints.length > USAGE_CONSTRAINT_COUNT.max) {
        add("COUNT_OUT_OF_RANGE", `${lp}.usage_constraints`, `需要 ${USAGE_CONSTRAINT_COUNT.min}–${USAGE_CONSTRAINT_COUNT.max} 條使用限制`);
      } else if (!l.usage_constraints.every((c) => str(c) && CJK.test(c))) {
        add("NOT_CHINESE", `${lp}.usage_constraints`, "使用限制需要繁體中文");
      }
      validateTransferExamples(l, lp, essay, add);
      if (!Array.isArray(l.source_variant_refs) || l.source_variant_refs.length === 0) {
        add("UNKNOWN_SOURCE_REF", `${lp}.source_variant_refs`, "至少要指向一個改寫");
        return;
      }
      const known = l.source_variant_refs.filter((r) => typeof r === "string" && variantText.has(r)) as string[];
      if (known.length !== l.source_variant_refs.length) {
        add("UNKNOWN_SOURCE_REF", `${lp}.source_variant_refs`, "指向了不存在的 variant_ref");
      }
      if (str(l.text_en) && known.length > 0) {
        const text = l.text_en;
        const pat = str(l.reusable_pattern) ? l.reusable_pattern : "";
        // 學習單位與骨架分開檢查：兩個都要出自來源改寫（骨架允許 A／B 替代、佔位符、詞形變化）
        for (const [field, value, label] of [["text_en", text, "學習單位"], ["reusable_pattern", pat, "骨架"]] as const) {
          if (!value) continue;
          let results = known.map((ref) => matchPattern(value, variantText.get(ref) ?? "").result);
          // 學習單位只是骨架的一個例子（My dream is to + V ↔ My dream／goal is to）：骨架在來源裡就交給老師確認，不退回
          if (field === "text_en" && pat && results.every((r) => r === "NONE") && matchPattern(pat, text).result === "MATCH"
            && known.some((ref) => matchPattern(pat, variantText.get(ref) ?? "").result === "MATCH")) {
            results = ["UNCERTAIN"];
          }
          if (results.every((r) => r === "NONE")) add("LEARNABLE_NOT_IN_SOURCE", `${lp}.${field}`, `${label}「${value}」沒有出現在它宣稱的來源改寫中`);
          else if (!results.includes("MATCH")) add("PATTERN_UNCERTAIN", `${lp}.${field}`, `程式無法確定${label}「${value}」是否出自它的來源改寫，請老師確認`);
        }
      }
    });
  }

  return { issues, flags };
}

// ─────────────────────────────────────────────────────────────
// M1.1 嚴重程度：只有 BLOCKER 會讓整份重做；有問題的單一項目移除，其他保留
// ─────────────────────────────────────────────────────────────

const BLOCKER_KINDS = new Set<ExprIssueKind>([
  "WRONG_SCHEMA_VERSION", "QUOTE_NOT_IN_ESSAY", "FABRICATED_NUMBER", "UNSUPPORTED_DATA",
  "DUPLICATE_REF", "UNKNOWN_SOURCE_REF", "TOO_FEW_USABLE",
]);
const ITEM_REJECT_KINDS = new Set<ExprIssueKind>([
  "REWRITE_SAME_AS_SOURCE", "DUPLICATE_REWRITE", "PARALLEL_SWAP", "CORRECTION_ONLY", "MECHANICAL_SWAP",
  "MEANING_FLAGS_INCONSISTENT", "SEMANTIC_SHIFT", "INVALID_ENUM", "MISSING_TEXT", "NOT_CHINESE", "MALFORMED",
  "DUPLICATE_SOURCE", "LEARNABLE_NOT_IN_SOURCE", "TRANSFER_EXAMPLE_INVALID", "SOURCE_REMOVED",
]);

type Target =
  | { unit: "item"; i: number }
  | { unit: "variant"; i: number; j: number }
  | { unit: "learnable"; k: number }
  | { unit: "transfer_example"; k: number; m: number };

/** 這個問題要退回哪一個單位；null 表示沒有可以單獨退回的單位 */
function rejectTarget(path: string): Target | null {
  let m = path.match(/^learnables\[(\d+)\]\.transfer_examples\[(\d+)\]/);
  if (m) return { unit: "transfer_example", k: +m[1], m: +m[2] };
  m = path.match(/^items\[(\d+)\]\.variants\[(\d+)\]/);
  if (m) return { unit: "variant", i: +m[1], j: +m[2] };
  m = path.match(/^learnables\[(\d+)\]/);
  if (m) {
    // 使用限制寫不好 → 老師確認，不退回整個學習單位
    if (/\.usage_constraints$/.test(path)) return null;
    return { unit: "learnable", k: +m[1] };
  }
  m = path.match(/^items\[(\d+)\](?:\.(item_ref|source_quote))?$/);
  if (m) return { unit: "item", i: +m[1] };
  return null;
}

/** 依種類與位置決定嚴重程度 */
export function severityOf(issue: ExprIssue): ExprSeverity {
  if (BLOCKER_KINDS.has(issue.kind)) return "BLOCKER";
  if (issue.kind === "MALFORMED" && rejectTarget(issue.path) === null) return "BLOCKER"; // 最外層結構錯誤
  if (ITEM_REJECT_KINDS.has(issue.kind) && rejectTarget(issue.path) !== null) return "ITEM_REJECT";
  return "NEEDS_REVIEW";
}

function refOf(raw: Record<string, unknown>, t: Target): { ref: string; removed: unknown } {
  const items = (raw.items as Record<string, unknown>[]) ?? [];
  const learnables = (raw.learnables as Record<string, unknown>[]) ?? [];
  switch (t.unit) {
    case "item": { const it = items[t.i]; return { ref: String(it?.item_ref ?? `處 ${t.i + 1}`), removed: it }; }
    case "variant": { const v = (items[t.i]?.variants as Record<string, unknown>[] | undefined)?.[t.j]; return { ref: String(v?.variant_ref ?? `處 ${t.i + 1} 第 ${t.j + 1} 則`), removed: v }; }
    case "learnable": { const l = learnables[t.k]; return { ref: String(l?.learnable_ref ?? `學習單位 ${t.k + 1}`), removed: l }; }
    case "transfer_example": { const l = learnables[t.k]; const e = (l?.transfer_examples as unknown[] | undefined)?.[t.m]; return { ref: `${String(l?.learnable_ref ?? `學習單位 ${t.k + 1}`)} 例句 ${t.m + 1}`, removed: e }; }
  }
}

/** 移除被退回的單位（回傳新物件，不改原始輸出） */
function removeTargets(raw: Record<string, unknown>, targets: Target[]): { out: Record<string, unknown>; orphaned: Record<string, unknown>[]; pruned: string[] } {
  const out = JSON.parse(JSON.stringify(raw)) as Record<string, unknown>;
  const items = out.items as Record<string, unknown>[];
  const learnables = Array.isArray(out.learnables) ? (out.learnables as Record<string, unknown>[]) : [];
  const drop = (arr: unknown[], idx: Set<number>) => arr.filter((_, n) => !idx.has(n));
  const byItem = new Map<number, Set<number>>(), byLearnable = new Map<number, Set<number>>();
  const dropItems = new Set<number>(), dropLearnables = new Set<number>();
  for (const t of targets) {
    if (t.unit === "item") dropItems.add(t.i);
    else if (t.unit === "variant") { if (!byItem.has(t.i)) byItem.set(t.i, new Set()); byItem.get(t.i)!.add(t.j); }
    else if (t.unit === "learnable") dropLearnables.add(t.k);
    else { if (!byLearnable.has(t.k)) byLearnable.set(t.k, new Set()); byLearnable.get(t.k)!.add(t.m); }
  }
  items.forEach((it, i) => { const d = byItem.get(i); if (d && Array.isArray(it.variants)) it.variants = drop(it.variants as unknown[], d); });
  learnables.forEach((l, k) => { const d = byLearnable.get(k); if (d && Array.isArray(l.transfer_examples)) l.transfer_examples = drop(l.transfer_examples as unknown[], d); });
  // 沒有改寫的處、被退回的處 → 移除
  out.items = items.filter((it, i) => !dropItems.has(i) && !(Array.isArray(it.variants) && it.variants.length === 0));
  // 學習單位指向的改寫若被移除，拿掉那個指向
  const alive = new Set<string>();
  for (const it of out.items as Record<string, unknown>[]) for (const v of (it.variants as Record<string, unknown>[]) ?? []) if (typeof v?.variant_ref === "string") alive.add(v.variant_ref);
  const kept = learnables
    .filter((_, k) => !dropLearnables.has(k))
    .map((l) => (Array.isArray(l.source_variant_refs) ? { ...l, source_variant_refs: (l.source_variant_refs as unknown[]).filter((r) => typeof r !== "string" || alive.has(r) || !wasVariantRef(raw, r)) } : l));
  // 來源改寫全被退回的學習單位一併移除（原本有來源、現在沒有）
  const orphaned = kept.filter((l) => Array.isArray(l.source_variant_refs) && l.source_variant_refs.length === 0);
  out.learnables = kept.filter((l) => !orphaned.includes(l));
  const before = new Map(learnables.map((l) => [l.learnable_ref, Array.isArray(l.source_variant_refs) ? l.source_variant_refs.length : 0]));
  const pruned = kept.filter((l) => Array.isArray(l.source_variant_refs) && l.source_variant_refs.length < (before.get(l.learnable_ref) ?? 0)).map((l) => String(l.learnable_ref));
  return { out, orphaned, pruned };
}

function wasVariantRef(raw: Record<string, unknown>, ref: string): boolean {
  for (const it of (raw.items as Record<string, unknown>[]) ?? []) for (const v of (it?.variants as Record<string, unknown>[]) ?? []) if (v?.variant_ref === ref) return true;
  return false;
}

/**
 * 驗證並整理 AI 輸出（M1.1）：
 *   1. 有 BLOCKER → 整份不通過（呼叫端才會重新生成）
 *   2. 有 ITEM_REJECT → 只移除那個項目，重新檢查，直到沒有可退回的項目（最多 6 輪）
 *   3. 剩下的問題 → NEEDS_REVIEW，以旗標交給老師
 *   4. 移除後可用的處數不足 → BLOCKER（TOO_FEW_USABLE）
 */
/** 模型常用的非正式類型名稱 → 正式類型（只修明顯同義的；其他仍退回） */
const UPGRADE_TYPE_ALIASES: Record<string, UpgradeType> = {
  PATTERN: "STRUCTURAL", SENTENCE_PATTERN: "STRUCTURAL", STRUCTURE: "STRUCTURAL", SYNTAX: "STRUCTURAL",
  VOCABULARY: "LEXICAL", WORD_CHOICE: "LEXICAL", PHRASE: "COLLOCATION", TRANSITION: "COHERENCE", CONNECTOR: "COHERENCE",
};

/** 修正類型標籤（回傳新物件與被修正的 variant_ref） */
function repairLabels(raw: unknown): { value: unknown; repaired: Map<string, string> } {
  const repaired = new Map<string, string>();
  if (!isObj(raw) || !Array.isArray(raw.items)) return { value: raw, repaired };
  const value = JSON.parse(JSON.stringify(raw)) as Record<string, unknown>;
  for (const it of value.items as Record<string, unknown>[]) {
    for (const v of (isObj(it) && Array.isArray(it.variants) ? it.variants : []) as Record<string, unknown>[]) {
      const t = typeof v?.upgrade_type === "string" ? v.upgrade_type.trim().toUpperCase() : "";
      if (t && !(UPGRADE_TYPES as readonly string[]).includes(String(v.upgrade_type)) && UPGRADE_TYPE_ALIASES[t]) {
        repaired.set(String(v.variant_ref), `${String(v.upgrade_type)} → ${UPGRADE_TYPE_ALIASES[t]}`);
        v.upgrade_type = UPGRADE_TYPE_ALIASES[t];
      }
      // M1.1-b：只換一個字卻標成句型、修辭等類型 → 重新分類（連接詞 → COHERENCE，其他 → LEXICAL），不退回
      const source = typeof it.source_quote === "string" ? it.source_quote : "";
      const rewrite = typeof v?.rewrite_en === "string" ? v.rewrite_en : "";
      const swap = source && rewrite ? swappedWords(source, rewrite) : null;
      const cur = String(v?.upgrade_type ?? "");
      if (swap && !isInflectionSwap(swap[0], swap[1]) && (UPGRADE_TYPES as readonly string[]).includes(cur)) {
        const connective = CONNECTIVES.has(swap[0]) && CONNECTIVES.has(swap[1]);
        const target: UpgradeType = connective ? "COHERENCE" : "LEXICAL";
        const allowed = cur === "LEXICAL" || cur === "COLLOCATION" || (cur === "COHERENCE" && connective);
        if (!allowed) {
          repaired.set(String(v.variant_ref), `${cur} → ${target}（只換了 ${swap[0]} → ${swap[1]}）`);
          v.upgrade_type = target;
        }
      }
    }
  }
  return { value, repaired };
}

export function validateExpressionUpgrade(
  raw: unknown,
  essay: string,
  options: ValidateOptions = {},
): ExprValidation {
  const rejected: RejectedEntry[] = [];
  const { value: relabeled, repaired } = repairLabels(raw);
  const pruned = new Set<string>();
  let current: unknown = relabeled;
  for (let round = 0; round < 6; round += 1) {
    const { issues, flags } = collectExpressionIssues(current, essay, options);
    const blockers = issues.filter((x) => severityOf(x) === "BLOCKER");
    const review = issues.filter((x) => severityOf(x) === "NEEDS_REVIEW");
    if (blockers.length > 0) return { ok: false, issues: blockers, rejected, review };
    const rejects = issues.filter((x) => severityOf(x) === "ITEM_REJECT");
    const cur = current as Record<string, unknown>;
    if (rejects.length === 0) {
      const items = (cur.items as unknown[]) ?? [];
      const floor = Math.min(3, options.minItems ?? ITEM_COUNT.min);
      if (items.length < floor) {
        return { ok: false, issues: [{ kind: "TOO_FEW_USABLE", path: "items", detail: `退回有問題的項目後只剩 ${items.length} 處可用（至少需要 ${floor} 處）` }], rejected, review };
      }
      // 修過的類型標籤：依整理後的位置標給老師
      (cur.items as Record<string, unknown>[]).forEach((it, i) => (it.variants as Record<string, unknown>[]).forEach((v, j) => {
        const note = repaired.get(String(v.variant_ref));
        if (note) review.push({ kind: "LABEL_REPAIRED", path: `items[${i}].variants[${j}].upgrade_type`, detail: `類型標籤 ${note} 已自動修正，請老師確認` });
      }));
      const reviewFlags: QualityFlag[] = review.map((x) => ({ path: x.path, kind: "NEEDS_REVIEW", blocks_publish: false, detail: x.detail }));
      return { ok: true, value: cur as unknown as ExpressionUpgradeOutput, flags: [...flags, ...reviewFlags], rejected, review };
    }
    const targets: Target[] = [];
    const seen = new Set<string>();
    for (const x of rejects) {
      const t = rejectTarget(x.path)!;
      const key = JSON.stringify(t);
      if (seen.has(key)) continue;
      seen.add(key);
      // 同一則改寫被退回時，它底下的問題不用重複記
      const info = refOf(cur, t);
      if (x.kind === "LEARNABLE_NOT_IN_SOURCE" && pruned.has(info.ref)) {
        rejected.push({ unit: t.unit, ref: info.ref, kind: "SOURCE_REMOVED", detail: `支持它的來源改寫已被退回，剩下的來源改寫沒有用到它（${x.detail}）`, removed: info.removed });
      } else rejected.push({ unit: t.unit, ref: info.ref, kind: x.kind, detail: x.detail, removed: info.removed });
      targets.push(t);
    }
    const { out, orphaned, pruned: shortened } = removeTargets(cur, targets);
    shortened.forEach((r) => pruned.add(r));
    for (const l of orphaned) rejected.push({ unit: "learnable", ref: String(l.learnable_ref ?? "?"), kind: "SOURCE_REMOVED", detail: "它的來源改寫都已被退回", removed: l });
    current = out;
  }
  const { issues } = collectExpressionIssues(current, essay, options);
  return { ok: false, issues: issues.length ? issues : [{ kind: "MALFORMED", path: "$", detail: "整理後仍無法穩定" }], rejected, review: [] };
}

/** 把缺漏清單整理成餵回模型的修正指示 */
const REPAIR_HINT: Partial<Record<ExprIssueKind, string>> = {
  REWRITE_SAME_AS_SOURCE: "和原句一樣（或只差標點）的版本請【刪掉】，或換成另一個方向的真正升級；每處只要有 3 個好版本就夠了。",
  MECHANICAL_SWAP: "只換一個字的版本：要嘛改標 LEXICAL（換連接詞則標 COHERENCE）並說明理由，要嘛刪掉、換成句型或片語層次的升級。",
  LEARNABLE_NOT_IN_SOURCE: "學習單位的固定部分要照改寫裡的字詞順序寫；可以用字典形式與 ...，但不能改寫裡沒有的字或改變字序。",
  LEXICAL_OVERUSE: "把部分 LEXICAL 版本換成搭配詞、句構、修辭或銜接層次的升級。",
  TOO_FEW_TYPES: "同一處的版本要涵蓋至少兩種不同類型。",
  UNSUPPORTED_DATA: "把原文沒有的數字、數量、研究或統計說法拿掉，改回原文的說法（例如 a huge amount of water 就維持 a huge amount，不要變成 thousands of liters）。",
  CORRECTION_ONLY: "只是改對文法的版本請刪掉；這一處如果只剩兩個好版本，給兩個就可以。",
  PARALLEL_SWAP: "同一程度的換字（think → believe、danger → risk）請刪掉；這一處如果只剩兩個好版本，給兩個就可以。",
  SEMANTIC_SHIFT: "保留原句的語氣強度（may 不要變 will、should 不要變 must），或把 preserves_meaning 改成 false 並在 meaning_change_note_zh 說明。",
  DEVICE_OVERUSE: "倒裝、分裂句、句尾 which 每一種整份最多 2 則；超過的版本改成自然的搭配詞、精準用字或銜接升級。",
  LEARNABLE_TOO_LONG: "學習單位只留可以搬走的核心（一般 2–6 個字），題目專屬的名詞換成 ... 或 N。",
  TRANSFER_EXAMPLE_INVALID: "遷移例句要：用到這個表達、每句一個不同的學測題目、不抄作文原文、不用「研究顯示」。",
};

export function expressionRepairInstruction(issues: readonly ExprIssue[]): string {
  const kinds = [...new Set(issues.map((i) => i.kind))];
  const hints = kinds.map((k) => REPAIR_HINT[k]).filter(Boolean).map((h) => `  ★ ${h}`);
  return [
    "你上一次的輸出沒有通過驗證。請重新輸出【完整】的 JSON（不是只輸出修正的部分），修正以下問題：",
    ...issues.slice(0, 40).map((i) => `  - [${i.kind}] ${i.path}：${i.detail}`),
    issues.length > 40 ? `  …另有 ${issues.length - 40} 項，同類問題請一併修正` : "",
    hints.length > 0 ? "修正方式：" : "",
    ...hints,
  ].filter(Boolean).join("\n");
}
