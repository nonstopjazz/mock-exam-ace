/**
 * Expression Lab（M0 原型、M1 擴充）的資料層 —— 記憶體版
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

import {
  isExprOk, validateExpressionUpgrade,
  type ExpressionUpgradeOutput, type LearnableKind, type ProficiencyLevel, type QualityFlag, type TransferExample, type UpgradeType,
} from "./expressionContract";
import {
  RECOMMENDATION_COUNT, recommendationEditError, recommendationPublishError, sortRecommendations,
  type LearningListEntry, type Recommendation, type RecommendationExample, type RecommendationPriority, type RecommendationTarget,
} from "./expressionRecommendations";
import type { ReviewOutput } from "./expressionReviewer";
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
  /** 這一則的品質旗標（驗證器產生；老師端才看得到） */
  flags: QualityFlag[];
  /** 有擋發布的旗標（原文沒有的專有名詞等）：老師確認前不能挑選、不能發布 */
  fact_check_required: boolean;
  /** 老師確認時寫的說明。有值代表已確認 */
  fact_check_cleared_note: string | null;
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
  reusable_pattern: string;
  pattern_explanation_zh: string;
  usage_constraints: string[];
  transfer_examples: TransferExample[];
  source_variant_refs: string[];
  is_selected: boolean;
  is_deleted: boolean;
}

/** 選配的 AI Reviewer 結果（老師端參考用） */
export interface LabReview {
  output: ReviewOutput;
  prompt_version: string;
  model: string;
  reviewed_at: string;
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
  quality_flags: QualityFlag[];
  items: LabItem[];
  learnables: LabLearnable[];
  /** M1：老師推薦（3–10 項才能發布） */
  recommendations: Recommendation[];
  review: LabReview | null;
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
  rawOutput: ExpressionUpgradeOutput = MOCK_EXPRESSION_OUTPUT,
  essay: MockEssay = MOCK_ESSAY,
): LabState {
  const v = validateExpressionUpgrade(rawOutput, essay.content);
  if (!isExprOk(v)) throw new LabError(`AI 輸出沒有通過驗證：${v.issues[0]?.detail ?? ""}`);
  // M1.1：被退回的單一項目已經移除，用整理後的版本建立草稿
  const output = v.value;
  const flagsFor = (itemIdx: number, variantIdx: number) =>
    v.flags.filter((f) => f.path.startsWith(`items[${itemIdx}].variants[${variantIdx}]`));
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
        prompt_version: "expr-v2-（原型：虛構輸出）",
        schema_version: output.schema_version,
        input_hash: "（原型）",
        generated_at: "2026-12-26T10:00:00+08:00",
        attempts: 1,
      },
      notes_for_teacher_zh: output.notes_for_teacher_zh,
      quality_flags: v.flags,
      recommendations: [],
      review: null,
      items: output.items.map((it, i) => ({
        id: `item-${it.item_ref}`,
        item_ref: it.item_ref,
        source_quote: it.source_quote,
        why_selected_zh: it.why_selected_zh,
        is_deleted: false,
        variants: it.variants.map((x, j) => {
          const flags = flagsFor(i, j);
          return {
            id: `var-${x.variant_ref}`,
            ...x,
            origin: "AI" as const,
            ai_snapshot: { ...x },
            is_selected: false,
            is_deleted: false,
            edited_at: null,
            flags,
            fact_check_required: flags.some((f) => f.blocks_publish),
            fact_check_cleared_note: null,
          };
        }),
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
      flags: [],
      fact_check_required: false,
      fact_check_cleared_note: null,
    };
    const err = variantConsistencyError(v);
    if (err) throw new LabError(err);
    return { ...it, variants: [...it.variants, v] };
  });
  return { ...state, set: { ...state.set, items } };
}

function factCheckPending(v: LabVariant): boolean {
  return v.fact_check_required && !v.fact_check_cleared_note;
}

/** 取消挑選或刪除時，連同推薦一起拿掉（學生不能看到「推薦了但沒挑選」的項目） */
function dropRecommendation(state: LabState, targetType: RecommendationTarget, targetId: string): LabState {
  const recommendations = state.set.recommendations.filter((r) => !(r.target_type === targetType && r.target_id === targetId));
  return recommendations.length === state.set.recommendations.length ? state : { ...state, set: { ...state.set, recommendations } };
}

