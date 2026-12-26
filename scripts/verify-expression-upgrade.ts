/**
 * Writing Expression Upgrade（M0／M1）的自我檢查
 *
 *   npm run verify:expression-upgrade
 *
 * 🛑 不呼叫 DeepSeek。所有模型呼叫都是注入的假函式。
 *
 * 三組：
 *   A. 驗證器：合格範例通過；每一種「該退回的輸出」都被退回，而且退回的理由正確
 *   B. 生成流程：快取、重試修正、失敗路徑、force 重跑、來源資訊
 *   C. prompt：版本指紋穩定、輸入雜湊會隨內容改變、prompt 內含所有列舉值
 */

import {
  EXPRESSION_SCHEMA_VERSION,
  LEARNABLE_COUNT,
  LEARNABLE_KINDS,
  TRANSFER_EXAMPLE_COUNT,
  VARIANT_COUNT,
  PROFICIENCY_LEVELS,
  UPGRADE_TYPES,
  isExprOk,
  isSingleWordSwap,
  minItemsForEssay,
  patternFragments,
  validateExpressionUpgrade,
  type ExprIssueKind,
  type ExprSeverity,
  type ExpressionUpgradeOutput,
} from "../api/_lib/expressionContract";
import {
  EXPRESSION_PROMPT_VERSION,
  expressionInputHash,
  expressionMessages,
  type ExpressionEssayInput,
} from "../api/_lib/expressionPrompts";
import { learnableAppearsIn, swappedWords } from "../api/_lib/expressionContract";
import { hasCleft, hasInversion, isCorrectionOnly, nearDuplicate, parallelSwapIn, semanticShifts, unsupportedClaims } from "../api/_lib/expressionChecks";
import { matchPattern } from "../api/_lib/expressionPatternMatch";
import { MemoryExpressionCache, generateExpressionUpgrade, type ModelCaller } from "../api/_lib/expressionUpgrade";
import { DeepSeekError } from "../api/_lib/deepseek";
import { MOCK_ESSAY, MOCK_EXPRESSION_OUTPUT } from "../src/lib/ai-teaching/mockExpressionData";
import schema from "../docs/ai-teaching/schema/expression-upgrade.schema.json";

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, extra?: unknown) {
  if (cond) { passed += 1; console.log(`  ✓ ${name}`); }
  else { failed += 1; console.log(`  ✗ ${name}`); if (extra !== undefined) console.log("    ", JSON.stringify(extra).slice(0, 600)); }
}

const ESSAY = MOCK_ESSAY.content;
const clone = (): ExpressionUpgradeOutput => JSON.parse(JSON.stringify(MOCK_EXPRESSION_OUTPUT));

/**
 * M1.1：每個案例都要說清楚嚴重程度
 *   BLOCKER      整份不通過（才會重新生成）
 *   ITEM_REJECT  整份通過，但那個項目被移除（記在 rejected）
 *   NEEDS_REVIEW 整份通過、項目保留，加上給老師的 NEEDS_REVIEW 旗標
 */
function expectReject(name: string, mutate: (o: ExpressionUpgradeOutput) => void, kind: ExprIssueKind, sev: ExprSeverity = "BLOCKER") {
  const o = clone();
  mutate(o);
  const r = validateExpressionUpgrade(o, ESSAY);
  const summary = { ok: r.ok, issues: r.ok ? [] : r.issues.map((i) => i.kind), rejected: r.rejected.map((x) => x.kind), review: r.review.map((x) => x.kind) };
  let pass: boolean;
  if (sev === "BLOCKER") pass = !r.ok && r.issues.some((i) => i.kind === kind);
  else if (sev === "ITEM_REJECT") pass = r.ok && r.rejected.some((x) => x.kind === kind);
  else pass = r.ok && r.review.some((x) => x.kind === kind) && r.flags.some((f) => f.kind === "NEEDS_REVIEW" && !f.blocks_publish);
  check(`${name} → ${kind}（${sev}）`, pass, summary);
}

