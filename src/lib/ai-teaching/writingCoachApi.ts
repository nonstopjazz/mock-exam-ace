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
 * 🛑 不呼叫 AI。生成由 scripts/writing-coach-staging.ts（service role、只允許 staging）負責。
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

  studentList: () => rpc<StudentSetSummary[]>("writing_expression_student_list"),
  studentGet: (essayId: string) => rpc<SetJson | null>("writing_expression_student_get", { p_essay_id: essayId }),
  studentSave: (type: "VARIANT" | "LEARNABLE", id: string, note: string | null) =>
    rpc<{ bank_item_id: string; already_saved: boolean }>("writing_expression_student_save", { p_target_type: type, p_target_id: id, p_note: note }),
  studentBank: () => rpc<BankJsonItem[]>("writing_expression_student_bank"),
};