/** 這則 AI 改寫的內容有沒有被老師改過（與 AI 原始版本逐欄比對）。
 *  不看 edited_at：挑選、刪除也會更新 edited_at，但那不是「修改內容」。 */
const EDITABLE_FIELDS = ["rewrite_en", "translation_zh", "teaching_point_zh", "upgrade_type", "level", "usage_context_zh",
  "preserves_meaning", "extends_idea", "meaning_change_note_zh"] as const;
export function isTeacherEdited(v: Pick<LabVariant, "origin" | "ai_snapshot" | (typeof EDITABLE_FIELDS)[number]>): boolean {
  if (v.origin !== "AI" || !v.ai_snapshot) return false;
  return EDITABLE_FIELDS.some((f) => (v[f] ?? null) !== (v.ai_snapshot![f] ?? null));
}

export function markVariant(state: LabState, variantId: string, selected: boolean, deleted = false): LabState {
  assertDraft(state);
  const next = mapVariant(state, variantId, (v) => {
    if (selected && !deleted && factCheckPending(v)) {
      throw new LabError("這一則有原文沒有的人名、地名或機構，請先確認或修改後再挑選");
    }
    return { ...v, is_selected: selected && !deleted, is_deleted: deleted, edited_at: nowIso() };
  });
  return selected && !deleted ? next : dropRecommendation(next, "VARIANT", variantId);
}

export function markLearnable(state: LabState, learnableId: string, selected: boolean, deleted = false): LabState {
  assertDraft(state);
  const next = {
    ...state,
    set: {
      ...state.set,
      learnables: state.set.learnables.map((l) =>
        l.id === learnableId ? { ...l, is_selected: selected && !deleted, is_deleted: deleted } : l),
    },
  };
  return selected && !deleted ? next : dropRecommendation(next, "LEARNABLE", learnableId);
}

/** 老師確認擋發布的旗標（例如確認某個地名確實出自學生的意思）。必須寫理由 */
export function clearFactCheck(state: LabState, variantId: string, note: string): LabState {
  assertDraft(state);
  if (!note.trim()) throw new LabError("請寫下確認的理由");
  return mapVariant(state, variantId, (v) => ({ ...v, fact_check_cleared_note: note.trim(), edited_at: nowIso() }));
}

// ─────────────────────────────────────────────────────────────
// M1：教師推薦
// ─────────────────────────────────────────────────────────────

function findVariant(state: LabState, variantId: string): { item: LabItem; variant: LabVariant } | null {
  for (const item of state.set.items) {
    const variant = item.variants.find((v) => v.id === variantId);
    if (variant) return { item, variant };
  }
  return null;
}

function sourceOfLearnable(state: LabState, l: LabLearnable): { item: LabItem; variant: LabVariant } | null {
  for (const item of state.set.items) {
    const variant = item.variants.find((v) => l.source_variant_refs.includes(v.variant_ref) && !v.is_deleted);
    if (variant) return { item, variant };
  }
  return null;
}

/** 推薦一項（同時自動挑選）。已經推薦過就只改優先順序 */
export function recommend(state: LabState, targetType: RecommendationTarget, targetId: string, priority: RecommendationPriority = "RECOMMENDED"): LabState {
  assertDraft(state);
  const existing = state.set.recommendations.find((r) => r.target_type === targetType && r.target_id === targetId);
  if (existing) return setRecommendationPriority(state, existing.id, priority);
  if (state.set.recommendations.length >= RECOMMENDATION_COUNT.max) {
    throw new LabError(`最多推薦 ${RECOMMENDATION_COUNT.max} 項`);
  }
  let explanation = "";
  let examples: RecommendationExample[] = [];
  let next: LabState;
  if (targetType === "VARIANT") {
    const f = findVariant(state, targetId);
    if (!f || f.variant.is_deleted || f.item.is_deleted) throw new LabError("找不到這則改寫");
    explanation = f.variant.teaching_point_zh;
    next = markVariant(state, targetId, true);
  } else {
    const l = state.set.learnables.find((x) => x.id === targetId);
    if (!l || l.is_deleted) throw new LabError("找不到這個學習單位");
    explanation = l.pattern_explanation_zh;
    examples = l.transfer_examples.map((e) => ({ example_en: e.example_en, translation_zh: e.translation_zh }));
    next = markLearnable(state, targetId, true);
  }
  const position = Math.max(-1, ...next.set.recommendations.map((r) => r.position)) + 1;
  const rec: Recommendation = {
    id: `rec-${targetType}-${targetId}`,
    target_type: targetType,
    target_id: targetId,
    priority,
    position,
    explanation_zh: explanation,
    examples,
    edited: false,
  };
  return { ...next, set: { ...next.set, recommendations: [...next.set.recommendations, rec] } };
}

