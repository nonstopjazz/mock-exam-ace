/**
 * 寫作教練 —— 本機驗收預覽（可以實際操作）
 *
 *   npm run coach:preview          # 開 http://127.0.0.1:5313
 *
 * 資料：scripts/writing-coach-local-acceptance.ts 從本機臨時 PostgreSQL 匯出的真實 RPC 輸出
 *       （保留組 15 篇虛構作文、老師還沒動過的草稿狀態）。
 * 畫面：與正式頁面同一套元件（TeacherExpressionReview／StudentExpressionView／ExpressionBankPanel）。
 * 操作：在瀏覽器裡用 expressionLabStore 執行（規則與資料庫 RPC 相同；資料庫本身的權限與流程
 *       已由本機驗收腳本以真正的 RPC 測過）。狀態只存在這個瀏覽器，按「重設」回到草稿。
 *
 * 🛑 不連任何 Supabase 專案、不呼叫 AI、不傳送 LINE。全部是虛構作文與虛構帳號。
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { ChevronRight, GraduationCap, Lock, LogIn, PenLine, RotateCcw } from "lucide-react";
import "@/index.css";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { TeacherExpressionReview, type TeacherActions } from "@/components/ai-teaching/expression/TeacherExpressionReview";
import { StudentExpressionView } from "@/components/ai-teaching/expression/StudentExpressionView";
import { ExpressionBankPanel } from "@/components/ai-teaching/expression/ExpressionBankPanel";
import { labStateFromSetJson, type SetJson } from "@/lib/ai-teaching/writingCoachMapping";
import {
  addTeacherVariant, clearFactCheck, markLearnable, markVariant, moveRecommendation, practiceBankItem, publish, recommend,
  saveToBank, setRecommendationPriority, studentView, unpublish, unrecommend, updateRecommendation, updateVariant, type LabState,
} from "@/lib/ai-teaching/expressionLabStore";
import SETS from "./data/sets.json";
import META from "./data/meta.json";

type Role = "teacher" | "studentA" | "studentB" | "anon";
type SetRow = SetJson & { owner: string };
const STORAGE_KEY = "gsat.writingCoach.acceptance.v1";
const OWNER_LABEL: Record<string, string> = {
  [META.users.studentA]: "學生 A", [META.users.studentB]: "學生 B", [META.users.studentC]: "學生 C",
};

function initial(): Record<string, LabState> {
  return Object.fromEntries((SETS as unknown as SetRow[]).map((s) => [s.set_id, labStateFromSetJson(s)]));
}
function load(): Record<string, LabState> {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw) as Record<string, LabState>;
  } catch { /* 私密模式：用初始資料 */ }
  return initial();
}
const ownerOf = new Map((SETS as unknown as SetRow[]).map((s) => [s.set_id, s.owner]));

