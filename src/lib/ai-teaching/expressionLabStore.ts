/**
 * Expression Lab（M0 原型）的資料層 —— 記憶體版
 *
 * 🛑 原型專用：不連資料庫、不呼叫 AI。行為刻意比照
 *    supabase/migrations/create_writing_expression_2_rpcs.sql 的函式語意：
 *      • 只有草稿可以編輯；已發布要先取消發布
 *      • 刪除一定同時取消挑選
 *      • 至少挑一則改寫才能發布
 *      • 學生只看得到已發布、已挑選、未刪除的內容；拿不到 ai_snapshot 與老師備註
 *      • 收藏時凍結一份快照；重複收藏回傳既有那一筆
 *    之後接上真的 RPC 時，畫面只需要換掉這一層（ExpressionDataSource）。
 *
 * 純函式（reducer 風格）：每個動作回傳新的 state，方便測試與 React 使用。
 */

import type { ExpressionUpgradeOutput, LearnableKind, ProficiencyLevel, UpgradeType } from "./expressionContract";
import type { BankStatus } from "./expressionBank";
import { MOCK_ESSAY, MOCK_EXPRESSION_OUTPUT, type MockEssay } from "./mockExpressionData";

export interface LabVariant {
  id: string;
  variant_ref: string;
  origin: "AI" | "TEACHER";
  ai_snapshot: Record<string, unknown> | null;
  rewrite_en: string;
  translation_zh: string;
  teaching_point_zh: string;
  upgrade_type: UpgradeType;
  level: ProficiencyLevel;
  usage_context_zh: string;
  preserves_meaning: boolean;
  extends_idea: boolean;
  meaning_change_note_zh: string | null;
  is_selected: boolean;
  is_deleted: boolean;
  edited_at: string | null;
}

export interface LabItem {
  id: string;
  item_ref: string;
  source_quote: string;
  why_selected_zh: string;
  is_deleted: boolean;
  variants: LabVariant[];
}

export interface LabLearnable {
  id: string;
  learnable_ref: string;
  kind: LearnableKind;
  text_en: string;
  meaning_zh: string;
  example_en: string;
  source_variant_refs: string[];
  is_selected: boolean;
  is_deleted: boolean;
}

export interface LabProvenance {
  student_id: string;
  text_id: string;
  provider: string;
  model: string;
  prompt_version: string;
  schema_version: string;
  input_hash: string;
  generated_at: string;
  attempts: number;
}

export interface LabSet {
  set_id: string;
  essay: MockEssay;
  status: "DRAFT" | "PUBLISHED";
  published_at: string | null;
  teacher_note: string | null;
  provenance: LabProvenance;
  notes_for_teacher_zh: string;
  quality_flags: { path: string; kind: string; detail: string }[];
  items: LabItem[];
  learnables: LabLearnable[];
}

export interface LabBankItem {
  id: string;
  target_type: "VARIANT" | "LEARNABLE";
  target_id: string;
  snapshot: Record<string, unknown>;
  source_essay_id: string;
  source_essay_title: string;
  source_quote: string;
  status: BankStatus;
  review_state: "TEACHER_APPROVED";
  personal_note: string | null;
  saved_at: string;
  events: { event_type: string; created_at: string; detail?: string }[];
}

export interface LabState {
  set: LabSet;
  bank: LabBankItem[];
}

export class LabError extends Error {}

const nowIso = () => new Date().toISOString();

/** 從 AI 輸出建立初始草稿（等同 writing_expression_record_generation） */
export function buildInitialState(
  output: ExpressionUpgradeOutput = MOCK_EXPRESSION_OUTPUT,
  essay: MockEssay = MOCK_ESSAY,
): LabState {
  return {
    set: {
      set_id: "set-demo-1",
      essay,
      status: "DRAFT",
      published_at: null,
      teacher_note: null,
      provenance: {
        student_id: essay.student_id,
        text_id: essay.text_id,
        provider: "deepseek",
        model: "deepseek-chat",
        prompt_version: "expr-v1-（原型：虛構輸出）",
        schema_version: output.schema_version,
        input_hash: "（原型）",
        generated_at: "2026-12-26T10:00:00+08:00",
        attempts: 1,
      },
      notes_for_teacher_zh: output.notes_for_teacher_zh,
      quality_flags: [],
      items: output.items.map((it) => ({
        id: `item-${it.item_ref}`,
        item_ref: it.item_ref,
        source_quote: it.source_quote,
        why_selected_zh: it.why_selected_zh,
        is_deleted: false,
        variants: it.variants.map((v) => ({
          id: `var-${v.variant_ref}`,
          ...v,
          origin: "AI" as const,
          ai_snapshot: { ...v },
          is_selected: false,
          is_deleted: false,
          edited_at: null,
        })),
      })),
      learnables: output.learnables.map((l) => ({
        id: `learn-${l.learnable_ref}`,
        ...l,
        is_selected: false,
        is_deleted: false,
      })),
    },
    bank: [],
  };
}