export function unrecommend(state: LabState, recId: string): LabState {
  assertDraft(state);
  return { ...state, set: { ...state.set, recommendations: state.set.recommendations.filter((r) => r.id !== recId) } };
}

export function setRecommendationPriority(state: LabState, recId: string, priority: RecommendationPriority): LabState {
  assertDraft(state);
  return {
    ...state,
    set: { ...state.set, recommendations: state.set.recommendations.map((r) => (r.id === recId ? { ...r, priority } : r)) },
  };
}

export function updateRecommendation(state: LabState, recId: string, patch: { explanation_zh?: string; examples?: RecommendationExample[] }): LabState {
  assertDraft(state);
  let found = false;
  const recommendations = state.set.recommendations.map((r) => {
    if (r.id !== recId) return r;
    found = true;
    const next = { ...r, ...patch, edited: true };
    const err = recommendationEditError(next);
    if (err) throw new LabError(err);
    return next;
  });
  if (!found) throw new LabError("找不到這個推薦項目");
  return { ...state, set: { ...state.set, recommendations } };
}

/** 調整順序（-1 往前、+1 往後） */
export function moveRecommendation(state: LabState, recId: string, dir: -1 | 1): LabState {
  assertDraft(state);
  const list = [...state.set.recommendations].sort((a, b) => a.position - b.position);
  const i = list.findIndex((r) => r.id === recId);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return state;
  [list[i], list[j]] = [list[j], list[i]];
  return { ...state, set: { ...state.set, recommendations: list.map((r, k) => ({ ...r, position: k })) } };
}

/** 學習清單（老師預覽與學生端共用同一個函式，確保看到的一樣） */
export function learningList(state: LabState): LearningListEntry[] {
  return sortRecommendations(state.set.recommendations).flatMap((r): LearningListEntry[] => {
    if (r.target_type === "VARIANT") {
      const f = findVariant(state, r.target_id);
      if (!f) return [];
      return [{
        recommendation_id: r.id, target_type: r.target_type, target_id: r.target_id, priority: r.priority,
        headline_en: f.variant.rewrite_en, meaning_zh: f.variant.translation_zh, explanation_zh: r.explanation_zh,
        examples: r.examples, source_quote: f.item.source_quote, upgraded_sentence_en: f.variant.rewrite_en, usage_constraints: [],
      }];
    }
    const l = state.set.learnables.find((x) => x.id === r.target_id);
    if (!l) return [];
    const src = sourceOfLearnable(state, l);
    return [{
      recommendation_id: r.id, target_type: r.target_type, target_id: r.target_id, priority: r.priority,
      headline_en: l.reusable_pattern || l.text_en, meaning_zh: l.meaning_zh, explanation_zh: r.explanation_zh,
      examples: r.examples, source_quote: src?.item.source_quote ?? "", upgraded_sentence_en: src?.variant.rewrite_en ?? null,
      usage_constraints: l.usage_constraints,
    }];
  });
}

export function recommendationFor(set: LabSet, targetType: RecommendationTarget, targetId: string): Recommendation | null {
  return set.recommendations.find((r) => r.target_type === targetType && r.target_id === targetId) ?? null;
}

