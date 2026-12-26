/**
 * Teaching Concierge（教師 AI 秘書）資料契約 —— M0
 *
 * 🛑 M0 只有草稿、規則檢查、審核狀態機。沒有任何傳送程式：
 *    `SEND` 動作在 M0 一律被拒絕（SENDING_ENABLED = false），
 *    唯一出口是老師「複製」後自己貼到 LINE。
 *
 * 審核規則借鏡 deepseek-harness 的 approval 設計（見 02_DEEPTUTOR_DSH_STUDY.md）：
 *   • 沒有核准就不能往下走
 *   • 一次核准只對一個版本有效：核准後再編輯 → 回到待審核
 *   • 每一個狀態轉換都留紀錄（誰、何時、從哪到哪）
 *
 * 純函式，伺服器與前端共用。
 */

export const CONCIERGE_SCHEMA_VERSION = "concierge-v0";

/** M0 硬性關閉。改成 true 之前必須先有：LINE 串接、家長綁定、退訂機制、你的批准。 */
export const SENDING_ENABLED = false as const;

/** 規格列出的 12 項能力 */
export const CAPABILITIES = [
  "DAILY_WATCHLIST",          // 1 每日值得關注的學生
  "HOMEWORK_REMINDER",        // 2 作業未完成提醒
  "RECURRING_WRITING_ERROR",  // 3 重複出現的寫作錯誤
  "RECENT_PROGRESS",          // 4 近期具體進步
  "PRE_CLASS_BRIEF",          // 5 上課前學生情報摘要
  "CLASS_WEAKNESS",           // 6 全班共同弱點
  "REMEDIAL_HANDOUT",         // 7 個人化補救講義建議
  "MAKEUP_ARRANGEMENT",       // 8 缺課補課安排
  "TUTOR_PARENT_WEEKLY",      // 9 家教家長個人化週報
  "GROUP_PARENT_REPORT",      // 10 團班家長標準化報告
  "STUDENT_LINE_DRAFT",       // 11 待審核學生 LINE 訊息
  "PARENT_LINE_DRAFT",        // 12 待審核家長 LINE 訊息
] as const;
export type Capability = (typeof CAPABILITIES)[number];

export const CAPABILITY_LABEL_ZH: Record<Capability, string> = {
  DAILY_WATCHLIST: "每日關注名單",
  HOMEWORK_REMINDER: "作業未完成提醒",
  RECURRING_WRITING_ERROR: "重複寫作錯誤",
  RECENT_PROGRESS: "近期進步",
  PRE_CLASS_BRIEF: "課前情報",
  CLASS_WEAKNESS: "全班共同弱點",
  REMEDIAL_HANDOUT: "補救講義建議",
  MAKEUP_ARRANGEMENT: "補課安排",
  TUTOR_PARENT_WEEKLY: "家教家長週報",
  GROUP_PARENT_REPORT: "團班家長報告",
  STUDENT_LINE_DRAFT: "學生 LINE 訊息",
  PARENT_LINE_DRAFT: "家長 LINE 訊息",
};

export const AUDIENCES = ["TEACHER", "STUDENT", "PARENT"] as const;
export type Audience = (typeof AUDIENCES)[number];

export const LEVELS = ["L1", "L2", "L3"] as const;
export type Level = (typeof LEVELS)[number];

export const LEVEL_LABEL_ZH: Record<Level, string> = {
  L1: "例行提醒",
  L2: "個人化通知",
  L3: "需老師審核",
};

/** 每項能力的預設等級（給學生／老師時）。給家長一律 L3，見 levelFor。 */
const BASE_LEVEL: Record<Capability, Level> = {
  DAILY_WATCHLIST: "L1",
  HOMEWORK_REMINDER: "L1",
  RECURRING_WRITING_ERROR: "L2",
  RECENT_PROGRESS: "L2",
  PRE_CLASS_BRIEF: "L1",
  CLASS_WEAKNESS: "L2",
  REMEDIAL_HANDOUT: "L3",
  MAKEUP_ARRANGEMENT: "L2",
  TUTOR_PARENT_WEEKLY: "L3",
  GROUP_PARENT_REPORT: "L3",
  STUDENT_LINE_DRAFT: "L2",
  PARENT_LINE_DRAFT: "L3",
};

/**
 * 等級規則（規格：L3 = 深度教學判斷、重大異常或家長訊息）
 *   • 對象是家長 → L3
 *   • 標記為重大異常（例如連續兩週沒交作業）→ L3
 *   • 其餘照預設
 */
export function levelFor(capability: Capability, audience: Audience, opts: { anomaly?: boolean } = {}): Level {
  if (audience === "PARENT" || opts.anomaly) return "L3";
  return BASE_LEVEL[capability];
}

