/**
 * Teaching Concierge 契約自我檢查
 *
 *   npm run verify:concierge
 */
import {
  CAPABILITIES, ConciergeError, SENDING_ENABLED, checkRules, createDraft, isQuietHours, levelFor, transition,
} from "../api/_lib/conciergeContract";
import { buildMockDrafts, MOCK_CTX } from "../src/lib/ai-teaching/mockConciergeData";

let passed = 0, failed = 0;
const check = (name: string, cond: boolean) => { if (cond) { passed++; console.log(`  ✓ ${name}`); } else { failed++; console.log(`  ✗ ${name}`); } };
const code = (fn: () => unknown) => { try { fn(); return null; } catch (e) { return e instanceof ConciergeError ? e.code : "OTHER"; } };

console.log("等級");
check("12 項能力", CAPABILITIES.length === 12);
check("對家長一律 L3", CAPABILITIES.every((c) => levelFor(c, "PARENT") === "L3"));
check("重大異常 → L3", levelFor("HOMEWORK_REMINDER", "STUDENT", { anomaly: true }) === "L3");
check("作業提醒給學生 → L1", levelFor("HOMEWORK_REMINDER", "STUDENT") === "L1");
check("傳送開關在 M0 是關的", SENDING_ENABLED === false);

console.log("規則");
const base = { level: "L2" as const, audience: "STUDENT" as const, subject_student_label: "A", evidence: [] };
const now = MOCK_CTX.now;
check("L2 沒證據 → EVIDENCE_REQUIRED", checkRules({ ...base, body: "hi" }, { now }).some((r) => r.code === "EVIDENCE_REQUIRED"));
check("含 UUID → 擋", checkRules({ ...base, level: "L1", body: "id 0e2c1f4a-1111-2222-3333-444455556666" }, { now }).some((r) => r.code === "CONTAINS_IDENTIFIER"));
check("含 email → 擋", checkRules({ ...base, level: "L1", body: "寄到 a.b@example.com" }, { now }).some((r) => r.code === "CONTAINS_IDENTIFIER"));
check("含手機 → 擋", checkRules({ ...base, level: "L1", body: "打 0912-345-678" }, { now }).some((r) => r.code === "CONTAINS_IDENTIFIER"));
check("家長訊息提到別的學生 → 擋", checkRules({ ...base, audience: "PARENT", level: "L3", subject_student_label: "王思妤", evidence: [{} as never], body: "比陳宇翔好" }, { now, otherStudentLabels: ["王思妤", "陳宇翔"] }).some((r) => r.code === "OTHER_STUDENT_NAMED"));
check("台灣 22:00 是安靜時段", isQuietHours("2026-12-26T14:00:00Z"));
check("台灣 14:30 不是安靜時段", !isQuietHours("2026-12-26T06:30:00Z"));

console.log("狀態機");
const drafts = buildMockDrafts();
const byId = Object.fromEntries(drafts.map((d) => [d.draft_id, d]));
check("d1 作業提醒 → 待審核", byId.d1.status === "PENDING_REVIEW" && byId.d1.level === "L1");
check("d3 家長週報 → L3 待審核", byId.d3.status === "PENDING_REVIEW" && byId.d3.level === "L3");
check("d4 家長訊息提到別的學生 → BLOCKED", byId.d4.status === "BLOCKED");
check("d5 沒證據 → BLOCKED", byId.d5.status === "BLOCKED");

check("沒核准不能複製", code(() => transition(byId.d1, { type: "COPY" }, MOCK_CTX)) === "NOT_APPROVED");
check("BLOCKED 不能核准", code(() => transition(byId.d4, { type: "APPROVE" }, MOCK_CTX)) === "INVALID_TRANSITION");
let d = transition(byId.d1, { type: "APPROVE" }, MOCK_CTX);
check("核准後 approved_version = version", d.status === "APPROVED" && d.approved_version === 1);
d = transition(d, { type: "EDIT", body: d.body + "（週五前）" }, MOCK_CTX);
check("核准後再編輯 → 核准失效、回待審核", d.status === "PENDING_REVIEW" && d.approved_version === null && d.version === 2);
check("編輯後不能直接複製", code(() => transition(d, { type: "COPY" }, MOCK_CTX)) === "NOT_APPROVED");
d = transition(transition(d, { type: "APPROVE" }, MOCK_CTX), { type: "COPY" }, MOCK_CTX);
check("再核准 → 可複製", d.status === "COPIED");
check("任何狀態 SEND 都被拒絕", [byId.d1, byId.d3, d].every((x) => code(() => transition(x, { type: "SEND" }, MOCK_CTX)) === "SENDING_DISABLED"));
check("每次轉換都留紀錄", d.history.map((h) => h.action).join(",") === "CREATED,SUBMIT,APPROVE,EDIT,APPROVE,COPY");
const fixed = transition(byId.d4, { type: "EDIT", body: "王思妤家長您好：思妤這兩週的作文都準時交，進步很穩定。" }, MOCK_CTX);
check("老師修掉別的學生名字 → 可以送審", fixed.status === "PENDING_REVIEW");
const fresh = createDraft({ draft_id: "x", capability: "DAILY_WATCHLIST", audience: "TEACHER", recipient_label: "老師", subject_student_label: null, body: "今日關注 2 人", evidence: [], created_at: now });
check("L1 老師名單不需證據即可送審", transition(fresh, { type: "SUBMIT" }, MOCK_CTX).status === "PENDING_REVIEW");

console.log(`\n${passed} 通過，${failed} 失敗`);
if (failed > 0) process.exit(1);
