/**
 * Writing Coach（M1）—— RPC 回傳的 JSON → 原型元件用的 LabState（純函式）
 *
 * 與 writingCoachApi.ts 分開：這裡不 import Supabase client，Node 測試
 * （scripts/verify-writing-coach-contract.ts）才能直接拿資料庫的真實輸出來驗。
 */
import type { BankStatus } from "./expressionBank";
import type { LearnableKind, ProficiencyLevel, QualityFlag, TransferExample, UpgradeType } from "./expressionContract";
import type { LabBankItem, LabItem, LabLearnable, LabReview, LabState, LabVariant } from "./expressionLabStore";
import type { Recommendation, RecommendationExample, RecommendationPriority, RecommendationTarget } from "./expressionRecommendations";

// ─────────────────────────────────────────────────────────────
// RPC 回傳的形狀（只列畫面用得到的欄位）
// ─────────────────────────────────────────────────────────────

interface SetJsonVariant {
  id: string; variant_ref: string; origin: "AI" | "TEACHER"; ai_snapshot: Record<string, unknown> | null;
  rewrite_en: string; translation_zh: string; teaching_point_zh: string; upgrade_type: UpgradeType; level: ProficiencyLevel;
  usage_context_zh: string; preserves_meaning: boolean; extends_idea: boolean; meaning_change_note_zh: string | null;
  is_selected: boolean; is_deleted: boolean; edited_at: string | null;
  flags: QualityFlag[] | null; fact_check_required: boolean | null; fact_check_note: string | null; fact_check_cleared_at: string | null;
}
interface SetJsonLearnable {
  id: string; learnable_ref: string; kind: LearnableKind; text_en: string; meaning_zh: string;
  reusable_pattern: string; pattern_explanation_zh: string; usage_constraints: string[]; transfer_examples: TransferExample[];
  source_variant_refs: string[]; is_selected: boolean; is_deleted: boolean;
}
interface SetJsonRecommendation {
  id: string; target_type: RecommendationTarget; target_id: string; priority: RecommendationPriority; position: number;
  explanation_zh: string; examples: RecommendationExample[]; edited: boolean | null;
}
export interface SetJson {
  set_id: string; essay_id: string; status: "DRAFT" | "PUBLISHED" | "ARCHIVED"; published_at: string | null; teacher_note: string | null;
  essay: { title: string; topic: string | null; submitted_at: string | null; content: string | null } | null;
  provenance: null | {
    student_id: string; text_id: string; provider: string; model: string; prompt_version: string; schema_version: string;
    input_hash: string; generated_at: string; attempts: number;
  };
  quality_flags: QualityFlag[] | null;
  notes_for_teacher_zh: string | null;
  items: Array<{ id: string; item_ref: string; source_quote: string; why_selected_zh: string; is_deleted: boolean; variants: SetJsonVariant[] }>;
  learnables: SetJsonLearnable[];
  recommendations: SetJsonRecommendation[];
  review: null | { output: LabReview["output"]; model: string; prompt_version: string; reviewed_at: string };
}

export interface BankJsonItem {
  id: string; target_type: "VARIANT" | "LEARNABLE"; variant_id: string | null; learnable_id: string | null; snapshot: Record<string, unknown>;
  source_essay_id: string; source_essay_title: string; source_quote: string;
  status: BankStatus; review_state: "TEACHER_APPROVED"; personal_note: string | null; saved_at: string;
  events: { event_type: string; created_at: string }[];
}

/** RPC JSON → 原型元件用的 LabState（純函式，可單獨測試） */
export function labStateFromSetJson(j: SetJson, bank: BankJsonItem[] = []): LabState {
  const items: LabItem[] = j.items.map((it) => ({
    id: it.id, item_ref: it.item_ref, source_quote: it.source_quote, why_selected_zh: it.why_selected_zh, is_deleted: it.is_deleted,
    variants: it.variants.map((v): LabVariant => ({
      id: v.id, variant_ref: v.variant_ref, origin: v.origin, ai_snapshot: v.ai_snapshot,
      rewrite_en: v.rewrite_en, translation_zh: v.translation_zh, teaching_point_zh: v.teaching_point_zh,
      upgrade_type: v.upgrade_type, level: v.level, usage_context_zh: v.usage_context_zh,
      preserves_meaning: v.preserves_meaning, extends_idea: v.extends_idea, meaning_change_note_zh: v.meaning_change_note_zh,
      is_selected: v.is_selected, is_deleted: v.is_deleted, edited_at: v.edited_at,
      flags: v.flags ?? [], fact_check_required: v.fact_check_required ?? false,
      fact_check_cleared_note: v.fact_check_cleared_at ? (v.fact_check_note ?? "已確認") : null,
    })),
  }));
  const learnables: LabLearnable[] = j.learnables.map((l) => ({ ...l }));
  const recommendations: Recommendation[] = j.recommendations.map((r) => ({
    id: r.id, target_type: r.target_type, target_id: r.target_id, priority: r.priority, position: r.position,
    explanation_zh: r.explanation_zh, examples: r.examples, edited: r.edited ?? false,
  }));
  const p = j.provenance;
  return {
    set: {
      set_id: j.set_id,
      essay: {
        essay_id: j.essay_id, text_id: p?.text_id ?? "", student_id: p?.student_id ?? "",
        // 學生顯示名稱不放進教材 JSON；老師端用學生 ID 前 8 碼辨識
        student_name: p ? `學生 ${p.student_id.slice(0, 8)}` : "",
        title: j.essay?.title ?? "（無標題）", topic: j.essay?.topic ?? "", content: j.essay?.content ?? "",
        submitted_at: j.essay?.submitted_at ?? j.published_at ?? new Date().toISOString(),
      },
      status: j.status === "PUBLISHED" ? "PUBLISHED" : "DRAFT",
      published_at: j.published_at,
      teacher_note: j.teacher_note,
      provenance: {
        student_id: p?.student_id ?? "", text_id: p?.text_id ?? "", provider: p?.provider ?? "", model: p?.model ?? "",
        prompt_version: p?.prompt_version ?? "", schema_version: p?.schema_version ?? "", input_hash: p?.input_hash ?? "",
        generated_at: p?.generated_at ?? "", attempts: p?.attempts ?? 0,
      },
      notes_for_teacher_zh: j.notes_for_teacher_zh ?? "",
      quality_flags: j.quality_flags ?? [],
      items,
      learnables,
      recommendations,
      review: j.review ? { output: j.review.output, model: j.review.model, prompt_version: j.review.prompt_version, reviewed_at: j.review.reviewed_at } : null,
    },
    bank: bank.map(bankItemFromJson),
  };
}

function bankItemFromJson(b: BankJsonItem): LabBankItem {
  return {
    id: b.id, target_type: b.target_type,
    // 原始內容被刪掉時 id 會是 NULL（快照仍在）
    target_id: b.variant_id ?? b.learnable_id ?? b.id,
    snapshot: b.snapshot, source_essay_id: b.source_essay_id, source_essay_title: b.source_essay_title,
    source_quote: b.source_quote, status: b.status, review_state: b.review_state,
    personal_note: b.personal_note, saved_at: b.saved_at, events: b.events,
  };
}