/** 一則草稿裡的每個說法都要有證據。證據指回 L1 原始紀錄（見 06 架構）。 */
export interface Evidence {
  evidence_id: string;
  source: "writing_submission" | "writing_error_finding" | "learn_task_assignee" | "reading_attempt" | "lexical_attempt" | "expression_bank_event";
  source_id: string;
  summary_zh: string;
  observed_at: string;
}

export type DraftStatus =
  | "DRAFT"           // 系統剛產生
  | "BLOCKED"         // 規則檢查有錯誤，不能送審
  | "PENDING_REVIEW"  // 等老師審
  | "APPROVED"        // 老師核准（只對 approved_version 有效）
  | "REJECTED"        // 老師退回
  | "COPIED"          // 老師已複製（M0 唯一出口）
  | "CANCELLED";

export interface MessageDraft {
  draft_id: string;
  schema_version: typeof CONCIERGE_SCHEMA_VERSION;
  capability: Capability;
  audience: Audience;
  level: Level;
  /** 收件人只用稱呼，不放 ID；真正的對應在伺服器端 */
  recipient_label: string;
  /** 草稿涉及的學生（家長訊息用來檢查有沒有提到別的學生） */
  subject_student_label: string | null;
  body: string;
  evidence: Evidence[];
  status: DraftStatus;
  version: number;
  approved_version: number | null;
  rule_results: RuleResult[];
  created_at: string;
  history: DraftEvent[];
}

export interface DraftEvent {
  at: string;
  actor: "SYSTEM" | "TEACHER";
  action: DraftAction["type"] | "CREATED" | "RULE_CHECK";
  from: DraftStatus | null;
  to: DraftStatus;
  version: number;
  note?: string;
}

// ── 規則檢查 ────────────────────────────────────────────────

export type RuleCode =
  | "EVIDENCE_REQUIRED"      // L2/L3 至少一筆證據
  | "CONTAINS_IDENTIFIER"    // 出現 UUID、email、電話
  | "OTHER_STUDENT_NAMED"    // 家長訊息提到別的學生
  | "TOO_LONG"               // 超過 LINE 一則 5000 字
  | "EMPTY_BODY"
  | "QUIET_HOURS";           // 台灣時間 21:30–08:00 不送（警告）

export interface RuleResult {
  code: RuleCode;
  severity: "ERROR" | "WARNING";
  message_zh: string;
}

export const LINE_LIMIT = 5000;
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const EMAIL_RE = /[^\s@]+@[^\s@]+\.[a-z]{2,}/i;
const PHONE_RE = /(?:\+?886[-\s]?|0)9\d{2}[-\s]?\d{3}[-\s]?\d{3}/;

/** 台灣時間（UTC+8，無日光節約）的分鐘數 */
function taipeiMinutes(iso: string): number {
  const d = new Date(iso);
  return ((d.getUTCHours() + 8) % 24) * 60 + d.getUTCMinutes();
}

export function isQuietHours(iso: string): boolean {
  const m = taipeiMinutes(iso);
  return m >= 21 * 60 + 30 || m < 8 * 60;
}

export function checkRules(
  d: Pick<MessageDraft, "body" | "level" | "audience" | "evidence" | "subject_student_label">,
  ctx: { now: string; otherStudentLabels?: string[] },
): RuleResult[] {
  const out: RuleResult[] = [];
  const body = d.body.trim();
  if (!body) out.push({ code: "EMPTY_BODY", severity: "ERROR", message_zh: "訊息是空的" });
  if (d.level !== "L1" && d.evidence.length === 0)
    out.push({ code: "EVIDENCE_REQUIRED", severity: "ERROR", message_zh: "個人化訊息必須附上資料證據" });
  if (UUID_RE.test(body) || EMAIL_RE.test(body) || PHONE_RE.test(body))
    out.push({ code: "CONTAINS_IDENTIFIER", severity: "ERROR", message_zh: "訊息含有 ID、email 或電話號碼" });
  if (d.audience === "PARENT") {
    const others = (ctx.otherStudentLabels ?? []).filter((n) => n && n !== d.subject_student_label && body.includes(n));
    if (others.length > 0)
      out.push({ code: "OTHER_STUDENT_NAMED", severity: "ERROR", message_zh: `家長訊息提到其他學生：${others.join("、")}` });
  }
  if (body.length > LINE_LIMIT)
    out.push({ code: "TOO_LONG", severity: "ERROR", message_zh: `超過 LINE 單則上限 ${LINE_LIMIT} 字` });
  if (isQuietHours(ctx.now))
    out.push({ code: "QUIET_HOURS", severity: "WARNING", message_zh: "現在是晚上 9:30 到早上 8:00，建議明天再送" });
  return out;
}