console.log("\nA. 驗證器");
{
  const r = validateExpressionUpgrade(MOCK_EXPRESSION_OUTPUT, ESSAY);
  check("合格範例通過", isExprOk(r), r.ok ? undefined : r.issues);
  // 合格範例唯一的旗標：E6-V2 ignore the teacher completely（情緒程度變強，提醒老師看一下，不擋發布）
  check("合格範例只有預期的旗標", isExprOk(r) && r.flags.length === 1 && r.flags[0].kind === "SEMANTIC_SHIFT" && !r.flags[0].blocks_publish, isExprOk(r) ? r.flags : undefined);

  check("非物件 → MALFORMED", !validateExpressionUpgrade("nope", ESSAY).ok);
  expectReject("schema_version 錯", (o) => { (o as { schema_version: string }).schema_version = "v0"; }, "WRONG_SCHEMA_VERSION");
  expectReject("只有 2 處", (o) => { o.items = o.items.slice(0, 2); const keep = new Set(o.items.flatMap((it) => it.variants.map((v) => v.variant_ref))); o.learnables = o.learnables.filter((l) => l.source_variant_refs.every((r) => keep.has(r))); }, "TOO_FEW_USABLE");
  expectReject("11 處（複製出來的重複 ref：資料完整性）", (o) => { o.items = [...o.items, ...o.items].slice(0, 11); }, "DUPLICATE_REF");
  expectReject("原句被模型修正過文法", (o) => { o.items[4].source_quote = "phones can help students contact their parents"; }, "QUOTE_NOT_IN_ESSAY");
  expectReject("原句用 ... 拼接", (o) => { o.items[0].source_quote = "Nowadays, many students ... smartphones."; }, "QUOTE_NOT_IN_ESSAY");
  expectReject("同一段原文選兩次", (o) => { o.items[1].source_quote = o.items[0].source_quote; }, "DUPLICATE_SOURCE", "ITEM_REJECT");
  expectReject("每處只有 1 種改寫", (o) => { o.items[0].variants = o.items[0].variants.slice(0, 1); }, "COUNT_OUT_OF_RANGE", "NEEDS_REVIEW");
  expectReject("每處 5 種改寫（M1 上限 4）", (o) => {
    const extra = { ...o.items[1].variants[0], variant_ref: "E2-V9", rewrite_en: "phones can serve as a practical aid for students" };
    o.items[1].variants.push(extra);
  }, "COUNT_OUT_OF_RANGE", "NEEDS_REVIEW");
  {
    const o = clone();
    o.items[0].variants = o.items[0].variants.slice(0, 2);
    o.learnables = o.learnables.filter((l) => !l.source_variant_refs.includes("E1-V3"));
    check("每處 2 種改寫（M1 允許，寧缺勿濫）", isExprOk(validateExpressionUpgrade(o, ESSAY)));
  }
  expectReject("改寫等於原句", (o) => { o.items[1].variants[0].rewrite_en = "Phones are very useful for students."; }, "REWRITE_SAME_AS_SOURCE", "ITEM_REJECT");
  expectReject("同一處重複改寫", (o) => { o.items[1].variants[1].rewrite_en = o.items[1].variants[0].rewrite_en; }, "DUPLICATE_REWRITE", "ITEM_REJECT");
  expectReject("未知改寫類型", (o) => { (o.items[0].variants[0] as { upgrade_type: string }).upgrade_type = "FANCY"; }, "INVALID_ENUM", "ITEM_REJECT");
  expectReject("未知程度", (o) => { (o.items[0].variants[0] as { level: string }).level = "C2"; }, "INVALID_ENUM", "ITEM_REJECT");
  expectReject("翻譯不是中文", (o) => { o.items[0].variants[0].translation_zh = "Nowadays phones are common."; }, "NOT_CHINESE", "ITEM_REJECT");
  expectReject("一處只有一種類型", (o) => { o.items[2].variants.forEach((v) => { v.upgrade_type = "COLLOCATION"; }); }, "TOO_FEW_TYPES", "NEEDS_REVIEW");
  expectReject("LEXICAL 過多", (o) => {
    o.items.forEach((it) => { it.variants[0].upgrade_type = "LEXICAL"; it.variants[1].upgrade_type = "LEXICAL"; });
  }, "LEXICAL_OVERUSE", "NEEDS_REVIEW");
  expectReject("只換一個字卻標 STRUCTURAL → 自動改成 LEXICAL", (o) => {
    o.items[1].variants[2].rewrite_en = "phones are very helpful for students";
  }, "LABEL_REPAIRED", "NEEDS_REVIEW");
  expectReject("整處都只換一個字", (o) => {
    o.items[1].variants = [
      { ...o.items[1].variants[1], variant_ref: "E2-V1", rewrite_en: "phones are very helpful for students", upgrade_type: "LEXICAL" },
      { ...o.items[1].variants[1], variant_ref: "E2-V2", rewrite_en: "phones are very beneficial for students", upgrade_type: "LEXICAL" },
      { ...o.items[1].variants[1], variant_ref: "E2-V3", rewrite_en: "phones are really useful for students", upgrade_type: "COLLOCATION" },
    ];
  }, "MECHANICAL_SWAP", "NEEDS_REVIEW");
  expectReject("IDEA_DEVELOPMENT 卻說沒發展觀點", (o) => { o.items[1].variants[3].extends_idea = false; }, "MEANING_FLAGS_INCONSISTENT", "ITEM_REJECT");
  expectReject("發展觀點卻說完全保留原意", (o) => { o.items[1].variants[3].preserves_meaning = true; }, "MEANING_FLAGS_INCONSISTENT", "ITEM_REJECT");
  expectReject("沒保留原意卻沒說明", (o) => { o.items[0].variants[1].meaning_change_note_zh = null; }, "MEANING_FLAGS_INCONSISTENT", "ITEM_REJECT");
  expectReject("捏造統計數字", (o) => {
    o.items[1].variants[3].rewrite_en = "phones help students, and 85% of teachers agree";
  }, "FABRICATED_NUMBER");
  expectReject("learnable 指向不存在的改寫", (o) => { o.learnables[0].source_variant_refs = ["E9-V9"]; }, "UNKNOWN_SOURCE_REF");
  expectReject("learnable 不在來源改寫裡", (o) => { o.learnables[0].text_en = "play a vital role in"; }, "LEARNABLE_NOT_IN_SOURCE", "ITEM_REJECT");
  expectReject("句型的固定片段不在來源改寫裡", (o) => { o.learnables[8].text_en = "such ... that ..."; }, "LEARNABLE_NOT_IN_SOURCE", "ITEM_REJECT");
  expectReject("ref 重複", (o) => { o.items[1].variants[0].variant_ref = "E1-V1"; }, "DUPLICATE_REF");
  expectReject("learnable 太少", (o) => { o.learnables = o.learnables.slice(0, 2); }, "COUNT_OUT_OF_RANGE", "NEEDS_REVIEW");

  {
    const o = clone();
    o.items[2].variants[2].rewrite_en = "For instance, when a question arises in class, we can ask Google on our phones right away.";
    const r2 = validateExpressionUpgrade(o, ESSAY);
    check("作文裡沒有的專有名詞 → 只標旗標、不退回", isExprOk(r2) && r2.flags.some((f) => f.kind === "POSSIBLE_NEW_PROPER_NOUN"), r2);
  }

  check("isSingleWordSwap：I think → I believe", isSingleWordSwap("I think it is good.", "I believe it is good."));
  check("isSingleWordSwap：兩個字不同不算", !isSingleWordSwap("I think it is good.", "I believe it is great."));
  check("patternFragments：not only ... but ... also", JSON.stringify(patternFragments("Not only ..., but ... also ...")) === JSON.stringify(["not only", "but", "also"]));
  check("短作文（3 句）最少 3 處", minItemsForEssay("I like dogs very much. They are cute and loyal. My dog is my best friend.") === 3);
  check("一般作文最少 5 處", minItemsForEssay(ESSAY) === 5);
}

