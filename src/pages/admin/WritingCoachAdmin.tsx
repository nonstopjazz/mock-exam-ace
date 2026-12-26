import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ChevronRight, Loader2, PenLine, RefreshCw } from "lucide-react";
import { Layout } from "@/components/layout/Layout";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { TeacherExpressionReview, type TeacherActions } from "@/components/ai-teaching/expression/TeacherExpressionReview";
import { labStateFromSetJson, writingCoachApi, type AdminSetSummary } from "@/lib/ai-teaching/writingCoachApi";
import type { LabState } from "@/lib/ai-teaching/expressionLabStore";

/**
 * /admin/writing-coach            教材清單
 * /admin/writing-coach/:essayId   審核 → 推薦 → 發布（與原型同一套元件，資料來自 RPC）
 *
 * 🛑 路由只在 VITE_FEATURE_WRITING_COACH=on 時存在（FeatureGate），並且要管理員（RequireAdmin）。
 * 🛑 與 /admin/writing（既有作文批改）完全分開：不讀、不寫既有批改的資料。
 * 🛑 這個頁面不呼叫 AI。教材由 scripts/writing-coach-staging.ts 產生（只允許 staging）。
 */
export default function WritingCoachAdmin() {
  const { essayId } = useParams();
  return essayId ? <Detail essayId={essayId} /> : <List />;
}

function List() {
  const [rows, setRows] = useState<AdminSetSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    setError(null);
    writingCoachApi.adminList().then(setRows, (e: Error) => setError(e.message));
  }, []);
  useEffect(load, [load]);

  return (
    <Layout>
      <div className="min-h-screen bg-background">
        <div className="container mx-auto px-4 py-8">
          <AdminPageHeader
            icon={PenLine}
            title="寫作教練"
            subtitle="審核 AI 產生的進階表達，挑出值得學生帶走的內容"
            trail={[]}
            action={<Button variant="outline" size="sm" onClick={load}><RefreshCw className="h-4 w-4 sm:mr-2" /><span className="hidden sm:inline">重新整理</span></Button>}
          />
          {error ? (
            <Alert variant="destructive"><AlertDescription>讀取失敗：{error}</AlertDescription></Alert>
          ) : rows === null ? (
            <Card className="p-6"><div className="flex justify-center py-12"><Loader2 className="h-12 w-12 animate-spin text-primary" /></div></Card>
          ) : rows.length === 0 ? (
            <Card className="p-6">
              <div className="py-12 text-center text-muted-foreground">
                <p>還沒有任何教材</p>
                <p className="mt-2 text-sm">在 staging 用 scripts/writing-coach-staging.ts 產生一份（見 M1_STAGING_RUNBOOK.md）。</p>
              </div>
            </Card>
          ) : (
            <Card className="divide-y divide-border">
              {rows.map((r) => (
                <Link key={r.set_id} to={`/admin/writing-coach/${r.essay_id}`}
                  className="flex items-center gap-3 p-4 transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:p-6">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate font-semibold text-foreground">{r.essay_title}</p>
                      <Badge variant="outline" className={r.status === "PUBLISHED" ? "border-success/20 bg-success/10 text-success" : "border-warning/20 bg-warning/10 text-warning"}>
                        {r.status === "PUBLISHED" ? "已發布" : "草稿"}
                      </Badge>
                      {r.pending_fact_checks > 0 && (
                        <Badge variant="outline" className="border-destructive/20 bg-destructive/10 text-destructive">{r.pending_fact_checks} 則待確認</Badge>
                      )}
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground">
                      學生 {r.student_id.slice(0, 8)} · 推薦 {r.recommendations} 項 · {new Date(r.created_at).toLocaleString("zh-TW")}
                    </p>
                  </div>
                  <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" />
                </Link>
              ))}
            </Card>
          )}
        </div>
      </div>
    </Layout>
  );
}

function Detail({ essayId }: { essayId: string }) {
  const [state, setState] = useState<LabState | null>(null);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const j = await writingCoachApi.adminGet(essayId);
      if (!j) { setMissing(true); return; }
      setState(labStateFromSetJson(j));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [essayId]);
  useEffect(() => { void load(); }, [load]);

  /** 每個動作：呼叫 RPC → 成功後重新讀一次（以資料庫為準，不在前端猜結果） */
  const run = useCallback((p: Promise<unknown>) => p.then(load), [load]);
  const setId = state?.set.set_id ?? "";
  const actions: TeacherActions = {
    updateVariant: (id, patch) => run(writingCoachApi.updateVariant(id, patch)),
    addVariant: (itemId, f) => run(writingCoachApi.addVariant(itemId, f)),
    markVariant: (id, sel, del) => run(writingCoachApi.mark("VARIANT", id, sel, del)),
    markLearnable: (id, sel, del) => run(writingCoachApi.mark("LEARNABLE", id, sel, del)),
    publish: (note) => run(writingCoachApi.publish(setId, note)),
    unpublish: () => run(writingCoachApi.unpublish(setId)),
    recommend: (type, id, p) => run(writingCoachApi.recommend(type, id, p)),
    recommendation: {
      setPriority: (id, p) => run(writingCoachApi.updateRecommendation(id, { priority: p })),
      unrecommend: (id) => run(writingCoachApi.unrecommend(id)),
      move: (id, dir) => run(writingCoachApi.moveRecommendation(id, dir)),
      update: (id, patch) => run(writingCoachApi.updateRecommendation(id, patch)),
    },
    clearFactCheck: (id, note) => run(writingCoachApi.clearFactCheck(id, note)),
  };

  return (
    <Layout>
      <div className="min-h-screen bg-background">
        <div className="container mx-auto px-4 py-8">
          <AdminPageHeader
            icon={PenLine}
            title="寫作教練"
            subtitle={state?.set.essay.title}
            trail={[{ label: "寫作教練", to: "/admin/writing-coach" }]}
          />
          {error ? (
            <Alert variant="destructive"><AlertDescription>讀取失敗：{error}</AlertDescription></Alert>
          ) : missing ? (
            <Card className="p-6">
              <div className="py-12 text-center text-muted-foreground">
                <p>這篇作文還沒有寫作教練教材</p>
                <p className="mt-2 text-sm"><Link to="/admin/writing-coach" className="text-primary hover:underline">回到教材清單</Link></p>
              </div>
            </Card>
          ) : !state ? (
            <Card className="p-6"><div className="flex justify-center py-12"><Loader2 className="h-12 w-12 animate-spin text-primary" /></div></Card>
          ) : (
            <TeacherExpressionReview key={state.set.set_id} state={state} actions={actions} />
          )}
        </div>
      </div>
    </Layout>
  );
}
