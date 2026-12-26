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

export const EXPRESSION_SCHEMA_VERSION = "expr-v1" as const;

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
export const VARIANT_COUNT = { min: 3, max: 5 } as const;
export const MIN_DISTINCT_TYPES_PER_ITEM = 2;
export const MIN_DISTINCT_TYPES_OVERALL = 4;
export const MAX_LEXICAL_SHARE = 0.4;
export const LEARNABLE_COUNT = { min: 3, max: 30 } as const;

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

export interface Learnable {
  /** L1…L30 */
  learnable_ref: string;
  kind: LearnableKind;
  /** 句型用 ... 表示可替換的位置，例如 "not only ... but also ..." */
  text_en: string;
  meaning_zh: string;
  /** 一句新的、與學生作文無關的例句，讓學生知道怎麼搬到別的題目 */
  example_en: string;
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

/** 驗證通過但值得老師留意的事情。不擋發布，只顯示在教師端。 */
export interface QualityFlag {
  path: string;
  kind: "POSSIBLE_NEW_PROPER_NOUN" | "LONG_REWRITE" | "POSSIBLE_NEW_QUANTITY";
  detail: string;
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
  | "LEARNABLE_NOT_IN_SOURCE";

export interface ExprIssue {
  readonly kind: ExprIssueKind;
  readonly path: string;
  readonly detail: string;
}

export type ExprValidation =
  | { ok: true; value: ExpressionUpgradeOutput; flags: QualityFlag[] }
  | { ok: false; issues: ExprIssue[] };

export function isExprOk(
  r: ExprValidation,
): r is { ok: true; value: ExpressionUpgradeOutput; flags: QualityFlag[] } {
  return r.ok === true;
}

// ─────────────────────────────────────────────────────────────
// 文字工具（純函式，前後端共用）
// ─────────────────────────────────────────────────────────────

const CJK = /[\u3400-\u9fff]/;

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

/**
 * 兩句是否只差「一個字換成另一個字」。
 * 這是機械式同義字替換最典型的樣子：I think → I believe、good → beneficial。
 */
export function isSingleWordSwap(a: string, b: string): boolean {
  return swappedWords(a, b) !== null;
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

const WILDCARD = /(?:\.{3}|…)(?:(?:ing|ed|s)\b)?|\bdo(?:ing)?\s+sth\b|\bp\.p\.?|\b[ABXY]\b|\[[^\]]*\]|\([^)]*\)|[\u3400-\u9fff]+|\b(?:sb'?s?|sth|one's|oneself|someone'?s?|somebody'?s?|something|V-ing|to V|adj|N|V)\b/;

/** 把學習單位切成「固定片段」，每段是詞形還原後的字 */
/** 「A + B + C」寫法中代表可替換位置的詞（只在含 + 時才當成佔位詞，避免誤殺 be subject to 這類真搭配） */
const PLUS_PLACEHOLDERS = /^(?:adjective|adj|adverb|adv|s|subject|v|verb|n|noun|o|object|sb|sth|someone|something|p\.p|pp|人|事|物)$/i;

/** 冠詞隨用法變動（keep a promise ↔ kept the promises），比對時兩邊都略過。this／that 不略過（so ... that ... 要靠 that）；fill the gap ↔ fill that gap 靠片段內的小間隙 */
const DETERMINERS = new Set(["a", "an", "the"]);

export function learnableFragments(text: string): string[][] {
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

/** 依作文長度決定最少幾處：句子數與 5 取小，但至少 3 */
export function minItemsForEssay(essay: string): number {
  const sentences = essay.split(/(?<=[.!?])\s+/).filter((s) => tokens(s).length >= 3).length;
  return Math.max(3, Math.min(ITEM_COUNT.min, sentences));
}

export function validateExpressionUpgrade(
  raw: unknown,
  essay: string,
  options: ValidateOptions = {},
): ExprValidation {
  const issues: ExprIssue[] = [];
  const flags: QualityFlag[] = [];
  const add = (kind: ExprIssueKind, path: string, detail: string) => issues.push({ kind, path, detail });

  if (!isObj(raw)) return { ok: false, issues: [{ kind: "MALFORMED", path: "$", detail: "輸出必須是 JSON 物件" }] };
  if (raw.schema_version !== EXPRESSION_SCHEMA_VERSION) {
    add("WRONG_SCHEMA_VERSION", "schema_version", `必須是 "${EXPRESSION_SCHEMA_VERSION}"`);
  }
  if (!Array.isArray(raw.items)) {
    add("MALFORMED", "items", "items 必須是陣列");
    return { ok: false, issues };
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

        const swap = str(source) ? swappedWords(source, rewrite) : null;
        if (swap) {
          swaps += 1;
          const connectiveSwap = CONNECTIVES.has(swap[0]) && CONNECTIVES.has(swap[1]);
          if (type !== "LEXICAL" && !(type === "COHERENCE" && connectiveSwap)) {
            add("MECHANICAL_SWAP", `${vp}`, connectiveSwap
              ? `只換了連接詞（${swap[0]} → ${swap[1]}）卻標成 ${type}。換連接詞請標 COHERENCE，並說明邏輯關係怎麼變`
              : `只換了一個字（${swap[0]} → ${swap[1]}）卻標成 ${type}。單字替換只能標 LEXICAL，而且要說明為什麼這個字更精準`);
          }
        }

        for (const n of numbersIn(rewrite)) {
          if (!essayNumbers.has(n)) {
            add("FABRICATED_NUMBER", `${vp}.rewrite_en`, `出現作文裡沒有的數字「${n}」。不可以替學生捏造數據或事實`);
          }
        }
        for (const w of numberWordsIn(rewrite)) {
          if (essayNumberWords.has(w)) continue;
          if (v.preserves_meaning === true) {
            add("FABRICATED_NUMBER", `${vp}.rewrite_en`, `加了作文裡沒有的數量「${w}」卻標成完全保留原意。不可以替學生捏造數據；若只是語氣上的誇飾，請改標 preserves_meaning=false 並說明`);
          } else {
            flags.push({ path: `${vp}.rewrite_en`, kind: "POSSIBLE_NEW_QUANTITY", detail: `「${w}」這個數量不在原文中，請確認不是捏造的事實` });
          }
        }
        for (const cap of midSentenceCapitals(rewrite)) {
          if (!essayLower.includes(cap.toLowerCase())) {
            flags.push({ path: `${vp}.rewrite_en`, kind: "POSSIBLE_NEW_PROPER_NOUN", detail: `「${cap}」不在原文中，請確認不是捏造的人名、地名或機構` });
          }
        }
        if (str(source) && tokens(rewrite).length > Math.max(40, tokens(source).length * 3)) {
          flags.push({ path: `${vp}.rewrite_en`, kind: "LONG_REWRITE", detail: "改寫長度超過原句三倍，學生可能難以吸收" });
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
      if (!str(l.example_en)) add("MISSING_TEXT", `${lp}.example_en`, "缺少例句");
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
        const found = known.some((ref) => learnableAppearsIn(text, variantText.get(ref) ?? ""));
        if (!found) add("LEARNABLE_NOT_IN_SOURCE", `${lp}.text_en`, `「${l.text_en}」沒有出現在它宣稱的來源改寫中`);
      }
    });
  }

  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, value: raw as unknown as ExpressionUpgradeOutput, flags };
}

/** 把缺漏清單整理成餵回模型的修正指示 */
const REPAIR_HINT: Partial<Record<ExprIssueKind, string>> = {
  REWRITE_SAME_AS_SOURCE: "和原句一樣（或只差標點）的版本請【刪掉】，或換成另一個方向的真正升級；每處只要有 3 個好版本就夠了。",
  MECHANICAL_SWAP: "只換一個字的版本：要嘛改標 LEXICAL（換連接詞則標 COHERENCE）並說明理由，要嘛刪掉、換成句型或片語層次的升級。",
  LEARNABLE_NOT_IN_SOURCE: "學習單位的固定部分要照改寫裡的字詞順序寫；可以用字典形式與 ...，但不能改寫裡沒有的字或改變字序。",
  LEXICAL_OVERUSE: "把部分 LEXICAL 版本換成搭配詞、句構、修辭或銜接層次的升級。",
  TOO_FEW_TYPES: "同一處的版本要涵蓋至少兩種不同類型。",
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