console.log("\nA2. 學習單位比對（2026-12-26 真模型評估的回歸案例）");
{
  const cases: [string, string, boolean][] = [
    ["take its toll", "the pressure took its toll on my health", true],
    ["support one's family", "Now I know he works hard to support our family.", true],
    ["What matters most to me is that ...", "What matters most to me, though, is that I can see my cousins.", true],
    ["fail to meet ... needs", "school uniforms often fail to meet students' needs for comfort", true],
    ["do away with", "exams should be done away with", true],
    ["share something with someone", "He even shared some fruit with us", true],
    ["have a great time", "laughing and having a great time", true],
    ["a shift from ... to ...", "a shift from memorization to real ability", true],
    ["so ... that ...", "I was so nervous that I could not play", true],
    ["We were ...ing ... when ...", "We were driving to the beach when our car broke down", true],
    ["Adjective + as + S + be, ...", "Tired as he is, he never complains.", true],
    ["keep sb. from doing sth.", "Don't let the excuse of being too busy keep you from exercising.", true],
    ["be subject to", "The plan is subject to change.", true],
    ["exact a price on", "the hidden price it exacts on the environment", false],
    ["not A but B", "It is not a waste of time but a valuable chance", true],
    ["Having + p.p., ...", "Having earned the money themselves, they come to realize", true],
    ["keep a promise", "I hope you have kept the promises we made", true],
    ["fill the gap", "an AI tutor can fill that gap", true],
    ["turn one's back on", "the goal of education is not to avoid new tools", false],
    ["people in need", "help patients in need", false],
    ["burn the midnight oil", "I studied until two in the morning", false],
    ["make a living as", "make money as a driver", false],
    ["so ... that ...", "that was so good", false],
  ];
  {
    // 換連接詞可以標 COHERENCE；其他單字替換仍只能標 LEXICAL
    const src = "It needs a lot of water, and most items are worn only a few times.";
    const withYet = "It needs a lot of water, yet most items are worn only a few times.";
    check("swappedWords 抓得到 and → yet", JSON.stringify(swappedWords(src, withYet)) === JSON.stringify(["and", "yet"]));
    const base = structuredClone(MOCK_EXPRESSION_OUTPUT);
    const essay = MOCK_ESSAY.content + " " + src;
    base.items[0] = { ...base.items[0], source_quote: src };
    const v0 = base.items[0].variants[0];
    base.items[0].variants[0] = { ...v0, rewrite_en: withYet, upgrade_type: "COHERENCE", preserves_meaning: true, extends_idea: false, meaning_change_note_zh: null };
    const okRes = validateExpressionUpgrade(base, essay);
    check("換連接詞標 COHERENCE → 不算機械改寫", isExprOk(okRes) || !okRes.issues.some((i) => i.kind === "MECHANICAL_SWAP"));
    base.items[0].variants[0] = { ...base.items[0].variants[0], upgrade_type: "STRUCTURAL" };
    const badRes = validateExpressionUpgrade(base, essay);
    check("換連接詞標 STRUCTURAL → 自動改成 COHERENCE，保留並請老師確認", isExprOk(badRes) && badRes.value.items[0].variants[0].upgrade_type === "COHERENCE" && badRes.review.some((x) => x.kind === "LABEL_REPAIRED") && !badRes.rejected.some((x) => x.kind === "MECHANICAL_SWAP"));
  }
  {
    // 拼出來的數字也算捏造（2026-12-26 v2：a huge amount of water → thousands of liters of water）
    const src = "Producing a single cotton T-shirt requires a huge amount of water.";
    const base = structuredClone(MOCK_EXPRESSION_OUTPUT);
    base.items[0] = { ...base.items[0], source_quote: src };
    base.items[0].variants[0] = { ...base.items[0].variants[0], rewrite_en: "It takes thousands of liters of water to produce a single cotton T-shirt." };
    const res = validateExpressionUpgrade(base, MOCK_ESSAY.content + " " + src);
    check("拼出來的數量 + 標保留原意 → UNSUPPORTED_DATA", !isExprOk(res) && res.issues.some((i) => i.kind === "UNSUPPORTED_DATA"));
    base.items[0].variants[0] = { ...base.items[0].variants[0], upgrade_type: "IDEA_DEVELOPMENT", preserves_meaning: false, extends_idea: true, meaning_change_note_zh: "語氣誇飾" };
    const res2 = validateExpressionUpgrade(base, MOCK_ESSAY.content + " " + src);
    // M1：未經原文支持的數據，不論是否標示意思有調整，都不得直接發布 → 一律退回
    check("拼出來的數量 + 標意思有調整 → 仍然 UNSUPPORTED_DATA", !isExprOk(res2) && res2.issues.some((i) => i.kind === "UNSUPPORTED_DATA"));
  }
  for (const [l, t, want] of cases) check(`${want ? "接受" : "拒絕"}：「${l}」`, learnableAppearsIn(l, t) === want);
}

