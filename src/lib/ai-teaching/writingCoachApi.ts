/**
 * Writing Coach（M1）—— 真正的資料層：呼叫 Supabase RPC
 *
 * 畫面（TeacherExpressionReview / StudentExpressionView / ExpressionBankPanel）沿用原型的元件，
 * 只把資料來源從記憶體版 expressionLabStore 換成這裡。做法：
 *   RPC 回傳的 JSON → labStateFromSetJson() 轉成 LabState → 交給同一套元件與 learningList()/studentView()
 * 所以老師預覽的學習清單、學生看到的學習清單，與原型測過的是同一個函式算出來的。
 *
 * 🛑 這裡只呼叫 writing_expression_* RPC，不碰既有作文批改的任何表或函式。
 * 🛑 學生端 RPC 在資料庫裡會檢查 learn_feature_enabled('writing_coach')；前端的閘門只是體驗。
 * 🛑 這裡的 RPC 都不呼叫 AI。產生教材走 generateExpression()：POST /api/analyze-writing（mode "expression"），
 *    由伺服器端確認老師身分、作文、重複與額度之後才呼叫 DeepSeek。金鑰只在伺服器端。
 */
import { supabase } from "@/lib/supabase";
import { LabError, type VariantPatch } from "./expressionLabStore";
import type { RecommendationExample, RecommendationPriority, RecommendationTarget } from "./expressionRecommendations";
import type { BankJsonItem, SetJson } from "./writingCoachMapping";

export { labStateFromSetJson, type BankJsonItem, type SetJson } from "./writingCoachMapping";

// ─────────────────────────────────────────────────────────────
// RPC 呼叫
// ─────────────────────────────────────────────────────────────

/** 資料庫丟出的訊息本來就是給人看的繁中句子，直接轉成 LabError 讓畫面 toast */
async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new LabError(error.message || "操作失敗，請再試一次");
  return data as T;
}

export interface AdminSetSummary {
  set_id: string; essay_id: string; essay_title: string; student_id: string; status: "DRAFT" | "PUBLISHED";
  created_at: string; published_at: string | null; prompt_version: string; recommendations: number; pending_fact_checks: number;
}
export interface StudentSetSummary { essay_id: string; essay_title: string; published_at: string; recommendations: number }

export interface UsageToday { day: string; essays: number; calls: number; limits: { daily_essays: number; daily_calls: number; per_essay_calls: number } }
export interface EssayCoachStatus {
  essay_id: string;
  sets: { set_id: string; status: "DRAFT" | "PUBLISHED" | "ARCHIVED"; created_at: string; published_at: string | null; recommendations: number }[];
  job: { job_id: string; kind: "GENERATE" | "REGENERATE"; status: "RUNNING" | "NEEDS_RETRY" | "SUCCEEDED" | "FAILED"; calls: number;
         error: string | null; set_id: string | null; updated_at: string; stale: boolean } | null;
  usage_today: UsageToday;
}
export interface CoachUsage {
  today: UsageToday;
  days: { day: string; essays: number; calls: number; succeeded: number; failed: number; prompt_tokens: number; completion_tokens: number }[];
  recent: { job_id: string; essay_id: string; essay_title: string; kind: string; status: string; calls: number;
            prompt_tokens: number; completion_tokens: number; error: string | null; set_id: string | null; created_at: string; finished_at: string | null }[];
}
export type GenerateResult =
  | { status: "SUCCEEDED"; essay_id: string; set_id: string; attempts: number; flags: number; redactions: number }
  | { status: "NEEDS_RETRY"; essay_id: string; job_id: string; detail: string }
  | { status: "FAILED"; essay_id: string; detail: string }
  | { status: "REJECTED"; essay_id: string; code: string; detail: string };

/**
 * 呼叫一次伺服器端的生成（最多一次 DeepSeek 呼叫）。HTTP 錯誤也轉成 FAILED／REJECTED，不丟例外，
 * 讓畫面一律依 status 顯示。
 */
async function generateOnce(essayId: string, opts: { regenerate?: boolean; jobId?: string }): Promise<GenerateResult> {
  const { data: session } = await supabase.auth.getSession();
  const token = session.session?.access_token;
  if (!token) return { status: "FAILED", essay_id: essayId, detail: "找不到登入狀態，請重新登入後再試" };
  let res: Response;
  try {
    res = await fetch("/api/analyze-writing", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ essayId, mode: "expression", regenerate: opts.regenerate === true, jobId: opts.jobId ?? null }),
    });
  } catch {
    return { status: "FAILED", essay_id: essayId, detail: "網路連線中斷。產生可能仍在進行，稍後重新整理這一頁查看狀態" };
  }
  const raw = await res.text();
  let body: Record<string, unknown> = {};
  try { body = JSON.parse(raw); } catch { /* 平台錯誤頁 */ }
  if (typeof body.status === "string") return body as unknown as GenerateResult;
  if (res.status === 504) return { status: "FAILED", essay_id: essayId, detail: "伺服器處理逾時。稍後重新整理這一頁查看狀態" };
  return { status: "FAILED", essay_id: essayId, detail: typeof body.error === "string" ? body.error : `產生失敗（HTTP ${res.status}）` };
}