function assertDraft(state: LabState) {
  if (state.set.status !== "DRAFT") throw new LabError("只有草稿可以編輯；已發布的教材請先取消發布");
}

function mapVariant(state: LabState, variantId: string, fn: (v: LabVariant) => LabVariant): LabState {
  let found = false;
  const items = state.set.items.map((it) => ({
    ...it,
    variants: it.variants.map((v) => {
      if (v.id !== variantId) return v;
      found = true;
      return fn(v);
    }),
  }));
  if (!found) throw new LabError("找不到這則改寫");
  return { ...state, set: { ...state.set, items } };
}

export type VariantPatch = Partial<Pick<LabVariant,
  "rewrite_en" | "translation_zh" | "teaching_point_zh" | "upgrade_type" | "level" |
  "usage_context_zh" | "preserves_meaning" | "extends_idea" | "meaning_change_note_zh">>;

/** 與資料庫 CHECK 相同的一致性規則 */
export function variantConsistencyError(v: Pick<LabVariant, "upgrade_type" | "preserves_meaning" | "extends_idea" | "meaning_change_note_zh" | "rewrite_en">): string | null {
  if (!v.rewrite_en.trim()) return "英文改寫不可空白";
  if (v.upgrade_type === "IDEA_DEVELOPMENT" && !v.extends_idea) return "論述發展一定是「發展了觀點」";
  if (v.extends_idea && v.preserves_meaning) return "發展了觀點就不是「完全保留原意」";
  if (!v.preserves_meaning && !(v.meaning_change_note_zh ?? "").trim()) return "沒有完全保留原意時，要說明多了或少了什麼";
  return null;
}

export function updateVariant(state: LabState, variantId: string, patch: VariantPatch): LabState {
  assertDraft(state);
  return mapVariant(state, variantId, (v) => {
    const next = { ...v, ...patch, edited_at: nowIso() };
    const err = variantConsistencyError(next);
    if (err) throw new LabError(err);
    return next;
  });
}

export function addTeacherVariant(state: LabState, itemId: string, fields: VariantPatch & { rewrite_en: string }): LabState {
  assertDraft(state);
  const items = state.set.items.map((it) => {
    if (it.id !== itemId) return it;
    const n = it.variants.filter((v) => v.origin === "TEACHER").length + 1;
    const v: LabVariant = {
      id: `var-${it.item_ref}-T${n}-${Date.now()}`,
      variant_ref: `${it.item_ref}-T${n}`,
      origin: "TEACHER",
      ai_snapshot: null,
      rewrite_en: fields.rewrite_en,
      translation_zh: fields.translation_zh ?? "",
      teaching_point_zh: fields.teaching_point_zh ?? "",
      upgrade_type: fields.upgrade_type ?? "STRUCTURAL",
      level: fields.level ?? "B1",
      usage_context_zh: fields.usage_context_zh ?? "",
      preserves_meaning: fields.preserves_meaning ?? true,
      extends_idea: fields.extends_idea ?? false,
      meaning_change_note_zh: fields.meaning_change_note_zh ?? null,
      is_selected: true,
      is_deleted: false,
      edited_at: nowIso(),
    };
    const err = variantConsistencyError(v);
    if (err) throw new LabError(err);
    return { ...it, variants: [...it.variants, v] };
  });
  return { ...state, set: { ...state.set, items } };
}

export function markVariant(state: LabState, variantId: string, selected: boolean, deleted = false): LabState {
  assertDraft(state);
  return mapVariant(state, variantId, (v) => ({ ...v, is_selected: selected && !deleted, is_deleted: deleted, edited_at: nowIso() }));
}

export function markLearnable(state: LabState, learnableId: string, selected: boolean, deleted = false): LabState {
  assertDraft(state);
  return {
    ...state,
    set: {
      ...state.set,
      learnables: state.set.learnables.map((l) =>
        l.id === learnableId ? { ...l, is_selected: selected && !deleted, is_deleted: deleted } : l),
    },
  };
}

/** 一鍵挑選：每一處挑 AI 標的第一個 B1/B2 版本，以及所有學習單位（老師之後再微調） */
export function selectRecommended(state: LabState): LabState {
  assertDraft(state);
  return {
    ...state,
    set: {
      ...state.set,
      items: state.set.items.map((it) => {
        const pick = it.variants.find((v) => !v.is_deleted && (v.level === "B1" || v.level === "B2"));
        return { ...it, variants: it.variants.map((v) => (v.id === pick?.id ? { ...v, is_selected: true } : v)) };
      }),
      learnables: state.set.learnables.map((l) => (l.is_deleted ? l : { ...l, is_selected: true })),
    },
  };
}

export function selectedCounts(set: LabSet) {
  const variants = set.items.filter((it) => !it.is_deleted).flatMap((it) => it.variants).filter((v) => v.is_selected && !v.is_deleted).length;
  const learnables = set.learnables.filter((l) => l.is_selected && !l.is_deleted).length;
  return { variants, learnables };
}

