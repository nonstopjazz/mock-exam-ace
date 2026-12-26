/**
 * Expression Lab 原型資料層與 LINE 草稿的自我檢查
 *
 *   npm run verify:expression-lab
 *
 * 確認原型的行為與 SQL 函式（create_writing_expression_2_rpcs.sql）一致。
 */
import {
  LabError, addTeacherVariant, buildInitialState, followup, markLearnable, markVariant, practiceBankItem,
  publish, saveToBank, selectRecommended, selectedCounts, studentView, unpublish, updateVariant,
  recommend, unrecommend, setRecommendationPriority, updateRecommendation, moveRecommendation, learningList, clearFactCheck,
  isTeacherEdited,
} from "../src/lib/ai-teaching/expressionLabStore";
import { buildLearningListLineDraft } from "../src/lib/ai-teaching/expressionRecommendations";
import { MOCK_ESSAY, MOCK_EXPRESSION_OUTPUT } from "../src/lib/ai-teaching/mockExpressionData";
import { LINE_MESSAGE_LIMIT, buildLineDraft } from "../src/lib/ai-teaching/lineDraft";

let passed = 0, failed = 0;
const check = (name: string, cond: boolean) => { if (cond) { passed++; console.log(`  ✓ ${name}`); } else { failed++; console.log(`  ✗ ${name}`); } };
const throws = (fn: () => unknown) => { try { fn(); return false; } catch (e) { return e instanceof LabError; } };

let s = buildInitialState();
check("初始為草稿、什麼都沒挑", s.set.status === "DRAFT" && selectedCounts(s.set).variants === 0);
check("沒挑就發布 → 拒絕", throws(() => publish(s, null)));
check("學生在發布前看不到", studentView(s) === null);

s = updateVariant(s, "var-E2-V1", { rewrite_en: "phones can be a truly valuable tool for students" });
const v = s.set.items[1].variants[0];
check("編輯後 ai_snapshot 保留 AI 原樣", v.rewrite_en.includes("truly") && (v.ai_snapshot?.rewrite_en as string) === "phones can be a valuable tool for students");
check("編輯違反一致性 → 拒絕", throws(() => updateVariant(s, "var-E2-V1", { upgrade_type: "IDEA_DEVELOPMENT" })));
s = addTeacherVariant(s, "item-E3", { rewrite_en: "Whenever we get stuck in class, our phones can point us to the answer.", upgrade_type: "RHETORICAL", translation_zh: "卡住時手機能指引答案" });
check("老師新增：E3-T1、origin TEACHER、預設挑選", s.set.items[2].variants.some((x) => x.variant_ref === "E3-T1" && x.origin === "TEACHER" && x.is_selected));
s = markVariant(s, "var-E2-V2", true, true);
check("刪除同時取消挑選", s.set.items[1].variants[1].is_deleted && !s.set.items[1].variants[1].is_selected);
s = selectRecommended(s);
check("一鍵挑選：每處至少一則", s.set.items.every((it) => it.variants.some((x) => x.is_selected)));
s = markLearnable(s, "learn-L3", false, true);