console.log("\nA3. M1 教學品質規則");
{
  const swapIn = (o: ExpressionUpgradeOutput, itemIdx: number, j: number, patch: Partial<ExpressionUpgradeOutput["items"][0]["variants"][0]>) => {
    o.items[itemIdx].variants[j] = { ...o.items[itemIdx].variants[j], ...patch };
  };
  expectReject("只是改文法（contact with → contact）", (o) => {
    swapIn(o, 4, 1, { rewrite_en: "phones can help students contact their parents", upgrade_type: "LEXICAL" });
  }, "CORRECTION_ONLY", "ITEM_REJECT");
  expectReject("同程度換字（think → believe）", (o) => {
    o.items[0].source_quote = "Some people think students should not use phones at school";
    swapIn(o, 0, 0, { rewrite_en: "Some people believe students should not use phones at school", upgrade_type: "LEXICAL" });
    o.learnables = o.learnables.filter((l) => !l.source_variant_refs.includes("E1-V1"));
  }, "PARALLEL_SWAP", "ITEM_REJECT");
  expectReject("研究／統計說法（原文沒有）", (o) => {
    swapIn(o, 1, 3, { rewrite_en: "studies show that phones make students' school life both more efficient and safer" });
  }, "UNSUPPORTED_DATA");
  expectReject("確定性變強卻標保留原意（can → will definitely）", (o) => {
    swapIn(o, 4, 1, { rewrite_en: "with phones, students will definitely reach their parents at any time", preserves_meaning: true });
  }, "SEMANTIC_SHIFT", "ITEM_REJECT");
  {
    const o = clone();
    swapIn(o, 4, 1, { rewrite_en: "with phones, students will definitely reach their parents at any time", preserves_meaning: false, meaning_change_note_zh: "語氣變肯定" });
    const r = validateExpressionUpgrade(o, ESSAY);
    check("確定性變強但標意思有調整 → 只標旗標", isExprOk(r) && r.flags.some((f) => f.kind === "SEMANTIC_SHIFT" && f.axis === "CERTAINTY"), r.ok ? r.flags : r.issues);
  }
  {
    const o = clone();
    swapIn(o, 2, 1, { rewrite_en: "phones let all of us look up answers to our questions during class" });
    const r = validateExpressionUpgrade(o, ESSAY);
    check("範圍擴大（all）→ SCOPE 旗標，不擋", isExprOk(r) && r.flags.some((f) => f.kind === "SEMANTIC_SHIFT" && f.axis === "SCOPE" && !f.blocks_publish), r.ok ? r.flags : r.issues);
  }
  expectReject("倒裝句超過 2 則", (o) => {
    swapIn(o, 0, 0, { rewrite_en: "Rarely do we see a student without a smartphone nowadays.", preserves_meaning: false, meaning_change_note_zh: "語氣較強" });
    swapIn(o, 1, 2, { rewrite_en: "Only with phones can students benefit greatly from school life" });
    swapIn(o, 5, 1, { rewrite_en: "Not only do some students play games in class, but they also ignore the teacher." });
    o.learnables = o.learnables.filter((l) => !["E1-V1", "E2-V3", "E6-V2"].some((r) => l.source_variant_refs.includes(r)));
  }, "DEVICE_OVERUSE", "NEEDS_REVIEW");
  {
    const o = clone();
    swapIn(o, 1, 1, { rewrite_en: "phones are useful for students and parents in Taipei" , preserves_meaning: false, meaning_change_note_zh: "加了地點" });
    const r = validateExpressionUpgrade(o, ESSAY);
    check("原文沒有的地名 → 擋發布的旗標", isExprOk(r) && r.flags.some((f) => f.kind === "POSSIBLE_NEW_PROPER_NOUN" && f.blocks_publish), r.ok ? r.flags : r.issues);
  }
  {
    const o = clone();
    swapIn(o, 6, 3, { rewrite_en: "In conclusion, if we use phones in the right way, they can be a great tool for studying." });
    const r = validateExpressionUpgrade(o, ESSAY);
    check("同一處兩個版本幾乎一樣 → NEAR_DUPLICATE 旗標", isExprOk(r) && r.flags.some((f) => f.kind === "NEAR_DUPLICATE"), r.ok ? r.flags : r.issues);
  }

  expectReject("學習單位太長", (o) => { o.learnables[0].text_en = "phones can be a valuable tool for students at school every day"; }, "LEARNABLE_TOO_LONG", "NEEDS_REVIEW");
  expectReject("缺 reusable_pattern", (o) => { (o.learnables[0] as { reusable_pattern: string }).reusable_pattern = ""; }, "MISSING_TEXT", "ITEM_REJECT");
  expectReject("缺使用限制", (o) => { o.learnables[0].usage_constraints = []; }, "COUNT_OUT_OF_RANGE", "NEEDS_REVIEW");
  expectReject("只有 1 句遷移例句", (o) => { o.learnables[0].transfer_examples = o.learnables[0].transfer_examples.slice(0, 1); }, "COUNT_OUT_OF_RANGE", "NEEDS_REVIEW");
  expectReject("遷移例句主題重複", (o) => { o.learnables[0].transfer_examples[1].topic_zh = o.learnables[0].transfer_examples[0].topic_zh; }, "PATTERN_UNCERTAIN", "NEEDS_REVIEW");
  expectReject("遷移例句沒用到這個表達", (o) => { o.learnables[0].transfer_examples[1].example_en = "Volunteering helps students build confidence."; }, "TRANSFER_EXAMPLE_INVALID", "ITEM_REJECT");
  expectReject("遷移例句抄作文原文", (o) => { o.learnables[2].transfer_examples[0].example_en = "We can use phones to look up information when we have questions in class."; }, "TRANSFER_EXAMPLE_INVALID", "ITEM_REJECT");
  expectReject("遷移例句用「研究顯示」", (o) => { o.learnables[1].transfer_examples[0].example_en = "Research shows that teenagers benefit greatly from regular exercise."; }, "TRANSFER_EXAMPLE_INVALID", "ITEM_REJECT");
  expectReject("骨架固定部分不在改寫中", (o) => { o.learnables[0].reusable_pattern = "N + serve as a valuable resource for + 人"; }, "LEARNABLE_NOT_IN_SOURCE", "ITEM_REJECT");
}

