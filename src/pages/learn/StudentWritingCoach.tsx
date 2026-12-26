import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ChevronRight, GraduationCap, Loader2, NotebookPen } from "lucide-react";
import { Layout } from "@/components/layout/Layout";
import { Card } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { StudentExpressionView } from "@/components/ai-teaching/expression/StudentExpressionView";
import { ExpressionBankPanel } from "@/components/ai-teaching/expression/ExpressionBankPanel";
import { labStateFromSetJson, writingCoachApi, type StudentSetSummary } from "@/lib/ai-teaching/writingCoachApi";
import { studentView, type LabBankItem, type StudentView } from "@/lib/ai-teaching/expressionLabStore";

/**
 * /learn/student/writing-coach            我的寫作教練（老師發布的教材＋寫作筆記）
 * /learn/student/writing-coach/:essayId   一篇作文的學習清單與升級寫法
 *
 * 🛑 三道閘：FeatureGate（VITE_FEATURE_WRITING_COACH）→ StudentFeatureGate（learn_feature_access）
 *    → 每一支學生端 RPC 在資料庫裡再檢查一次。學生只拿得到自己作文、已發布、老師挑選的內容。
 */
export default function StudentWritingCoach() {
  const { essayId } = useParams();
  return (
    <Layout>
      <div className="min-h-screen bg-background">
        <div className="container mx-auto px-4 py-8">
          <div className="mb-8 flex items-center gap-3">
            <div className="shrink-0 rounded-lg bg-primary/10 p-2 md:p-3">
              <GraduationCap className="h-6 w-6 text-primary md:h-8 md:w-8" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-2xl font-bold text-foreground md:text-4xl">寫作教練</h1>
              <p className="hidden text-sm text-muted-foreground sm:block md:text-base">從自己的作文學到能帶走的英文表達</p>
            </div>
          </div>
          {essayId ? <EssayCoach essayId={essayId} /> : <Home />}
        </div>
      </div>
    </Layout>
  );
}

function Loading() {
  return <Card className="p-6"><div className="flex justify-center py-12"><Loader2 className="h-12 w-12 animate-spin text-primary" /></div></Card>;
}

function useBank() {
  const [bank, setBank] = useState<LabBankItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    try {
      const rows = await writingCoachApi.studentBank();
      setBank(labStateFromSetJson(EMPTY_SET, rows).bank);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => { void reload(); }, [reload]);
  return { bank, error, reload };
}

/** 只用來把筆記 JSON 轉成 LabBankItem（labStateFromSetJson 需要一份教材） */
const EMPTY_SET = {
  set_id: "", essay_id: "", status: "PUBLISHED" as const, published_at: null, teacher_note: null, essay: null,
  provenance: null, quality_flags: null, notes_for_teacher_zh: null, items: [], learnables: [], recommendations: [], review: null,
};

function Home() {
  const [sets, setSets] = useState<StudentSetSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { bank, error: bankError } = useBank();
  useEffect(() => { writingCoachApi.studentList().then(setSets, (e: Error) => setError(e.message)); }, []);

  return (
    <Tabs defaultValue="sets">
      <TabsList className="mb-6 grid h-auto w-full grid-cols-2 md:inline-flex md:w-auto">
        <TabsTrigger value="sets">老師發布的教材</TabsTrigger>
        <TabsTrigger value="bank">我的寫作筆記{bank && bank.length > 0 ? `（${bank.length}）` : ""}</TabsTrigger>
      </TabsList>
      <TabsContent value="sets">
        {error ? (
          <Alert variant="destructive"><AlertDescription>讀取失敗：{error}</AlertDescription></Alert>
        ) : sets === null ? <Loading /> : sets.length === 0 ? (
          <Card className="p-6">
            <div className="py-12 text-center text-muted-foreground">
              <p>老師還沒有發布寫作教材</p>
              <p className="mt-2 text-sm">交作文之後，老師會從你的作文挑出值得學的表達，發布後會出現在這裡。</p>
            </div>
          </Card>
        ) : (
          <Card className="divide-y divide-border">
            {sets.map((s) => (
              <Link key={s.essay_id} to={`/learn/student/writing-coach/${s.essay_id}`}
                className="flex items-center gap-3 p-4 transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:p-6">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold text-foreground">{s.essay_title}</p>
                  <p className="mt-1 text-sm text-muted-foreground">老師推薦 {s.recommendations} 項 · 發布於 {new Date(s.published_at).toLocaleDateString("zh-TW")}</p>
                </div>
                <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" />
              </Link>
            ))}
          </Card>
        )}
      </TabsContent>
      <TabsContent value="bank">
        {bankError ? <Alert variant="destructive"><AlertDescription>讀取失敗：{bankError}</AlertDescription></Alert>
          : bank === null ? <Loading /> : <ExpressionBankPanel bank={bank} />}
      </TabsContent>
    </Tabs>
  );
}

function EssayCoach({ essayId }: { essayId: string }) {
  const [view, setView] = useState<StudentView | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const { bank, reload } = useBank();

  useEffect(() => {
    writingCoachApi.studentGet(essayId).then(
      (j) => setView(j ? studentView(labStateFromSetJson(j)) : null),
      (e: Error) => setError(e.message),
    );
  }, [essayId]);

  if (error) return <Alert variant="destructive"><AlertDescription>讀取失敗：{error}</AlertDescription></Alert>;
  if (view === undefined || bank === null) return <Loading />;
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <Link to="/learn/student/writing-coach" className="text-sm text-primary hover:underline">← 回到寫作教練</Link>
        <Link to="/learn/student/writing-coach" className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <NotebookPen className="h-4 w-4" />我的寫作筆記
        </Link>
      </div>
      {view && <h2 className="text-lg font-semibold text-foreground">{view.essay.title}</h2>}
      <StudentExpressionView
        view={view}
        bank={bank}
        actions={{
          save: async (type, id, note) => {
            const r = await writingCoachApi.studentSave(type, id, note ?? null);
            await reload();
            return { alreadySaved: r.already_saved };
          },
        }}
      />
    </div>
  );
}