// ── M1：教師推薦 ──
check("推薦 0 項 → 不能發布", throws(() => publish(s, null)));
s = recommend(s, "LEARNABLE", "learn-L1", "MUST_LEARN");
s = recommend(s, "VARIANT", "var-E2-V1");
check("推薦 2 項 → 仍不能發布（至少 3 項）", throws(() => publish(s, null)));
check("推薦已刪除的學習單位 → 拒絕", throws(() => recommend(s, "LEARNABLE", "learn-L3")));
s = recommend(s, "LEARNABLE", "learn-L4");
check("推薦學習單位會自動挑選", s.set.learnables.find((l) => l.id === "learn-L4")!.is_selected);
const recL4 = s.set.recommendations.find((r) => r.target_id === "learn-L4")!;
check("學習單位推薦預設帶入 AI 的說明與遷移例句", recL4.explanation_zh.length > 0 && recL4.examples.length >= 2 && !recL4.edited);
check("重複推薦只改優先順序、不會多一筆", recommend(s, "LEARNABLE", "learn-L4", "MUST_LEARN").set.recommendations.length === 3);
check("老師改說明：空白 → 拒絕", throws(() => updateRecommendation(s, recL4.id, { explanation_zh: " " })));
check("老師改說明：非中文 → 拒絕", throws(() => updateRecommendation(s, recL4.id, { explanation_zh: "use this pattern" })));
check("老師改例句：缺翻譯 → 拒絕", throws(() => updateRecommendation(s, recL4.id, { examples: [{ example_en: "Hi there.", translation_zh: "" }] })));
check("老師改例句：超過 3 句 → 拒絕", throws(() => updateRecommendation(s, recL4.id, { examples: Array.from({ length: 4 }, () => ({ example_en: "a", translation_zh: "中" })) })));
const aiExplanation = s.set.learnables.find((l) => l.id === "learn-L4")!.pattern_explanation_zh;
s = updateRecommendation(s, recL4.id, { explanation_zh: "老師版說明：寫議論文開頭很好用。", examples: [{ example_en: "Many people see exams as a burden.", translation_zh: "很多人把考試視為負擔。" }] });
check("老師改過 → edited=true，AI 原始說明不變", s.set.recommendations.find((r) => r.id === recL4.id)!.edited && s.set.learnables.find((l) => l.id === "learn-L4")!.pattern_explanation_zh === aiExplanation);
const list = learningList(s);
check("學習清單：必學排第一", list[0].priority === "MUST_LEARN" && list[0].target_id === "learn-L1");
check("學習清單：學習單位用 reusable_pattern 當標題、附出處原句", list[0].headline_en === s.set.learnables.find((l) => l.id === "learn-L1")!.reusable_pattern && list[0].source_quote.length > 0);
s = moveRecommendation(s, recL4.id, -1);
check("調整順序：L4 移到 E2-V1 前面", learningList(s).findIndex((e) => e.target_id === "learn-L4") < learningList(s).findIndex((e) => e.target_id === "var-E2-V1"));
const tmp = markVariant(s, "var-E2-V1", false);
check("取消挑選 → 推薦一起拿掉", !tmp.set.recommendations.some((r) => r.target_id === "var-E2-V1"));
check("取消推薦", unrecommend(s, recL4.id).set.recommendations.length === 2);
let ten = s;
for (const id of ["learn-L2", "learn-L5", "learn-L6", "learn-L7", "learn-L8", "learn-L9", "learn-L10"]) ten = recommend(ten, "LEARNABLE", id);
check("推薦滿 10 項", ten.set.recommendations.length === 10);
check("第 11 項 → 拒絕", throws(() => recommend(ten, "LEARNABLE", "learn-L12")));
s = setRecommendationPriority(s, s.set.recommendations.find((r) => r.target_id === "var-E2-V1")!.id, "MUST_LEARN");
s = publish(s, "先練搭配詞");
check("推薦 3 項 → 可以發布", s.set.status === "PUBLISHED");
check("發布後不能改推薦", throws(() => recommend(s, "LEARNABLE", "learn-L2")) && throws(() => updateRecommendation(s, recL4.id, { explanation_zh: "改" })));
check("發布後不能編輯", throws(() => updateVariant(s, "var-E2-V1", { rewrite_en: "x" })));
const view = studentView(s)!;
check("學生端沒有 ai_snapshot", view.items.every((it) => it.variants.every((x) => !("ai_snapshot" in x))));
check("學生端看不到已刪除的學習單位", !view.learnables.some((l) => l.learnable_ref === "L3"));
check("學生端沒有品質旗標與事實確認紀錄", view.items.every((it) => it.variants.every((x) => !("flags" in x) && !("fact_check_required" in x) && !("fact_check_cleared_note" in x))));
check("學生端學習清單 3 項、必學在前", view.learning_list.length === 3 && view.learning_list[0].priority === "MUST_LEARN");
check("學生端看到老師改過的說明", view.learning_list.some((e) => e.explanation_zh.startsWith("老師版說明")));
check("學生端改寫帶推薦標記", view.items.flatMap((it) => it.variants).find((x) => x.id === "var-E2-V1")!.recommendation_priority === "MUST_LEARN");
check("學生端學習單位帶推薦標記", view.learnables.find((l) => l.id === "learn-L4")!.recommendation_priority === "RECOMMENDED");