export function publish(state: LabState, teacherNote: string | null): LabState {
  assertDraft(state);
  if (selectedCounts(state.set).variants === 0) throw new LabError("至少要挑選一則改寫才能發布");
  return { ...state, set: { ...state.set, status: "PUBLISHED", published_at: nowIso(), teacher_note: teacherNote?.trim() || null } };
}

export function unpublish(state: LabState): LabState {
  if (state.set.status !== "PUBLISHED") throw new LabError("這份教材目前不是已發布狀態");
  return { ...state, set: { ...state.set, status: "DRAFT", published_at: null } };
}

/** 學生看到的版本（等同 writing_expression_student_get） */
export interface StudentView {
  essay: Pick<MockEssay, "title" | "content">;
  teacher_note: string | null;
  items: Array<Omit<LabItem, "variants"> & { variants: Omit<LabVariant, "ai_snapshot">[] }>;
  learnables: LabLearnable[];
}

export function studentView(state: LabState): StudentView | null {
  if (state.set.status !== "PUBLISHED") return null;
  const items = state.set.items
    .filter((it) => !it.is_deleted)
    .map((it) => ({
      ...it,
      variants: it.variants
        .filter((v) => v.is_selected && !v.is_deleted)
        .map(({ ai_snapshot: _omit, ...rest }) => rest),
    }))
    .filter((it) => it.variants.length > 0);
  return {
    essay: { title: state.set.essay.title, content: state.set.essay.content },
    teacher_note: state.set.teacher_note,
    items,
    learnables: state.set.learnables.filter((l) => l.is_selected && !l.is_deleted),
  };
}

export function saveToBank(state: LabState, targetType: "VARIANT" | "LEARNABLE", targetId: string, note: string | null = null): { state: LabState; bankItemId: string; alreadySaved: boolean } {
  const view = studentView(state);
  if (!view) throw new LabError("教材尚未發布");
  const existing = state.bank.find((b) => b.target_type === targetType && b.target_id === targetId);
  if (existing) return { state, bankItemId: existing.id, alreadySaved: true };

  let snapshot: Record<string, unknown>;
  let quote = "";
  if (targetType === "VARIANT") {
    const item = view.items.find((it) => it.variants.some((v) => v.id === targetId));
    const v = item?.variants.find((x) => x.id === targetId);
    if (!item || !v) throw new LabError("找不到可以收藏的內容");
    quote = item.source_quote;
    snapshot = { rewrite_en: v.rewrite_en, translation_zh: v.translation_zh, teaching_point_zh: v.teaching_point_zh, upgrade_type: v.upgrade_type, level: v.level, usage_context_zh: v.usage_context_zh, variant_ref: v.variant_ref, origin: v.origin };
  } else {
    const l = view.learnables.find((x) => x.id === targetId);
    if (!l) throw new LabError("找不到可以收藏的內容");
    const src = state.set.items.find((it) => it.variants.some((v) => v.variant_ref === l.source_variant_refs[0]));
    quote = src?.source_quote ?? "";
    snapshot = { kind: l.kind, text_en: l.text_en, meaning_zh: l.meaning_zh, example_en: l.example_en, learnable_ref: l.learnable_ref, source_variant_refs: l.source_variant_refs };
  }
  const at = nowIso();
  const item: LabBankItem = {
    id: `bank-${targetType}-${targetId}`,
    target_type: targetType,
    target_id: targetId,
    snapshot,
    source_essay_id: state.set.essay.essay_id,
    source_essay_title: state.set.essay.title,
    source_quote: quote,
    status: "SAVED",
    review_state: "TEACHER_APPROVED",
    personal_note: note?.trim() || null,
    saved_at: at,
    events: [{ event_type: "SAVED", created_at: at }],
  };
  return { state: { ...state, bank: [item, ...state.bank] }, bankItemId: item.id, alreadySaved: false };
}

export function updateBankNote(state: LabState, bankItemId: string, note: string): LabState {
  const at = nowIso();
  return {
    ...state,
    bank: state.bank.map((b) => (b.id === bankItemId
      ? { ...b, personal_note: note.trim() || null, events: [...b.events, { event_type: "NOTE_UPDATED", created_at: at }] }
      : b)),
  };
}

/** 練習一次（原型：學生在筆記裡按「我練習過了」）。只推到 PRACTICED，不會更高。 */
export function practiceBankItem(state: LabState, bankItemId: string): LabState {
  const at = nowIso();
  return {
    ...state,
    bank: state.bank.map((b) => (b.id === bankItemId
      ? { ...b, status: b.status === "SAVED" ? "PRACTICED" : b.status, events: [...b.events, { event_type: "PRACTICED", created_at: at }] }
      : b)),
  };
}

/** 老師端「後續學習」：每一則挑選的內容，學生收藏了沒 */
export function followup(state: LabState) {
  const counts = selectedCounts(state.set);
  return {
    ...counts,
    saved: state.bank.length,
    practiced: state.bank.filter((b) => b.events.some((e) => e.event_type === "PRACTICED")).length,
    byStatus: state.bank.reduce<Record<string, number>>((acc, b) => ({ ...acc, [b.status]: (acc[b.status] ?? 0) + 1 }), {}),
  };
}