function App() {
  const [states, setStates] = useState<Record<string, LabState>>(load);
  const [role, setRole] = useState<Role>("teacher");
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => { try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(states)); } catch { /* 存不了就算了 */ } }, [states]);

  /** 動作同步計算，LabError 直接丟給元件的 guard 轉成 toast */
  const apply = useCallback((setId: string, fn: (s: LabState) => LabState) => {
    const next = fn(states[setId]);
    setStates((all) => ({ ...all, [setId]: next }));
  }, [states]);

  const switchRole = (r: string) => { setRole(r as Role); setOpen(null); };
  const reset = () => { setStates(initial()); setOpen(null); };

  return (
    <div className="min-h-screen bg-background">
      <div className="container mx-auto px-4 py-8">
        <div className="mb-6 flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-3">
            <div className="shrink-0 rounded-lg bg-primary/10 p-2 md:p-3">
              <PenLine className="h-6 w-6 text-primary md:h-8 md:w-8" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-2xl font-bold text-foreground md:text-4xl">寫作教練・本機驗收</h1>
              <p className="hidden text-sm text-muted-foreground sm:block md:text-base">切換身分，實際操作老師審核與學生學習</p>
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={reset} className="shrink-0">
            <RotateCcw className="h-4 w-4 sm:mr-2" /><span className="hidden sm:inline">重設回草稿</span>
          </Button>
        </div>

        <Alert className="mb-6 border-warning/30 bg-warning/10">
          <AlertDescription className="text-sm">
            本機驗收：15 篇虛構作文與已保存的 AI 輸出（從本機臨時資料庫匯出）。不連正式網站、不呼叫 AI、不傳送 LINE。
            操作只存在這個瀏覽器。
          </AlertDescription>
        </Alert>

        <Tabs value={role} onValueChange={switchRole}>
          <TabsList className="mb-6 grid h-auto w-full grid-cols-2 md:inline-flex md:w-auto">
            <TabsTrigger value="teacher">老師（管理員）</TabsTrigger>
            <TabsTrigger value="studentA">學生 A（已授權）</TabsTrigger>
            <TabsTrigger value="studentB">學生 B（未授權）</TabsTrigger>
            <TabsTrigger value="anon">未登入</TabsTrigger>
          </TabsList>
          <TabsContent value="teacher">
            {open ? <TeacherDetail state={states[open]} apply={(fn) => apply(open, fn)} back={() => setOpen(null)} />
              : <TeacherList states={states} onOpen={setOpen} />}
          </TabsContent>
          <TabsContent value="studentA">
            <StudentA states={states} setStates={setStates} apply={apply} open={open} setOpen={setOpen} />
          </TabsContent>
          <TabsContent value="studentB">
            <Denied icon={Lock} title="寫作教練還沒有對你開放，請聯絡老師。"
              note="學生 B 自己也有 2 篇已發布的教材，但沒有被授權。" db={META.denial_messages.studentB} />
          </TabsContent>
          <TabsContent value="anon">
            <Denied icon={LogIn} title="請先登入" note="未登入時頁面會導向登入頁。" db={META.denial_messages.anon} />
          </TabsContent>
        </Tabs>
      </div>
      <Toaster />
    </div>
  );
}

function statusBadge(s: LabState["set"]["status"]) {
  return s === "PUBLISHED"
    ? <Badge variant="outline" className="border-success/20 bg-success/10 text-success">已發布</Badge>
    : <Badge variant="outline" className="border-warning/20 bg-warning/10 text-warning">草稿</Badge>;
}

function TeacherList({ states, onOpen }: { states: Record<string, LabState>; onOpen: (id: string) => void }) {
  const rows = Object.values(states);
  const published = rows.filter((s) => s.set.status === "PUBLISHED").length;
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">共 {rows.length} 份教材，已發布 {published} 份。點一篇開始審核：挑選、推薦 3–10 項、產生 LINE 草稿、發布。</p>
      <Card className="divide-y divide-border">
        {rows.map((s) => {
          const needReview = s.set.items.reduce((n, it) => n + it.variants.filter((v) => v.flags.length > 0).length, 0);
          return (
            <button key={s.set.set_id} type="button" onClick={() => onOpen(s.set.set_id)}
              className="flex w-full items-center gap-3 p-4 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:p-6">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="truncate font-semibold text-foreground">{s.set.essay.title}</p>
                  {statusBadge(s.set.status)}
                  {needReview > 0 && <Badge variant="outline" className="border-primary/20 bg-primary/10 text-primary">{needReview} 則請老師確認</Badge>}
                </div>
                <p className="mt-1 text-sm text-muted-foreground">
                  {OWNER_LABEL[ownerOf.get(s.set.set_id) ?? ""] ?? "學生"} · {s.set.items.length} 處 · 推薦 {s.set.recommendations.length} 項
                </p>
              </div>
              <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" />
            </button>
          );
        })}
      </Card>
    </div>
  );
}

function TeacherDetail({ state, apply, back }: { state: LabState; apply: (fn: (s: LabState) => LabState) => void; back: () => void }) {
  const actions: TeacherActions = {
    updateVariant: (id, patch) => apply((s) => updateVariant(s, id, patch)),
    addVariant: (itemId, f) => apply((s) => addTeacherVariant(s, itemId, f)),
    markVariant: (id, sel, del) => apply((s) => markVariant(s, id, sel, del)),
    markLearnable: (id, sel, del) => apply((s) => markLearnable(s, id, sel, del)),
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
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="link" className="h-auto p-0" onClick={back}>← 回到教材清單</Button>
        <span className="text-sm text-muted-foreground">· {OWNER_LABEL[ownerOf.get(state.set.set_id) ?? ""]}</span>
      </div>
      <h2 className="text-lg font-semibold text-foreground">{state.set.essay.title}</h2>
      <TeacherExpressionReview key={state.set.set_id} state={state} actions={actions} />
    </div>
  );
}

