/**
 * Teaching Concierge 原型的虛構草稿。人名、作文、數字全部虛構。
 * 證據的 source_id 是虛構的，不對應任何真實資料。
 */
import { createDraft, transition, type MessageDraft } from "./conciergeContract";

export const MOCK_NOW = "2026-12-26T06:30:00Z"; // 台灣 14:30
export const MOCK_STUDENT_LABELS = ["林小安", "陳宇翔", "王思妤"];
const ctx = { now: MOCK_NOW, otherStudentLabels: MOCK_STUDENT_LABELS };

const ev = (id: string, source: MessageDraft["evidence"][number]["source"], summary_zh: string, observed_at: string) =>
  ({ evidence_id: id, source, source_id: `mock-${id}`, summary_zh, observed_at });

export function buildMockDrafts(): MessageDraft[] {
  const raw: MessageDraft[] = [
    createDraft({
      draft_id: "d1", capability: "HOMEWORK_REMINDER", audience: "STUDENT", recipient_label: "陳宇翔", subject_student_label: "陳宇翔",
      body: "宇翔你好：這週的作文〈A Festival I Love〉還沒交喔，截止是週五晚上。寫完記得上傳，老師等你 💪",
      evidence: [ev("e1", "learn_task_assignee", "作業「週末作文」狀態：未回報", "2026-12-25T12:00:00Z")], created_at: MOCK_NOW,
    }),
    createDraft({
      draft_id: "d2", capability: "RECENT_PROGRESS", audience: "STUDENT", recipient_label: "林小安", subject_student_label: "林小安",
      body: "小安你好：你在新作文裡自己用了 a valuable tool for 和 so ... that ...，而且都用對了！這就是上次進階表達練習的成果。下一步可以挑戰 Not only 倒裝句。",
      evidence: [
        ev("e2", "expression_bank_event", "〈The Value of Club Activities〉自主正確使用 a valuable tool for", "2026-12-24T09:00:00Z"),
        ev("e3", "expression_bank_event", "同篇自主正確使用 so nervous that", "2026-12-24T09:00:00Z"),
      ], created_at: MOCK_NOW,
    }),
    createDraft({
      draft_id: "d3", capability: "TUTOR_PARENT_WEEKLY", audience: "PARENT", recipient_label: "林小安家長", subject_student_label: "林小安",
      body: "林小安家長您好：\n本週小安完成 2 篇作文。上次練習的進階表達，這次有 3 個用在新作文中，其中 2 個完全正確。\n需要加強：Not only 句首倒裝（本週出現 1 次錯誤）。\n下週會安排一份倒裝句小練習。",
      evidence: [
        ev("e4", "writing_submission", "本週提交 2 篇作文", "2026-12-24T09:00:00Z"),
        ev("e5", "expression_bank_event", "新作文運用判斷：自主正確 2、用錯 1", "2026-12-24T09:00:00Z"),
      ], created_at: MOCK_NOW,
    }),
    createDraft({
      draft_id: "d4", capability: "PARENT_LINE_DRAFT", audience: "PARENT", recipient_label: "王思妤家長", subject_student_label: "王思妤",
      body: "王思妤家長您好：思妤這兩週的作文都準時交，比陳宇翔穩定很多。",
      evidence: [ev("e6", "writing_submission", "近兩週準時提交 2 篇", "2026-12-24T09:00:00Z")], created_at: MOCK_NOW,
    }),
    createDraft({
      draft_id: "d5", capability: "RECURRING_WRITING_ERROR", audience: "TEACHER", recipient_label: "老師", subject_student_label: "陳宇翔",
      body: "陳宇翔最近 3 篇作文都出現主詞動詞不一致（If something happen…）。建議下次上課花 5 分鐘複習第三人稱單數。",
      evidence: [], created_at: MOCK_NOW,
    }),
  ];
  return raw.map((d) => transition(d, { type: "SUBMIT" }, ctx));
}

export const MOCK_CTX = ctx;
