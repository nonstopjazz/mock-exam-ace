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
} from "../src/lib/ai-teaching/expressionLabStore";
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
s = publish(s, "先練搭配詞");
check("發布後不能編輯", throws(() => updateVariant(s, "var-E2-V1", { rewrite_en: "x" })));
const view = studentView(s)!;
check("學生端沒有 ai_snapshot", view.items.every((it) => it.variants.every((x) => !("ai_snapshot" in x))));
check("學生端看不到已刪除的學習單位", !view.learnables.some((l) => l.learnable_ref === "L3"));

let r = saveToBank(s, "VARIANT", "var-E2-V1", "開頭可以用");
s = r.state;
check("收藏：快照是老師編輯後的版本", (s.bank[0].snapshot.rewrite_en as string).includes("truly") && s.bank[0].source_quote === "phones are very useful for students");
r = saveToBank(s, "VARIANT", "var-E2-V1");
check("重複收藏回傳既有那一筆", r.alreadySaved && r.state.bank.length === 1);
check("收藏未挑選的 → 拒絕", throws(() => saveToBank(s, "VARIANT", "var-E2-V2")));
s = saveToBank(s, "LEARNABLE", "learn-L1").state;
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
const long = buildLineDraft({ studentName: "A", essayTitle: "B", teacherNote: null,
  items: Array.from({ length: 200 }, () => ({ source_quote: "x".repeat(60), variants: [{ rewrite_en: "y".repeat(60), translation_zh: "中", upgrade_type: "LEXICAL" as const }] })), learnables: [] });
check(`LINE 草稿不超過 ${LINE_MESSAGE_LIMIT} 字`, long.length <= LINE_MESSAGE_LIMIT && long.endsWith("請到網站查看）"));

console.log(`\n${passed} 通過，${failed} 失敗`);
if (failed > 0) process.exit(1);
