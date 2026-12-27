import { useCallback, useEffect, useState } from "react";
import { Link, Navigate, useParams, useSearchParams } from "react-router-dom";
import { ChevronRight, Gauge, Loader2, PenLine, RefreshCw } from "lucide-react";
import { Layout } from "@/components/layout/Layout";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { teacherCoachPath } from "@/lib/ai-teaching/writingCoachPaths";
import { writingCoachApi, type AdminSetSummary, type CoachUsage } from "@/lib/ai-teaching/writingCoachApi";

/**
 * /admin/writing-coach            全部教材的總覽＋DeepSeek 用量紀錄
 * /admin/writing-coach/:essayId   舊網址：轉到作文批改頁的「進階表達法」頁籤（產生、審核、推薦、發布都在那裡）
 *
 * 🛑 路由只在 VITE_FEATURE_WRITING_COACH=on 時存在（FeatureGate），並且要管理員（RequireAdmin）。
 * 🛑 與 /admin/writing（既有作文批改）完全分開：不讀、不寫既有批改的資料。
 * 🛑 這個頁面不呼叫 AI。產生教材在作文批改頁（/admin/writing/:essayId）的「產生進階表達」。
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
            subtitle="所有作文的進階表達教材與 DeepSeek 用量。審核與發布在每一篇作文的批改頁"
            trail={[]}
            action={<Button variant="outline" size="sm" onClick={load}><RefreshCw className="h-4 w-4 sm:mr-2" /><span className="hidden sm:inline">重新整理</span></Button>}
          />
          <UsageCard />
          {error ? (
            <Alert variant="destructive"><AlertDescription>讀取失敗：{error}</AlertDescription></Alert>
          ) : rows === null ? (
            <Card className="p-6"><div className="flex justify-center py-12"><Loader2 className="h-12 w-12 animate-spin text-primary" /></div></Card>
          ) : rows.length === 0 ? (
            <Card className="p-6">
              <div className="py-12 text-center text-muted-foreground">
                <p>還沒有任何教材</p>
                <p className="mt-2 text-sm">到<Link to="/admin/writing" className="text-primary hover:underline">作文收件匣</Link>打開一篇作文，按「產生進階表達」。</p>
              </div>
            </Card>
          ) : (
            <Card className="divide-y divide-border">
              {rows.map((r) => (
                <Link key={r.set_id} to={teacherCoachPath(r.essay_id, r.set_id)}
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

/**
 * 舊網址相容：審核已經整合進作文批改頁的「進階表達法」頁籤。
 * 保留 ?set=（指定版本），轉到 /admin/writing/:essayId?tab=expression&set=…
 */
function Detail({ essayId }: { essayId: string }) {
  const [params] = useSearchParams();
  return <Navigate to={teacherCoachPath(essayId, params.get("set"))} replace />;
}

const JOB_LABEL: Record<string, string> = { SUCCEEDED: "成功", FAILED: "失敗", RUNNING: "進行中", NEEDS_RETRY: "修正中" };

/** DeepSeek 用量：今天的額度與最近 14 天的紀錄 */
function UsageCard() {
  const [usage, setUsage] = useState<CoachUsage | null>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { writingCoachApi.usage(14).then(setUsage, (e: Error) => setError(e.message)); }, []);
  if (error) return <Alert variant="destructive" className="mb-6"><AlertDescription>用量讀取失敗：{error}</AlertDescription></Alert>;
  if (!usage) return null;
  const t = usage.today;
  return (
    <Card className="mb-6 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className="shrink-0 rounded-lg bg-primary/10 p-2"><Gauge className="h-5 w-5 text-primary" /></div>
          <div className="min-w-0">
            <p className="font-semibold text-foreground">今日 DeepSeek 用量（台灣時間）</p>
            <p className="text-sm text-muted-foreground">
              {t.calls}/{t.limits.daily_calls} 次呼叫 · {t.essays}/{t.limits.daily_essays} 篇作文 · 每篇每日最多 {t.limits.per_essay_calls} 次
            </p>
          </div>
        </div>
        <Button variant="outline" size="sm" onClick={() => setOpen((o) => !o)}>{open ? "收起紀錄" : "最近 14 天紀錄"}</Button>
      </div>
      {open ? (
        <div className="mt-4 space-y-4">
          {usage.days.length === 0 ? (
            <p className="text-sm text-muted-foreground">最近 14 天沒有產生紀錄。</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-muted-foreground">
                  <tr><th className="py-2 pr-4 font-medium">日期</th><th className="py-2 pr-4 font-medium">篇數</th><th className="py-2 pr-4 font-medium">呼叫</th>
                    <th className="py-2 pr-4 font-medium">成功／失敗</th><th className="py-2 font-medium">Token（輸入／輸出）</th></tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {usage.days.map((d) => (
                    <tr key={d.day}><td className="py-2 pr-4">{d.day}</td><td className="py-2 pr-4">{d.essays}</td><td className="py-2 pr-4">{d.calls}</td>
                      <td className="py-2 pr-4">{d.succeeded}／{d.failed}</td><td className="py-2">{d.prompt_tokens.toLocaleString()}／{d.completion_tokens.toLocaleString()}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {usage.recent.length > 0 ? (
            <div className="divide-y divide-border rounded-lg border border-border">
              {usage.recent.map((r) => (
                <div key={r.job_id} className="flex flex-wrap items-center gap-x-3 gap-y-1 p-3 text-sm">
                  <span className="min-w-0 flex-1 truncate text-foreground">{r.essay_title}</span>
                  <Badge variant="outline" className={r.status === "SUCCEEDED" ? "border-success/20 bg-success/10 text-success" : r.status === "FAILED" ? "border-destructive/20 bg-destructive/10 text-destructive" : ""}>
                    {r.kind === "REGENERATE" ? "重新產生・" : ""}{JOB_LABEL[r.status] ?? r.status}
                  </Badge>
                  <span className="text-muted-foreground">{r.calls} 次 · {new Date(r.created_at).toLocaleString("zh-TW")}</span>
                  {r.error ? <span className="w-full text-xs text-muted-foreground">{r.error}</span> : null}
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}