let r = saveToBank(s, "VARIANT", "var-E2-V1", "開頭可以用");
s = r.state;
check("收藏：快照是老師編輯後的版本", (s.bank[0].snapshot.rewrite_en as string).includes("truly") && s.bank[0].source_quote === "phones are very useful for students");
r = saveToBank(s, "VARIANT", "var-E2-V1");
check("重複收藏回傳既有那一筆", r.alreadySaved && r.state.bank.length === 1);
check("收藏未挑選的 → 拒絕", throws(() => saveToBank(s, "VARIANT", "var-E2-V2")));
s = saveToBank(s, "LEARNABLE", "learn-L4").state;
const recSnap = s.bank[0].snapshot.teacher_recommendation as { priority: string; explanation_zh: string } | undefined;
check("收藏推薦項目：快照含老師版說明與推薦等級", recSnap?.priority === "RECOMMENDED" && recSnap.explanation_zh.startsWith("老師版說明"));
check("收藏學習單位：快照含 reusable_pattern 與遷移例句", typeof s.bank[0].snapshot.reusable_pattern === "string" && Array.isArray(s.bank[0].snapshot.transfer_examples));
check("老師後續：推薦已收藏 2", followup(s).recommendedSaved === 2);
s = practiceBankItem(s, s.bank[0].id);
check("練習 → PRACTICED（不會更高）", s.bank[0].status === "PRACTICED");
check("老師後續學習：收藏 2、練習 1", followup(s).saved === 2 && followup(s).practiced === 1);
s = unpublish(s);
check("取消發布後學生看不到，但筆記仍在", studentView(s) === null && s.bank.length === 2);

const draft = buildLineDraft({
  studentName: "小安", essayTitle: "Smartphones", teacherNote: "加油",
  items: view.items.map((it) => ({ source_quote: it.source_quote, variants: it.variants })),
  learnables: view.learnables,
});
check("LINE 草稿含稱呼、原句與改寫，不含學生 ID", draft.includes("小安 你好") && draft.includes("你的原句") && !draft.includes("00000000-"));
const ld = buildLearningListLineDraft({ studentName: null, essayTitle: "Smartphones", teacherNote: null, entries: view.learning_list });
check("學習清單 LINE 草稿：預設稱呼「同學」、必學標記、例句", ld.startsWith("同學你好") && ld.includes("【必學】") && ld.includes("例："));
check("學習清單 LINE 草稿不含學生 ID 與作文全文", !ld.includes(MOCK_ESSAY.student_id) && !ld.includes(MOCK_ESSAY.content.slice(0, 60)));
const ldLong = buildLearningListLineDraft({ studentName: "A", essayTitle: "B", teacherNote: null,
  entries: Array.from({ length: 80 }, () => ({ priority: "RECOMMENDED" as const, headline_en: "y".repeat(60), meaning_zh: "中".repeat(20), explanation_zh: "說".repeat(30), examples: [] })) });
check(`學習清單 LINE 草稿不超過 ${LINE_MESSAGE_LIMIT} 字`, ldLong.length <= LINE_MESSAGE_LIMIT);

// ── M1：事實確認（原文沒有的專有名詞）──
const tainted = structuredClone(MOCK_EXPRESSION_OUTPUT);
tainted.items[1].variants[0].rewrite_en = "phones can be a valuable tool for students in Taipei";
let f = buildInitialState(tainted, MOCK_ESSAY);
const fv = f.set.items[1].variants[0];
check("新專有名詞 → 該則需要老師確認", fv.fact_check_required && fv.flags.some((x) => x.blocks_publish));
check("未確認 → 不能挑選", throws(() => markVariant(f, fv.id, true)));
check("未確認 → 不能推薦", throws(() => recommend(f, "VARIANT", fv.id)));
check("一鍵挑選會跳過未確認的版本", !selectRecommended(f).set.items[1].variants[0].is_selected);
check("確認時沒寫理由 → 拒絕", throws(() => clearFactCheck(f, fv.id, " ")));
f = clearFactCheck(f, fv.id, "學生在第二段提過住台北");
check("確認後可以挑選", markVariant(f, fv.id, true).set.items[1].variants[0].is_selected);

const long = buildLineDraft({ studentName: "A", essayTitle: "B", teacherNote: null,
  items: Array.from({ length: 200 }, () => ({ source_quote: "x".repeat(60), variants: [{ rewrite_en: "y".repeat(60), translation_zh: "中", upgrade_type: "LEXICAL" as const }] })), learnables: [] });
check(`LINE 草稿不超過 ${LINE_MESSAGE_LIMIT} 字`, long.length <= LINE_MESSAGE_LIMIT && long.endsWith("請到網站查看）"));

// 「老師修改過」只看內容，不看挑選
{
  const e0 = buildInitialState();
  const vid = e0.set.items[0].variants[0].id;
  const picked = markVariant(e0, vid, true);
  check("只挑選、沒改內容 → 不算老師修改過", !isTeacherEdited(picked.set.items[0].variants[0]));
  const changed = updateVariant(picked, vid, { translation_zh: "老師改過的翻譯" });
  check("改了翻譯 → 算老師修改過", isTeacherEdited(changed.set.items[0].variants[0]));
}

console.log(`\n${passed} 通過，${failed} 失敗`);
if (failed > 0) process.exit(1);