console.log("\nA4. 檢查函式（以 2026-12-26 評估的真實改寫校正）");
{
  check("can't → could not 是只改文法", isCorrectionOnly("she can't return it", "she could not return it"));
  check("we shopping → we shop 是只改文法", isCorrectionOnly("when we shopping online", "when we shop online"));
  check("分詞構句改寫不是只改文法", !isCorrectionOnly(
    "In a class of forty students, a teacher cannot answer every question, but an AI tutor is available at any time and never loses patience.",
    "In a class of forty students, a teacher cannot answer every question, but an AI tutor, available at any time and never losing patience, can."));
  check("So → Therefore 不是只改文法", !isCorrectionOnly("So I think we should be careful", "Therefore, I think we should be careful"));
  check("very moved → deeply touched 不算情緒變強", semanticShifts("Amy was very moved.", "Amy was deeply touched by the old man's kindness.").every((x) => x.axis !== "EMOTION"));
  check("very hot → unbearable 算情緒變強", semanticShifts("In summer, it is very hot and we sweat a lot.", "In summer, the heat is unbearable, and we sweat a lot.").some((x) => x.axis === "EMOTION"));
  check("every time → with every wash 不算範圍擴大", semanticShifts("they release fibers every time they are washed", "they shed fibers with every wash").length === 0);
  check("must → can 算確定性減弱", semanticShifts("owners must take responsibility", "apartments can be suitable homes, provided that owners take responsibility").some((x) => x.axis === "CERTAINTY" && x.direction === "WEAKER"));
  check("so → therefore 不算多了因果", semanticShifts("some people are allergic, so owners should keep pets away", "some people are allergic; therefore, owners should keep pets away").every((x) => x.axis !== "CAUSALITY"));
  check("憑空加理由（because）算多了因果", semanticShifts("My dream is become a doctor", "My dream is to become a doctor, because I want to help people who are sick.").some((x) => x.axis === "CAUSALITY"));
  check("I think → it is clear that 算論述變強", semanticShifts("I think schools should make rules", "It is clear that schools must make rules").some((x) => x.axis === "STANCE"));
  check("加 undoubtedly 算確定性變強（會退回）", semanticShifts("The biggest problem is noise.", "Noise is undoubtedly the most serious problem.").some((x) => x.axis === "CERTAINTY" && !x.soft));
  check("I think → I firmly believe 算論述變強", semanticShifts("I think students should not wear school uniforms.", "I firmly believe that school uniforms should not be compulsory.").some((x) => x.axis === "STANCE"));
  check("拿掉 I think 是軟訊號（只標旗標）", semanticShifts("But I think the most important thing is I can see my cousins.", "But what matters most is that I can see my cousins.").every((x) => x.soft === true));
  check("I think → I do not think 不算拿掉看法", semanticShifts("But I think it is not true", "However, I do not think this is true").length === 0);
  check("very worried → beside himself 算情緒變強", semanticShifts("My father was very worried", "My father was beside himself with worry").some((x) => x.axis === "EMOTION"));
  check("Hardly have … when … 是倒裝", hasInversion("Hardly have most fast-fashion items been worn a few times when they are thrown away"));
  check("Such changes would … 不是倒裝", !hasInversion("Such changes would allow students to show what they can do."));
  check("It is as consumers that … 是分裂句", hasCleft("It is as consumers that we hold more power than we think"));
  check("It is important that … 不是分裂句", !hasCleft("It is important that we protect the environment."));
  check("What makes … is … 是分裂句", hasCleft("What makes AI most valuable is its capacity to tailor learning."));
  check("I would study until two 不算研究說法", unsupportedClaims("I would study until two in the morning", "").length === 0);
  check("danger → risk 是同程度換字", parallelSwapIn("there is a real danger that", "there is a real risk that") !== null);
  check("important → crucial 不算同程度換字", parallelSwapIn("it is important", "it is crucial") === null);
  check("instead of imposing ≈ rather than impose", nearDuplicate(
    "schools should teach students how to ask good questions instead of imposing a blanket ban on the technology",
    "schools should teach students how to ask good questions rather than impose a blanket ban on the technology"));
  check("骨架括號說明不算固定字", learnableAppearsIn("look up + 資訊（+ online / in a dictionary）", "I look up new words online"));
}

console.log("\nA5. M1.1 句型比對（老師 2026-12-26 確認的規則）");
{
  const m = (p: string | string[], t: string) => matchPattern(p, t).result;
  // 1. 動詞詞形變化：接受，甚至鼓勵
  for (const t of ["Constant praise breeds complacency.", "Constant praise bred complacency.", "Breeding complacency is easy."]) check(`breed complacency ↔ ${t}`, m("breed complacency", t) === "MATCH");
  for (const t of ["She runs out of time.", "He ran out of energy.", "We are running out of patience."]) check(`run out of ↔ ${t}`, m("S + run out of + patience／time／energy", t) === "MATCH");
  for (const t of ["Stress takes a toll on us.", "Stress took a heavy toll on us.", "Stress has taken a toll on us.", "Stress is taking a toll on us."]) check(`take a toll on ↔ ${t}`, m("take a toll on", t) === "MATCH");
  // 2. 時態、語態、助動詞、插入副詞
  check("助動詞與副詞插入：can really make a difference", m("make a difference", "Small habits can really make a difference.") === "MATCH");
  check("時態：had kept the promise", m("keep a promise", "She had kept the promise for years.") === "MATCH");
  // 3. 代名詞、所有格、單複數、冠詞
  check("one's → their：support their families", m("support one's family", "Many workers support their families.") === "MATCH");
  check("sb → them：help them out", m("help sb out", "We should help them out.") === "MATCH");
  check("冠詞可省略：make living? → make a living", m("make a living", "He makes a living by teaching.") === "MATCH");
  check("單複數：gain valuable experiences", m("gain experience", "Students gain valuable experiences abroad.") === "MATCH");
  // 4. 佔位符
  check("sth / V-ing：keep sb from doing sth", m("keep sb. from doing sth.", "Fear kept her from speaking up.") === "MATCH");
  check("中文佔位：look up + 資訊", m("look up + 資訊", "I looked up the word online.") === "MATCH");
  check("S / V / O 佔位：Only when + 子句 + will + S + V", m("Only when + 子句 + will + S + V", "Only when people change will the city improve.") === "MATCH");
  // 5. 斜線替代：半形與全形
  check("全形／：patience／time／energy → energy", m("run out of + patience／time／energy", "They ran out of energy.") === "MATCH");
  check("半形 /：cut fares / lower fares", m("cut fares / lower fares", "The city lowered fares last year.") === "MATCH");
  check("整句替代：step into sb's shoes／see the world through sb's eyes", m("step into + sb's shoes／see the world through + sb's eyes", "I learned to see the world through the eyes of the elderly.") === "MATCH");
  // 6. 斜線只取一個字的部分不能單獨算數
  check("單一替代字不夠：time 不代表用到 run out of", m("run out of + patience／time／energy", "We have no time.") !== "MATCH");
  // 7／9. 程式判斷不了 → UNCERTAIN；確定沒用到 → NONE
  check("換了說法（teaches … the value of）→ UNCERTAIN", m("learn the value of + N", "Housework teaches children the value of teamwork.") === "UNCERTAIN");
  check("只有符號的句型 → UNCERTAIN", m("..., V-ing ...", "The app sends reminders, helping users build habits.") === "UNCERTAIN");
  check("完全沒用到 → NONE", m("impose a blanket ban on", "Recycling saves money in the long run.") === "NONE");
}

