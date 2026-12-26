import { useCallback, useEffect, useState } from "react";
import { FlaskConical, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  addTeacherVariant, buildInitialState, markLearnable, markVariant, practiceBankItem, publish,
  saveToBank, selectRecommended, studentView, unpublish, updateVariant, type LabState,
  recommend, unrecommend, setRecommendationPriority, moveRecommendation, updateRecommendation, clearFactCheck,
} from "@/lib/ai-teaching/expressionLabStore";
import { MOCK_FOLLOWUP_ESSAY, MOCK_USAGE_JUDGEMENTS } from "@/lib/ai-teaching/mockExpressionData";
import { TeacherExpressionReview, type TeacherActions } from "@/components/ai-teaching/expression/TeacherExpressionReview";
import { StudentExpressionView } from "@/components/ai-teaching/expression/StudentExpressionView";
import { ExpressionBankPanel, UsageAnalysisPanel } from "@/components/ai-teaching/expression/ExpressionBankPanel";

/**
 * /admin/ai-teaching/expression-lab —— 作文進階表達法原型（M0 建立、M1 加上教師推薦）
 *
 * 🛑 原型：全部是虛構資料，狀態只存在這個瀏覽器（localStorage），
 *    不連資料庫、不呼叫 AI、不傳送任何訊息。
 *    資料層的行為比照 supabase/migrations/create_writing_expression_2_rpcs.sql，
 *    正式版只需把 expressionLabStore 換成 RPC 呼叫。
 */

const STORAGE_KEY = "gsat.expressionLab.v2";

function load(): LabState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw) as LabState;
  } catch {
    // 私密模式或被封鎖：直接用初始資料
  }
  return buildInitialState();
}

export default function ExpressionLab() {
  const [state, setState] = useState<LabState>(load);
  const [tab, setTab] = useState("teacher");

  useEffect(() => {
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch { /* 存不了就算了，原型 */ }
  }, [state]);

  /** 動作在 reducer 裡丟出的 LabError 要讓呼叫端（toast）接到，所以同步計算再 set */
  const apply = useCallback((fn: (s: LabState) => LabState) => {
    const next = fn(state);
    setState(next);
  }, [state]);

  const teacher: TeacherActions = {
    updateVariant: (id, patch) => apply((s) => updateVariant(s, id, patch)),
    addVariant: (itemId, fields) => apply((s) => addTeacherVariant(s, itemId, fields)),
    markVariant: (id, sel, del) => apply((s) => markVariant(s, id, sel, del)),
    markLearnable: (id, sel, del) => apply((s) => markLearnable(s, id, sel, del)),
    selectRecommended: () => apply(selectRecommended),
    publish: (note) => apply((s) => publish(s, note)),
    unpublish: () => apply(unpublish),
    recommend: (type, id, p) => apply((s) => recommend(s, type, id, p)),
    recommendation: {
      setPriority: (id, p) => apply((s) => setRecommendationPriority(s, id, p)),
      unrecommend: (id) => apply((s) => unrecommend(s, id)),
      move: (id, dir) => apply((s) => moveRecommendation(s, id, dir)),
      update: (id, patch) => apply((s) => updateRecommendation(s, id, patch)),
    },
    clearFactCheck: (id, note) => apply((s) => clearFactCheck(s, id, note)),
  };

  const view = studentView(state);
  const learnedLearnables = state.set.learnables.filter((l) => !l.is_deleted);

  return (
    <div className="min-h-screen bg-background">
      <div className="container mx-auto px-4 py-8">
        <div className="mb-6 flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-3">
            <div className="shrink-0 rounded-lg bg-primary/10 p-2 md:p-3">
              <FlaskConical className="h-6 w-6 text-primary md:h-8 md:w-8" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-2xl font-bold text-foreground md:text-4xl">作文進階表達法</h1>
              <p className="hidden text-sm text-muted-foreground sm:block md:text-base">把學生的作文變成他自己的寫作教材</p>
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={() => setState(buildInitialState())} className="shrink-0">
            <RotateCcw className="h-4 w-4 sm:mr-2" /><span className="hidden sm:inline">重設示範</span>
          </Button>
        </div>

        <Alert className="mb-6 border-warning/30 bg-warning/10">
          <AlertDescription className="text-sm">
            M1 原型：虛構作文與虛構的 AI 輸出，狀態只存在這個瀏覽器。不連資料庫、不呼叫 DeepSeek、不傳送 LINE。
          </AlertDescription>
        </Alert>

        <Tabs value={tab} onValueChange={setTab}>
          <TabsList className="mb-6 grid h-auto w-full grid-cols-2 md:inline-flex md:w-auto">
            <TabsTrigger value="teacher">老師審核</TabsTrigger>
            <TabsTrigger value="student">學生頁面</TabsTrigger>
            <TabsTrigger value="bank">表達筆記{state.bank.length > 0 ? `（${state.bank.length}）` : ""}</TabsTrigger>
            <TabsTrigger value="usage">新作文運用分析</TabsTrigger>
          </TabsList>
          <TabsContent value="teacher">
            <TeacherExpressionReview state={state} actions={teacher} />
          </TabsContent>
          <TabsContent value="student">
            <StudentExpressionView
              view={view}
              bank={state.bank}
              actions={{
                save: (type, id, note) => {
                  const r = saveToBank(state, type, id, note ?? null);
                  setState(r.state);
                  return { alreadySaved: r.alreadySaved };
                },
              }}
            />
          </TabsContent>
          <TabsContent value="bank">
            <ExpressionBankPanel bank={state.bank} onPractice={(id) => apply((s) => practiceBankItem(s, id))} />
          </TabsContent>
          <TabsContent value="usage">
            <UsageAnalysisPanel learnables={learnedLearnables} essay={MOCK_FOLLOWUP_ESSAY} judgements={MOCK_USAGE_JUDGEMENTS} />
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