export const writingCoachApi = {
  adminList: () => rpc<AdminSetSummary[]>("writing_expression_admin_list", { p_limit: 100 }),
  adminGet: (essayId: string) => rpc<SetJson | null>("writing_expression_admin_get", { p_essay_id: essayId }),
  updateVariant: (id: string, patch: VariantPatch) => rpc("writing_expression_admin_update_variant", { p_variant_id: id, p_fields: patch }),
  addVariant: (itemId: string, fields: VariantPatch & { rewrite_en: string }) => rpc("writing_expression_admin_add_variant", { p_item_id: itemId, p_fields: fields }),
  mark: (kind: "VARIANT" | "LEARNABLE" | "ITEM", id: string, selected: boolean, deleted = false) =>
    rpc("writing_expression_admin_mark", { p_kind: kind, p_id: id, p_selected: selected, p_deleted: deleted }),
  clearFactCheck: (variantId: string, note: string) => rpc("writing_expression_admin_clear_fact_check", { p_variant_id: variantId, p_note: note }),
  recommend: (type: RecommendationTarget, id: string, priority: RecommendationPriority = "RECOMMENDED") =>
    rpc("writing_expression_admin_recommend", { p_target_type: type, p_target_id: id, p_priority: priority }),
  updateRecommendation: (recId: string, fields: { priority?: RecommendationPriority; explanation_zh?: string; examples?: RecommendationExample[] }) =>
    rpc("writing_expression_admin_update_recommendation", { p_rec_id: recId, p_fields: fields }),
  unrecommend: (recId: string) => rpc("writing_expression_admin_unrecommend", { p_rec_id: recId }),
  moveRecommendation: (recId: string, dir: -1 | 1) => rpc("writing_expression_admin_move_recommendation", { p_rec_id: recId, p_dir: dir }),
  publish: (setId: string, note: string | null) => rpc("writing_expression_admin_publish", { p_set_id: setId, p_teacher_note: note }),
  unpublish: (setId: string) => rpc("writing_expression_admin_unpublish", { p_set_id: setId }),

  essayStatus: (essayId: string) => rpc<EssayCoachStatus>("writing_expression_admin_essay_status", { p_essay_id: essayId }),
  adminGetSet: (setId: string) => rpc<SetJson | null>("writing_expression_admin_get_set", { p_set_id: setId }),
  usage: (days = 14) => rpc<CoachUsage>("writing_expression_admin_usage", { p_days: days }),
  /**
   * 產生（或重新產生）。第一次沒通過品質檢查時伺服器回 NEEDS_RETRY，這裡自動接續第二次，
   * 老師只按一次。onPhase 讓畫面顯示「正在修正」。
   */
  generateExpression: async (
    essayId: string,
    opts: { regenerate?: boolean; resumeJobId?: string; onPhase?: (p: "first" | "repair") => void } = {},
  ): Promise<GenerateResult> => {
    // 接續一個停在「等待再試」的工作（例如上一次 DeepSeek 太慢、而且老師離開了頁面）
    if (opts.resumeJobId) {
      opts.onPhase?.("repair");
      return generateOnce(essayId, { regenerate: opts.regenerate, jobId: opts.resumeJobId });
    }
    opts.onPhase?.("first");
    const first = await generateOnce(essayId, { regenerate: opts.regenerate });
    if (first.status !== "NEEDS_RETRY") return first;
    opts.onPhase?.("repair");
    return generateOnce(essayId, { regenerate: opts.regenerate, jobId: first.job_id });
  },

  studentList: () => rpc<StudentSetSummary[]>("writing_expression_student_list"),
  studentGet: (essayId: string) => rpc<SetJson | null>("writing_expression_student_get", { p_essay_id: essayId }),
  studentSave: (type: "VARIANT" | "LEARNABLE", id: string, note: string | null) =>
    rpc<{ bank_item_id: string; already_saved: boolean }>("writing_expression_student_save", { p_target_type: type, p_target_id: id, p_note: note }),
  studentBank: () => rpc<BankJsonItem[]>("writing_expression_student_bank"),
};