console.log("\nA6. M1.1 嚴重程度：保留合格項目，只退回有問題的那一個");
{
  {
    const o = clone();
    o.items[1].variants[0].rewrite_en = "Phones are very useful for students."; // 和原句一樣
    const r = validateExpressionUpgrade(o, ESSAY);
    const before = MOCK_EXPRESSION_OUTPUT.items.reduce((n, it) => n + it.variants.length, 0);
    const after = isExprOk(r) ? r.value.items.reduce((n, it) => n + it.variants.length, 0) : -1;
    check("一則改寫有問題 → 整份仍通過，只少那一則", isExprOk(r) && after === before - 1 && r.rejected.length >= 1, { after, before, rejected: r.rejected.map((x) => x.ref) });
    check("被退回的項目留有紀錄（ref、原因、內容）", r.rejected.some((x) => x.unit === "variant" && x.ref === "E2-V1" && x.kind === "REWRITE_SAME_AS_SOURCE" && x.removed !== undefined));
    check("原始輸出沒有被改動", o.items[1].variants.length === MOCK_EXPRESSION_OUTPUT.items[1].variants.length);
    if (isExprOk(r)) {
      const refs = new Set(r.value.items.flatMap((it) => it.variants.map((v) => v.variant_ref)));
      check("整理後學習單位不會指向被移除的改寫", r.value.learnables.every((l) => l.source_variant_refs.every((x) => refs.has(x))));
    }
  }
  {
    const o = clone();
    o.learnables[0].transfer_examples[1].example_en = "Volunteering helps students build confidence.";
    const r = validateExpressionUpgrade(o, ESSAY);
    check("一句例句沒用到 → 只移除那一句，學習單位保留並標老師確認", isExprOk(r) && r.value.learnables.some((l) => l.learnable_ref === o.learnables[0].learnable_ref && l.transfer_examples.length === 1) && r.rejected.some((x) => x.unit === "transfer_example"));
  }
  {
    const o = clone();
    o.learnables[0].transfer_examples[0].example_en = o.learnables[0].transfer_examples[0].example_en.replace(/\bserves?\b/i, "served");
    const r = validateExpressionUpgrade(o, ESSAY);
    check("例句用過去式 → 不退回", isExprOk(r) && !r.rejected.some((x) => x.unit === "transfer_example"));
  }
  {
    const o = clone();
    o.items[1].variants[3].rewrite_en = "phones help students, and 85% of teachers agree";
    const r = validateExpressionUpgrade(o, ESSAY);
    check("捏造數字仍是 BLOCKER（整份重做）", !r.ok && r.issues.some((x) => x.kind === "FABRICATED_NUMBER"));
  }
  {
    const o = clone();
    o.items.forEach((it, i) => { if (i < 5) it.variants.forEach((v) => { v.rewrite_en = it.source_quote; }); });
    const r = validateExpressionUpgrade(o, ESSAY);
    check("退回後可用的處數不夠 → TOO_FEW_USABLE（BLOCKER）", !r.ok && r.issues.some((x) => x.kind === "TOO_FEW_USABLE"), r.ok ? "通過了" : r.issues.map((x) => x.kind));
  }
  check("According to + 原文提到的人 → 不算研究說法", unsupportedClaims("According to the store owner, the shoes were sold out.", "The store owner told me the shoes were sold out.").length === 0);
  check("According to + 原文沒有的來源 → 仍算", unsupportedClaims("According to experts, phones are harmful.", "Phones are harmful.").length > 0);
  check("has become ↔ have become", matchPattern("have become increasingly common among", "Traveling has become increasingly common among young people.").result === "MATCH");
  {
    const o = clone();
    (o.items[1].variants[2] as { upgrade_type: string }).upgrade_type = "PATTERN";
    const r = validateExpressionUpgrade(o, ESSAY);
    check("類型標 PATTERN → 自動改成 STRUCTURAL，保留並請老師確認", isExprOk(r) && r.value.items[1].variants[2].upgrade_type === "STRUCTURAL" && r.review.some((x) => x.kind === "LABEL_REPAIRED") && !r.rejected.length, r.ok ? r.review : r.issues);
    check("修正標籤不改動原始輸出", (o.items[1].variants[2] as { upgrade_type: string }).upgrade_type === "PATTERN");
  }
  {
    const o = clone();
    (o.items[1].variants[2] as { upgrade_type: string }).upgrade_type = "FANCY";
    check("不認得的類型仍退回那一則", validateExpressionUpgrade(o, ESSAY).rejected.some((x) => x.kind === "INVALID_ENUM"));
  }
  check("兩句的短作文最少 2 處（不逼模型湊數）", minItemsForEssay("I like my school very much. My teachers are kind.") === 2);
}