function StudentA({ states, setStates, apply, open, setOpen }: {
  states: Record<string, LabState>;
  setStates: React.Dispatch<React.SetStateAction<Record<string, LabState>>>;
  apply: (setId: string, fn: (s: LabState) => LabState) => void;
  open: string | null; setOpen: (id: string | null) => void;
}) {
  const mine = Object.values(states).filter((s) => ownerOf.get(s.set.set_id) === META.users.studentA);
  const published = mine.filter((s) => s.set.status === "PUBLISHED");
  const bank = useMemo(() => mine.flatMap((s) => s.bank).sort((a, b) => b.saved_at.localeCompare(a.saved_at)), [mine]);

  if (open && states[open]?.set.status === "PUBLISHED") {
    const st = states[open];
    return (
      <div className="space-y-4">
        <Button variant="link" className="h-auto p-0" onClick={() => setOpen(null)}>← 回到寫作教練</Button>
        <h2 className="text-lg font-semibold text-foreground">{st.set.essay.title}</h2>
        <StudentExpressionView view={studentView(st)} bank={bank} actions={{
          save: (type, id, note) => {
            const r = saveToBank(st, type, id, note ?? null);
            setStates((all) => ({ ...all, [open]: r.state }));
            return { alreadySaved: r.alreadySaved };
          },
        }} />
      </div>
    );
  }
  return (
    <Tabs defaultValue="sets">
      <TabsList className="mb-6 grid h-auto w-full grid-cols-2 md:inline-flex md:w-auto">
        <TabsTrigger value="sets">老師發布的教材</TabsTrigger>
        <TabsTrigger value="bank">我的寫作筆記{bank.length > 0 ? `（${bank.length}）` : ""}</TabsTrigger>
      </TabsList>
      <TabsContent value="sets">
        {published.length === 0 ? (
          <Card className="p-6">
            <div className="py-12 text-center text-muted-foreground">
              <GraduationCap className="mx-auto mb-3 h-12 w-12 text-muted-foreground" />
              <p>老師還沒有發布寫作教材</p>
              <p className="mt-2 text-sm">先切到「老師」發布學生 A 的一篇作文（學生 A 有 {mine.length} 篇），再回來這裡。</p>
            </div>
          </Card>
        ) : (
          <Card className="divide-y divide-border">
            {published.map((s) => (
              <button key={s.set.set_id} type="button" onClick={() => setOpen(s.set.set_id)}
                className="flex w-full items-center gap-3 p-4 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:p-6">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold text-foreground">{s.set.essay.title}</p>
                  <p className="mt-1 text-sm text-muted-foreground">老師推薦 {s.set.recommendations.length} 項</p>
                </div>
                <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" />
              </button>
            ))}
          </Card>
        )}
      </TabsContent>
      <TabsContent value="bank">
        <ExpressionBankPanel bank={bank} onPractice={(id) => {
          const owner = mine.find((s) => s.bank.some((b) => b.id === id));
          if (owner) apply(owner.set.set_id, (s) => practiceBankItem(s, id));
        }} />
      </TabsContent>
    </Tabs>
  );
}

function Denied({ icon: Icon, title, note, db }: { icon: typeof Lock; title: string; note: string; db: string }) {
  return (
    <Card className="p-6">
      <div className="py-12 text-center">
        <Icon className="mx-auto mb-4 h-12 w-12 text-muted-foreground" />
        <p className="font-semibold text-foreground">{title}</p>
        <p className="mt-2 text-sm text-muted-foreground">{note}</p>
        <div className="mx-auto mt-6 max-w-xl rounded-lg border border-border bg-muted/40 p-4 text-left text-sm">
          <p className="font-semibold text-foreground">本機資料庫實測：即使繞過畫面直接呼叫 API</p>
          <p className="mt-1 break-words font-mono text-xs text-muted-foreground">{db}</p>
        </div>
      </div>
    </Card>
  );
}

createRoot(document.getElementById("root")!).render(<TooltipProvider><App /></TooltipProvider>);