/** 一鍵挑選：每一處挑 AI 標的第一個 B1/B2 版本，以及所有學習單位（老師之後再微調） */
export function selectRecommended(state: LabState): LabState {
  assertDraft(state);
  // 需要老師確認事實的版本不會被一鍵挑選
  return {
    ...state,
    set: {
      ...state.set,
      items: state.set.items.map((it) => {
        const pick = it.variants.find((v) => !v.is_deleted && !factCheckPending(v) && (v.level === "B1" || v.level === "B2"));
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
  const recErr = recommendationPublishError(state.set.recommendations);
  if (recErr) throw new LabError(recErr);
  const pending = state.set.items.flatMap((it) => it.variants).filter((v) => v.is_selected && !v.is_deleted && factCheckPending(v));
  if (pending.length > 0) throw new LabError(`還有 ${pending.length} 則需要老師確認的內容（原文沒有的人名、地名或機構）`);
  return { ...state, set: { ...state.set, status: "PUBLISHED", published_at: nowIso(), teacher_note: teacherNote?.trim() || null } };
}

export function unpublish(state: LabState): LabState {
  if (state.set.status !== "PUBLISHED") throw new LabError("這份教材目前不是已發布狀態");
  return { ...state, set: { ...state.set, status: "DRAFT", published_at: null } };
}

/** 學生看到的版本（等同 writing_expression_student_get） */
export type StudentVariant = Omit<LabVariant, "ai_snapshot" | "flags" | "fact_check_required" | "fact_check_cleared_note"> & {
  recommendation_priority: RecommendationPriority | null;
};

export interface StudentView {
  essay: Pick<MockEssay, "title" | "content">;
  teacher_note: string | null;
  /** M1：老師推薦的學習清單（必學在前） */
  learning_list: LearningListEntry[];
  items: Array<Omit<LabItem, "variants"> & { variants: StudentVariant[] }>;
  learnables: Array<LabLearnable & { recommendation_priority: RecommendationPriority | null }>;
}

export function studentView(state: LabState): StudentView | null {
  if (state.set.status !== "PUBLISHED") return null;
  const items = state.set.items
    .filter((it) => !it.is_deleted)
    .map((it) => ({
      ...it,
      variants: it.variants
        .filter((v) => v.is_selected && !v.is_deleted)
        // 學生端拿不到：AI 原樣、品質旗標、事實確認紀錄
        .map(({ ai_snapshot: _a, flags: _f, fact_check_required: _r, fact_check_cleared_note: _n, ...rest }) => ({
          ...rest,
          recommendation_priority: recommendationFor(state.set, "VARIANT", rest.id)?.priority ?? null,
        })),
    }))
    .filter((it) => it.variants.length > 0);
  return {
    essay: { title: state.set.essay.title, content: state.set.essay.content },
    teacher_note: state.set.teacher_note,
    learning_list: learningList(state),
    items,
    learnables: state.set.learnables
      .filter((l) => l.is_selected && !l.is_deleted)
      .map((l) => ({ ...l, recommendation_priority: recommendationFor(state.set, "LEARNABLE", l.id)?.priority ?? null })),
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
    snapshot = {
      kind: l.kind, text_en: l.text_en, meaning_zh: l.meaning_zh, reusable_pattern: l.reusable_pattern,
      pattern_explanation_zh: l.pattern_explanation_zh, usage_constraints: l.usage_constraints,
      transfer_examples: l.transfer_examples, learnable_ref: l.learnable_ref, source_variant_refs: l.source_variant_refs,
    };
  }
  // 老師推薦的項目：一併凍結老師版的說明與例句，筆記裡也看得到「老師推薦／必學」
  const rec = recommendationFor(state.set, targetType, targetId);
  if (rec) {
    snapshot.teacher_recommendation = { priority: rec.priority, explanation_zh: rec.explanation_zh, examples: rec.examples };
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
  const recKeys = new Set(state.set.recommendations.map((r) => `${r.target_type}:${r.target_id}`));
  return {
    ...counts,
    recommended: state.set.recommendations.length,
    recommendedSaved: state.bank.filter((b) => recKeys.has(`${b.target_type}:${b.target_id}`)).length,
    saved: state.bank.length,
    practiced: state.bank.filter((b) => b.events.some((e) => e.event_type === "PRACTICED")).length,
    byStatus: state.bank.reduce<Record<string, number>>((acc, b) => ({ ...acc, [b.status]: (acc[b.status] ?? 0) + 1 }), {}),
  };
}

/** 載入選配 AI Reviewer 的結果（原型：虛構的審查結果；正式版由老師按鈕觸發 API） */
export function attachReview(state: LabState, review: LabReview): LabState {
  return { ...state, set: { ...state.set, review } };
}