console.log("\nA7. M1.1-b 教學原則（2026-12-26：不以替換字數判斷教學價值）");
{
  // 以一則可以自由替換原句的改寫來測：items[0] 的第 1 則
  const one = (source: string, rewrite: string, type: string, preserves = true) => {
    const o = clone();
    const essay = ESSAY + " " + source;
    o.items[0] = { ...o.items[0], source_quote: source };
    o.items[0].variants[0] = { ...o.items[0].variants[0], rewrite_en: rewrite, upgrade_type: type as never, preserves_meaning: preserves, extends_idea: false, meaning_change_note_zh: preserves ? null : "語氣略有不同" };
    o.learnables = o.learnables.filter((l) => !l.source_variant_refs.includes(o.items[0].variants[0].variant_ref));
    return validateExpressionUpgrade(o, essay);
  };
  const kept = (r: ReturnType<typeof one>) => isExprOk(r) && !r.rejected.some((x) => x.unit === "variant");
  const reviewed = (r: ReturnType<typeof one>, k: string) => r.review.some((x) => x.kind === k);

  const advise = one("She suggested me to practice in front of my family.", "She advised me to practice in front of my family.", "COLLOCATION");
  check("suggest → advise 標 COLLOCATION → 保留，請老師確認教學價值", kept(advise) && reviewed(advise, "SINGLE_WORD_VALUE"), advise.rejected);
  const develop = one("A healthy environment will help students build good habits.", "A healthy environment will help students develop good habits.", "STRUCTURAL");
  check("build → develop 標 STRUCTURAL → 改成 LEXICAL 保留，請老師確認", kept(develop) && isExprOk(develop) && develop.value.items[0].variants[0].upgrade_type === "LEXICAL" && reviewed(develop, "LABEL_REPAIRED"), develop.rejected);
  const went = one("Last weekend I go to the beach with my family.", "Last weekend I went to the beach with my family.", "STRUCTURAL");
  check("go → went（只是詞形，屬於改錯）→ 仍退回", went.rejected.some((x) => x.unit === "variant"));

  const hope = one("I hope we can be friends forever.", "I hope our friendship will last forever.", "COLLOCATION");
  check("I hope we can → will 標保留原意 → 不退回，但標老師確認（細微差異）", kept(hope) && reviewed(hope, "MODAL_NUANCE") && hope.review.find((x) => x.kind === "MODAL_NUANCE")!.detail.includes("期待"), hope);
  const access = one("Even if schools ban these drinks, students can still buy them outside.", "Even if schools ban these drinks, students will still have access to them outside school.", "COLLOCATION");
  check("一般語境 can → will → 不退回，說明「能力或可能性 → 預測」", kept(access) && access.review.some((x) => x.kind === "MODAL_NUANCE" && x.detail.includes("預測")));
  const hopeFlag = one("I hope we can be friends forever.", "I hope our friendship will last forever.", "COLLOCATION", false);
  check("can → will 已標意思有調整 → 只留語意旗標", kept(hopeFlag) && isExprOk(hopeFlag) && hopeFlag.flags.some((f) => f.kind === "SEMANTIC_SHIFT" && !f.blocks_publish) && !reviewed(hopeFlag, "MODAL_NUANCE"));
  const definitely = one("Students can still buy them outside.", "Students will definitely buy them outside.", "LEXICAL");
  check("can → will definitely（明顯加強）標保留原意 → 仍退回", definitely.rejected.some((x) => x.kind === "SEMANTIC_SHIFT"));

  const would = one("Every morning, I helped him water the plants.", "Every morning, I would help him water the plants.", "STRUCTURAL");
  check("helped → would help（有 every morning）→ 接受，不退回", kept(would) && !reviewed(would, "HABITUAL_WOULD_CHECK"), would.rejected);
  const wouldUnsure = one("I helped him water the plants.", "I would help him water the plants.", "STRUCTURAL");
  check("helped → would help（看不出是習慣）→ 保留，請老師確認", kept(wouldUnsure) && reviewed(wouldUnsure, "HABITUAL_WOULD_CHECK"));

  const wisdom = one("If we want to become a person with wisdom, we should read every day.", "If we want to become a person of wisdom, we should read every day.", "COLLOCATION");
  check("with wisdom → of wisdom（介系詞互換）→ 保留，請老師確認", kept(wisdom) && reviewed(wisdom, "SINGLE_WORD_VALUE"), wisdom.rejected);
  const cant = one("She can't return it.", "She could not return it.", "LEXICAL");
  check("can't → could not（只是改文法）→ 仍退回", cant.rejected.some((x) => x.kind === "CORRECTION_ONLY"));
  const same = one("I hope we can be friends forever.", "I hope we can be friends forever.", "LEXICAL");
  check("和原句完全相同 → 仍 ITEM_REJECT", same.rejected.some((x) => x.kind === "REWRITE_SAME_AS_SOURCE"));
  const fake = one("Many students use phones.", "About 85% of students use phones.", "LEXICAL");
  check("捏造數字 → 仍 BLOCKER", !fake.ok && fake.issues.some((x) => x.kind === "FABRICATED_NUMBER"));
  const claim = one("Phones are useful.", "Research shows that phones are useful.", "RHETORICAL");
  check("捏造研究說法 → 仍 BLOCKER", !claim.ok && claim.issues.some((x) => x.kind === "UNSUPPORTED_DATA"));
  {
    const o = clone();
    o.items[0].source_quote = "This sentence is not in the essay at all.";
    const r = validateExpressionUpgrade(o, ESSAY);
    check("原句不在作文中（錯誤來源）→ 仍 BLOCKER", !r.ok && r.issues.some((x) => x.kind === "QUOTE_NOT_IN_ESSAY"));
  }
  const think = one("I think students should do volunteer work.", "I firmly believe that students should do volunteer work.", "LEXICAL");
  check("I think → I firmly believe 標保留原意 → 仍退回", think.rejected.some((x) => x.kind === "SEMANTIC_SHIFT"));
}

console.log("\nB. 生成流程（假的模型呼叫）");
const input: ExpressionEssayInput = {
  title: MOCK_ESSAY.title,
  topic: MOCK_ESSAY.topic,
  content: ESSAY,
  knownErrorQuotes: ["search information", "contact with their parents", "If something happen"],
  levelHint: "B1",
};
const ids = { essayId: MOCK_ESSAY.essay_id, studentId: MOCK_ESSAY.student_id, textId: MOCK_ESSAY.text_id };

function scripted(responses: Array<unknown | Error>): ModelCaller & { calls: number; lastMessages: unknown[] } {
  const fn = (async (messages) => {
    fn.calls += 1;
    fn.lastMessages = messages;
    const r = responses[Math.min(fn.calls - 1, responses.length - 1)];
    if (r instanceof Error) throw r;
    return JSON.parse(JSON.stringify(r));
  }) as ModelCaller & { calls: number; lastMessages: unknown[] };
  fn.calls = 0;
  fn.lastMessages = [];
  return fn;
}

