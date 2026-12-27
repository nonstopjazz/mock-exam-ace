import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { isFeatureEnabled } from "@/config/features";
import { FEATURE_WRITING_COACH } from "@/config/gatedFeatures";
import { labStateFromSetJson, writingCoachApi, type StudentSetSummary } from "@/lib/ai-teaching/writingCoachApi";
import { studentView, type LabBankItem, type StudentView } from "@/lib/ai-teaching/expressionLabStore";

/**
 * 學生端寫作教練的資料 hook。畫面整合在既有的作文頁（進階表達法頁籤）與「我的作文」（我的寫作筆記頁籤）。
 *
 * 🛑 三道閘，順序固定：
 *   1. VITE_FEATURE_WRITING_COACH（整站開關）—— 沒開的網站（TOEIC、KIDS）【連 RPC 都不打】
 *   2. learn_feature_enabled('writing_coach')（這個學生有沒有被開放）—— 決定頁籤要不要出現
 *   3. 每一支 writing_expression_student_* RPC 在資料庫裡再檢查一次 —— 真正的把關
 */
export function useWritingCoachAccess() {
  const siteOn = isFeatureEnabled("writing_coach");
  const [enabled, setEnabled] = useState<boolean | null>(siteOn ? null : false);
  useEffect(() => {
    if (!siteOn) return;
    let alive = true;
    supabase.rpc("learn_feature_enabled", { p_feature: FEATURE_WRITING_COACH }).then(({ data, error }) => {
      if (alive) setEnabled(!error && data === true);
    });
    return () => { alive = false; };
  }, [siteOn]);
  return { enabled: enabled === true, loading: enabled === null };
}

/** 筆記 JSON → LabBankItem（labStateFromSetJson 需要一份教材，這裡給空的） */
const EMPTY_SET = {
  set_id: "", essay_id: "", status: "PUBLISHED" as const, published_at: null, teacher_note: null, essay: null,
  provenance: null, quality_flags: null, notes_for_teacher_zh: null, items: [], learnables: [], recommendations: [], review: null,
};

/** 我的寫作筆記（跨作文）。enabled=false 時不打 RPC。 */
export function useStudentBank(enabled: boolean) {
  const [bank, setBank] = useState<LabBankItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    if (!enabled) return;
    try {
      const rows = await writingCoachApi.studentBank();
      setBank(labStateFromSetJson(EMPTY_SET, rows).bank);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [enabled]);
  useEffect(() => { void reload(); }, [reload]);
  return { bank, error, reload };
}

/**
 * 一篇作文的已發布教材。沒有發布（或不是自己的作文）時 view 為 null —— RPC 不區分這兩者，不洩漏草稿是否存在。
 * undefined = 讀取中。
 */
export function useEssayExpression(essayId: string | undefined, enabled: boolean) {
  const [view, setView] = useState<StudentView | null | undefined>(undefined);
  const [publishedAt, setPublishedAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (!enabled || !essayId) return;
    try {
      const j = await writingCoachApi.studentGet(essayId);
      setView(j ? studentView(labStateFromSetJson(j)) : null);
      setPublishedAt(j?.published_at ?? null);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [essayId, enabled]);
  useEffect(() => { void load(); }, [load]);
  return { view, publishedAt, error, reload: load };
}

/** 有已發布教材的作文（「我的作文」卡片上的新教材提示用）。 */
export function useStudentCoachSets(enabled: boolean) {
  const [sets, setSets] = useState<StudentSetSummary[]>([]);
  useEffect(() => {
    if (!enabled) return;
    writingCoachApi.studentList().then(setSets, () => setSets([]));
  }, [enabled]);
  return sets;
}