const hasError = (r: RuleResult[]) => r.some((x) => x.severity === "ERROR");

// ── 狀態機 ──────────────────────────────────────────────────

export type DraftAction =
  | { type: "SUBMIT" }                    // 系統送審（跑規則）
  | { type: "EDIT"; body: string }        // 老師編輯 → 版本 +1，核准失效
  | { type: "APPROVE" }
  | { type: "REJECT"; note?: string }
  | { type: "COPY" }                      // 老師複製去 LINE（M0 唯一出口）
  | { type: "SEND" }                      // M0 永遠拒絕
  | { type: "CANCEL" };

export class ConciergeError extends Error {
  constructor(public code: "SENDING_DISABLED" | "INVALID_TRANSITION" | "RULES_FAILED" | "NOT_APPROVED", message: string) {
    super(message);
  }
}

export function createDraft(
  input: Omit<MessageDraft, "schema_version" | "level" | "status" | "version" | "approved_version" | "rule_results" | "history"> & { anomaly?: boolean },
): MessageDraft {
  const { anomaly, ...rest } = input;
  const level = levelFor(input.capability, input.audience, { anomaly });
  return {
    ...rest,
    schema_version: CONCIERGE_SCHEMA_VERSION,
    level,
    status: "DRAFT",
    version: 1,
    approved_version: null,
    rule_results: [],
    history: [{ at: input.created_at, actor: "SYSTEM", action: "CREATED", from: null, to: "DRAFT", version: 1 }],
  };
}

/**
 * 所有等級在 M0 都要老師核准才能複製（L1 也是）：
 * 規格說 L1「可自動化」，但自動化需要傳送管道，M0 沒有，也不該有。
 * 未來開放 L1 自動化時，只改 needsApproval 這一個函式。
 */
export function needsApproval(_d: Pick<MessageDraft, "level">): boolean {
  return true;
}

export function transition(
  d: MessageDraft,
  action: DraftAction,
  ctx: { now: string; otherStudentLabels?: string[] },
): MessageDraft {
  const log = (next: MessageDraft, actor: DraftEvent["actor"], note?: string): MessageDraft => ({
    ...next,
    history: [...d.history, { at: ctx.now, actor, action: action.type, from: d.status, to: next.status, version: next.version, note }],
  });
  const bad = () => new ConciergeError("INVALID_TRANSITION", `「${d.status}」狀態不能執行 ${action.type}`);

  switch (action.type) {
    case "SEND":
      throw new ConciergeError("SENDING_DISABLED", "M0 不傳送任何訊息；請複製後自行貼到 LINE");

    case "SUBMIT": {
      if (!["DRAFT", "BLOCKED", "REJECTED"].includes(d.status)) throw bad();
      const rule_results = checkRules(d, ctx);
      return log({ ...d, rule_results, status: hasError(rule_results) ? "BLOCKED" : "PENDING_REVIEW" }, "SYSTEM");
    }

    case "EDIT": {
      if (["COPIED", "CANCELLED"].includes(d.status)) throw bad();
      const next = { ...d, body: action.body, version: d.version + 1, approved_version: null };
      const rule_results = checkRules(next, ctx);
      return log({ ...next, rule_results, status: hasError(rule_results) ? "BLOCKED" : "PENDING_REVIEW" }, "TEACHER");
    }

    case "APPROVE": {
      if (d.status !== "PENDING_REVIEW") throw bad();
      // 核准當下再檢查一次：證據或名單可能在送審後變了
      const rule_results = checkRules(d, ctx);
      if (hasError(rule_results)) throw new ConciergeError("RULES_FAILED", rule_results.filter((r) => r.severity === "ERROR").map((r) => r.message_zh).join("；"));
      return log({ ...d, rule_results, status: "APPROVED", approved_version: d.version }, "TEACHER");
    }

    case "REJECT":
      if (d.status !== "PENDING_REVIEW" && d.status !== "APPROVED") throw bad();
      return log({ ...d, status: "REJECTED", approved_version: null }, "TEACHER", action.note);

    case "COPY":
      if (needsApproval(d) && (d.status !== "APPROVED" || d.approved_version !== d.version))
        throw new ConciergeError("NOT_APPROVED", "老師核准後才能複製");
      return log({ ...d, status: "COPIED" }, "TEACHER");

    case "CANCEL":
      if (d.status === "COPIED") throw bad();
      return log({ ...d, status: "CANCELLED" }, "TEACHER");
  }
}