await (async () => {
  const cache = new MemoryExpressionCache();
  const ok = scripted([MOCK_EXPRESSION_OUTPUT]);
  const fixedNow = () => new Date("2026-12-26T02:00:00Z");
  const r1 = await generateExpressionUpgrade({ essay: input, ids, cache, caller: ok, now: fixedNow });
  check("第一次：呼叫模型一次並成功", r1.status === "OK" && !r1.fromCache && ok.calls === 1, r1);
  if (r1.status === "OK") {
    const p = r1.provenance;
    check("來源資訊完整（essay/student/text/model/prompt/schema/hash/time）",
      p.essay_id === ids.essayId && p.student_id === ids.studentId && p.text_id === ids.textId &&
      p.model === "deepseek-chat" && p.prompt_version === EXPRESSION_PROMPT_VERSION &&
      p.schema_version === EXPRESSION_SCHEMA_VERSION && p.input_hash.length === 64 &&
      p.generated_at === "2026-12-26T02:00:00.000Z" && p.attempts === 1, p);
  }

  const r2 = await generateExpressionUpgrade({ essay: input, ids, cache, caller: ok });
  check("第二次同一篇：命中快取，不再呼叫模型", r2.status === "OK" && r2.fromCache && ok.calls === 1);

  const r3 = await generateExpressionUpgrade({ essay: { ...input, content: ESSAY + " " }, ids, cache, caller: ok });
  check("作文內容改了：不命中快取", r3.status === "OK" && !r3.fromCache && ok.calls === 2);

  const r4 = await generateExpressionUpgrade({ essay: input, ids, cache, caller: ok, force: true });
  check("force：即使有快取也重跑", r4.status === "OK" && !r4.fromCache && ok.calls === 3);

  const bad = clone();
  bad.items[4].source_quote = "phones can help students contact their parents";
  const repair = scripted([bad, MOCK_EXPRESSION_OUTPUT]);
  const r5 = await generateExpressionUpgrade({ essay: input, ids, cache: new MemoryExpressionCache(), caller: repair });
  const msgs = repair.lastMessages as { role: string; content: string }[];
  check("第一次驗證失敗 → 帶缺漏清單重試 → 成功", r5.status === "OK" && repair.calls === 2 && r5.provenance.attempts === 2, r5);
  check("重試訊息含上一次的輸出與 QUOTE_NOT_IN_ESSAY", msgs.length === 4 && msgs[2].role === "assistant" && msgs[3].content.includes("QUOTE_NOT_IN_ESSAY"));

  const alwaysBad = scripted([bad]);
  const cache6 = new MemoryExpressionCache();
  const r6 = await generateExpressionUpgrade({ essay: input, ids, cache: cache6, caller: alwaysBad });
  check("兩次都驗證失敗 → FAILED/VALIDATION，附上缺漏清單", r6.status === "FAILED" && r6.reason === "VALIDATION" && r6.issues.length > 0 && alwaysBad.calls === 2, r6);
  const after = await cache6.get(ids.essayId, expressionInputHash(input, "deepseek-chat"));
  check("失敗結果不寫進快取", after === null);

  const http500 = scripted([new DeepSeekError("DeepSeek 回應 500", true, "HTTP_ERROR"), MOCK_EXPRESSION_OUTPUT]);
  const r7 = await generateExpressionUpgrade({ essay: input, ids, cache: new MemoryExpressionCache(), caller: http500 });
  check("可重試的模型錯誤（500）→ 重試成功", r7.status === "OK" && http500.calls === 2);

  const http401 = scripted([new DeepSeekError("DeepSeek 回應 401", false, "HTTP_ERROR"), MOCK_EXPRESSION_OUTPUT]);
  const r8 = await generateExpressionUpgrade({ essay: input, ids, cache: new MemoryExpressionCache(), caller: http401 });
  check("不可重試的錯誤（401）→ 立刻 FAILED/MODEL_ERROR，不重試", r8.status === "FAILED" && r8.reason === "MODEL_ERROR" && http401.calls === 1);

  let threw = false;
  try { await generateExpressionUpgrade({ essay: input, ids, cache: new MemoryExpressionCache() }); } catch { threw = true; }
  check("沒有 caller 也沒有 apiKey → 拒絕執行（不會意外呼叫付費 API）", threw);
})();

console.log("\nC. prompt 與版本");
{
  check("prompt 版本格式 expr-v2-<12 hex>", /^expr-v2-[0-9a-f]{12}$/.test(EXPRESSION_PROMPT_VERSION), EXPRESSION_PROMPT_VERSION);
  const sys = expressionMessages(input)[0].content;
  check("system prompt 列出全部改寫類型", UPGRADE_TYPES.every((t) => sys.includes(t)));
  check("system prompt 列出全部程度與學習單位種類", PROFICIENCY_LEVELS.every((l) => sys.includes(l)) && LEARNABLE_KINDS.every((k) => sys.includes(k)));
  check("system prompt 明講不可捏造", sys.includes("不可以捏造事實"));
  const user = expressionMessages(input)[1].content;
  check("user 訊息含作文原文與既有錯誤", user.includes(ESSAY) && user.includes("search information"));
  check("user 訊息不含學生 ID 或姓名", !user.includes(MOCK_ESSAY.student_id) && !user.includes("林小安"));
  const h1 = expressionInputHash(input, "deepseek-chat");
  const h2 = expressionInputHash({ ...input, knownErrorQuotes: [...input.knownErrorQuotes].reverse() }, "deepseek-chat");
  const h3 = expressionInputHash(input, "deepseek-reasoner");
  check("輸入雜湊與既有錯誤的順序無關", h1 === h2);
  check("換模型 → 雜湊不同", h1 !== h3);
}

console.log("\nD. JSON Schema 文件與程式碼一致");
{
  const s = schema as unknown as {
    properties: { schema_version: { const: string }; items: { minItems: number; maxItems: number; items: { properties: { variants: { minItems: number; maxItems: number; items: { properties: { upgrade_type: { enum: string[] }; level: { enum: string[] } } } } } } }; learnables: { items: { properties: { kind: { enum: string[] } } } } };
  };
  const v = s.properties.items.items.properties.variants;
  check("schema_version 一致", s.properties.schema_version.const === EXPRESSION_SCHEMA_VERSION);
  check("upgrade_type 列舉一致", JSON.stringify(v.items.properties.upgrade_type.enum) === JSON.stringify(UPGRADE_TYPES));
  check("level 列舉一致", JSON.stringify(v.items.properties.level.enum) === JSON.stringify(PROFICIENCY_LEVELS));
  check("learnable kind 列舉一致", JSON.stringify(s.properties.learnables.items.properties.kind.enum) === JSON.stringify(LEARNABLE_KINDS));
  check("數量範圍一致", s.properties.items.minItems === 3 && s.properties.items.maxItems === 10 && v.minItems === VARIANT_COUNT.min && v.maxItems === VARIANT_COUNT.max
    && s.properties.learnables.maxItems === LEARNABLE_COUNT.max);
  const lp = s.properties.learnables.items;
  check("learnable 欄位一致（M1 遷移欄位）", ["reusable_pattern", "pattern_explanation_zh", "usage_constraints", "transfer_examples"].every((k) => lp.required.includes(k) && k in lp.properties)
    && lp.properties.transfer_examples.minItems === TRANSFER_EXAMPLE_COUNT.min && lp.properties.transfer_examples.maxItems === TRANSFER_EXAMPLE_COUNT.max);
}

console.log(`\n${passed} 通過，${failed} 失敗`);
if (failed > 0) process.exit(1);
