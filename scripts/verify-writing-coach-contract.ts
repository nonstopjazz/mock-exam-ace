/**
 * Writing Coach M1：資料庫 RPC 輸出 ↔ 前端轉換函式的契約測試
 *
 * 由 supabase/tests/run-expression-upgrade.sh 呼叫：本機 PostgreSQL 跑完 SQL 測試後，
 * 把 admin_get / student_get / student_bank 的真實輸出存成 JSON，交給這支腳本。
 *
 *   npx tsx scripts/verify-writing-coach-contract.ts <匯出資料夾>
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { labStateFromSetJson, type BankJsonItem, type SetJson } from "../src/lib/ai-teaching/writingCoachMapping";
import { learningList, studentView } from "../src/lib/ai-teaching/expressionLabStore";

const dir = process.argv[2];
if (!dir) { console.error("用法：verify-writing-coach-contract.ts <資料夾>"); process.exit(2); }
const read = <T>(f: string) => JSON.parse(readFileSync(join(dir, f), "utf8")) as T;

let passed = 0, failed = 0;
const check = (name: string, cond: boolean) => { if (cond) { passed++; console.log(`  ✓ ${name}`); } else { failed++; console.log(`  ✗ ${name}`); } };

const admin = labStateFromSetJson(read<SetJson>("admin.json"));
check("老師端：轉換後有原句、改寫、學習單位、推薦", admin.set.items.length > 0 && admin.set.learnables.length > 0 && admin.set.recommendations.length >= 3);
check("老師端：學習單位帶 v2 欄位", admin.set.learnables.every((l) => l.reusable_pattern && l.transfer_examples.length >= 2 && l.usage_constraints.length >= 1));
check("老師端：擋發布旗標轉成 fact_check_required", admin.set.items.flatMap((i) => i.variants).some((v) => v.fact_check_required && v.flags.some((f) => f.blocks_publish)));
check("老師端：來源資訊與作文內容", admin.set.provenance.prompt_version.length > 0 && admin.set.essay.content.length > 0);
const adminList = learningList(admin);
check("老師端：學習清單長度等於推薦數、必學在前", adminList.length === admin.set.recommendations.length
  && adminList.findIndex((e) => e.priority === "RECOMMENDED") > adminList.findLastIndex((e) => e.priority === "MUST_LEARN"));

const studentJson = read<SetJson>("student.json");
check("學生端 JSON 沒有老師專用欄位", studentJson.provenance === null && studentJson.review === null && studentJson.notes_for_teacher_zh === null
  && studentJson.items.every((i) => i.variants.every((v) => v.flags === null && v.ai_snapshot === null && v.fact_check_note === null)));
const view = studentView(labStateFromSetJson(studentJson));
check("學生端：studentView 可用（已發布）", view !== null);
check("學生端：學習清單與推薦數一致、每項都有標題與說明", !!view && view.learning_list.length === studentJson.recommendations.length
  && view.learning_list.every((e) => e.headline_en.length > 0 && e.explanation_zh.length > 0));
check("學生端：每則改寫都是老師挑選的", !!view && view.items.every((i) => i.variants.every((v) => v.is_selected && !v.is_deleted)));
check("學生端：學習清單與老師預覽一致", !!view && JSON.stringify(view.learning_list.map((e) => e.recommendation_id)) === JSON.stringify(adminList.map((e) => e.recommendation_id)));

const bank = labStateFromSetJson(studentJson, read<BankJsonItem[]>("bank.json")).bank;
check("筆記：轉換後有快照與來源", bank.length > 0 && bank.every((b) => b.source_quote !== undefined && b.snapshot));
check("筆記：推薦項目的快照帶推薦等級", bank.some((b) => (b.snapshot as { teacher_recommendation?: { priority: string } }).teacher_recommendation?.priority));

console.log(`\n契約測試：${passed} 通過，${failed} 失敗`);
if (failed > 0) process.exit(1);
