import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, ArrowRight, CheckCircle2, Loader2, RefreshCw, Sparkles, WandSparkles } from "lucide-react";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { writingCoachApi, type EssayCoachStatus, type GenerateResult } from "@/lib/ai-teaching/writingCoachApi";

/**
 * 作文批改頁的「進階表達法」卡片（產生、重新產生、今日用量）。
 *
 * 與上面的「AI 批改」卡片並排，但是完全獨立的流程：
 *   - 不需要學生重新送出、不需要重新批改（批改做過的話，錯誤原文會帶給模型分工）
 *   - 產生的是【草稿】，學生看不到，直到老師審核、挑選、發布
 *   - 已經有教材時只顯示「查看進階表達」；「重新產生」要另外確認，而且永遠建立新的草稿，
 *     不會改到老師審核過或已發布的版本
 *
 * 只在 VITE_FEATURE_WRITING_COACH=on 的網站出現（由呼叫端判斷）。
 *
 * 審核、推薦、發布在同一頁的「進階表達法」頁籤：
 *   onOpenReview(setId)  「查看進階表達」「前往審核」—— 切到那個頁籤並選到該版本
 *   inTab                卡片本身就放在那個頁籤裡：不顯示「查看」按鈕，產生成功時直接 onOpenReview（下面的審核區會重新讀）
 */
export function ExpressionGenerateCard({ essayId, hasText, onOpenReview, inTab = false }: {
  essayId: string;
  hasText: boolean;
  onOpenReview: (setId: string) => void;
  inTab?: boolean;
}) {
  const [status, setStatus] = useState<EssayCoachStatus | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [running, setRunning] = useState<null | "first" | "repair">(null);
  const [elapsed, setElapsed] = useState(0);
  const [result, setResult] = useState<GenerateResult | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const s = await writingCoachApi.essayStatus(essayId);
      if (mounted.current) setStatus(s);
    } catch (e) {
      if (mounted.current) setLoadError((e as Error).message);
    }
  }, [essayId]);
  useEffect(() => { void load(); }, [load]);
  const busyOnServer = status?.job?.status === "RUNNING" && !status.job.stale && !running;
  useEffect(() => {
    if (!busyOnServer) return;
    const t = setInterval(() => void load(), 5000);
    return () => clearInterval(t);
  }, [busyOnServer, load]);
  // 等到的那一次成功了：在頁籤裡就直接打開新草稿（下面的審核區跟著重新讀）
  const wasBusy = useRef(false);
  useEffect(() => {
    const finishedSet = status?.job?.status === "SUCCEEDED" ? status.job.set_id : null;
    if (wasBusy.current && !busyOnServer && finishedSet) {
      toast.success("進階表達已產生，請審核後再發布");
      if (inTab) onOpenReview(finishedSet);
    }
    wasBusy.current = busyOnServer;
  }, [busyOnServer, status, inTab, onOpenReview]);

  const run = async (regenerate: boolean, resumeJobId?: string) => {
    setConfirmOpen(false);
    setResult(null);
    setElapsed(0);
    const startedAt = Date.now();
    const ticker = setInterval(() => setElapsed(Math.round((Date.now() - startedAt) / 1000)), 1000);
    try {
      const r = await writingCoachApi.generateExpression(essayId, { regenerate, resumeJobId, onPhase: (p) => mounted.current && setRunning(p) });
      if (!mounted.current) return;
      setResult(r);
      if (r.status === "SUCCEEDED") {
        toast.success("進階表達已產生，請審核後再發布");
        if (inTab) onOpenReview(r.set_id);
      }
      await load();
    } finally {
      clearInterval(ticker);
      if (mounted.current) setRunning(null);
    }
  };

  const sets = status?.sets.filter((s) => s.status !== "ARCHIVED") ?? [];
  const latest = sets[0] ?? null;
  const published = sets.find((s) => s.status === "PUBLISHED") ?? null;
  const job = status?.job ?? null;
  // 伺服器上真的還在跑（例如老師在進行中重新整理了頁面）：鎖住按鈕，每 5 秒自動更新
  const serverBusy = !running && job?.status === "RUNNING" && !job.stale;
  // 上一次沒有完成、停在等待再試（DeepSeek 太慢，而且當時離開了頁面）：讓老師直接接續
  const pendingRetry = !running && job?.status === "NEEDS_RETRY" ? job : null;
  const usage = status?.usage_today;
  const left = usage ? Math.max(usage.limits.daily_calls - usage.calls, 0) : null;

  return (
    <Card className="p-6 mb-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-semibold text-foreground">進階表達法</h2>
            {published ? (
              <Badge variant="outline" className="border-success/20 bg-success/10 text-success">已發布</Badge>
            ) : null}
            {latest && latest.status === "DRAFT" ? (
              <Badge variant="outline" className="border-warning/20 bg-warning/10 text-warning">
                {published ? "有新草稿・尚未發布" : "草稿・學生還看不到"}
              </Badge>
            ) : null}
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            {published
              ? latest?.status === "DRAFT"
                ? "學生目前看到已發布的版本。新草稿要審核並發布後才會取代它。"
                : "學生已經可以在自己作文頁的「進階表達法」看到這份教材。"
              : latest
              ? "已經有教材。審核、挑選並發布之後，學生才會看到。"
              : "AI 從這篇作文挑出可以升級的句子，產生草稿給你審核。不需要學生重新送出，也不會重新批改。"}
          </p>
          {usage ? (
            <p className="text-xs text-muted-foreground mt-1">
              今日 DeepSeek 用量 {usage.calls}/{usage.limits.daily_calls} 次 · {usage.essays}/{usage.limits.daily_essays} 篇
            </p>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {status === null && !loadError ? (
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          ) : loadError ? (
            <Button variant="outline" size="sm" onClick={() => void load()}>
              <RefreshCw className="h-4 w-4" />
              重新載入
            </Button>
          ) : latest ? (
            <>
              <Button variant="outline" onClick={() => setConfirmOpen(true)} disabled={!!running || !!serverBusy || !!pendingRetry || !hasText}>
                <RefreshCw className="h-4 w-4" />
                重新產生
              </Button>
              {!inTab ? (
                <Button onClick={() => onOpenReview(latest.set_id)} disabled={!!running}>
                  <WandSparkles className="h-4 w-4" />
                  查看進階表達
                </Button>
              ) : null}
            </>
          ) : (
            <Button onClick={() => void run(false)} disabled={!!running || !!serverBusy || !!pendingRetry || !hasText}>
              {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              {running ? "產生中" : "產生進階表達"}
            </Button>
          )}
        </div>
      </div>

      {!hasText && !latest ? (
        <p className="mt-3 text-sm text-muted-foreground">這篇作文還沒有文字內容（照片作文要先完成文字辨識），暫時不能產生。</p>
      ) : null}

      {loadError ? (
        <Alert variant="destructive" className="mt-4">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>無法讀取寫作教練狀態：{loadError}</AlertDescription>
        </Alert>
      ) : null}

      {running ? (
        <div className="mt-4 rounded-lg bg-muted/40 p-4">
          <p className="text-sm text-foreground">
            {running === "first" ? "DeepSeek 正在閱讀作文並產生進階表達…" : "第一次的結果沒有通過品質檢查，正在自動修正…"}
          </p>
          <p className="text-xs text-muted-foreground mt-1">
            已經過 {elapsed} 秒，通常需要 20–40 秒；DeepSeek 忙的時候可能要 2–3 分鐘{running === "repair" ? "（再試一次會再花差不多的時間）" : ""}。請留在這一頁。
          </p>
        </div>
      ) : serverBusy ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-muted/40 p-4">
          <div className="min-w-0">
            <p className="text-sm text-foreground">這篇作文的進階表達還在產生中（可能是剛才按的那一次）。</p>
            <p className="text-xs text-muted-foreground mt-1">完成後這裡會自動更新；最多 3 分鐘，沒有完成就可以重新產生。</p>
          </div>
          <Loader2 className="h-5 w-5 shrink-0 animate-spin text-muted-foreground" />
        </div>
      ) : pendingRetry ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning/20 bg-warning/10 p-4">
          <div className="min-w-0">
            <p className="text-sm text-foreground">上一次沒有完成：{pendingRetry.error ?? "第一次的結果沒有通過檢查"}。</p>
            <p className="text-xs text-muted-foreground mt-1">按「繼續產生」再試一次（使用 1 次 DeepSeek 呼叫）。</p>
          </div>
          <Button size="sm" onClick={() => void run(pendingRetry.kind === "REGENERATE", pendingRetry.job_id)}>
            <Sparkles className="h-4 w-4" />
            繼續產生
          </Button>
        </div>
      ) : null}

      {result?.status === "SUCCEEDED" ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-success/20 bg-success/10 p-4">
          <div className="flex min-w-0 items-center gap-2 text-sm text-foreground">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />
            <span>
              已產生一份新的草稿{result.attempts > 1 ? "（自動修正後通過）" : ""}。
              {result.flags > 0 ? ` 有 ${result.flags} 處提醒，審核時請留意。` : ""}
              {result.redactions > 0 ? ` 送出前已遮掉 ${result.redactions} 處個人資料。` : ""}
            </span>
          </div>
          {!inTab ? (
            <Button size="sm" onClick={() => onOpenReview(result.set_id)}>
              前往審核
              <ArrowRight className="h-4 w-4" />
            </Button>
          ) : (
            <span className="text-sm text-muted-foreground">審核區在下方。</span>
          )}
        </div>
      ) : result && result.status !== "NEEDS_RETRY" ? (
        <Alert variant="destructive" className="mt-4">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>
            <p className="font-medium">{result.status === "REJECTED" ? "沒有產生" : "產生失敗"}</p>
            <p className="text-sm mt-1">{result.detail}</p>
          </AlertDescription>
        </Alert>
      ) : !running && job?.status === "FAILED" && !latest ? (
        <p className="mt-3 text-sm text-muted-foreground">上一次產生沒有成功：{job.error ?? "原因不明"}。可以再試一次。</p>
      ) : null}

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>重新產生進階表達？</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm text-muted-foreground">
                <p>會建立一份<strong className="text-foreground">新的草稿</strong>。你已經審核或發布的版本不會被修改或覆蓋，學生目前看到的內容也不變。</p>
                <p>新草稿要等你審核並發布後才會取代舊版本。</p>
                <p>會使用 1–2 次 DeepSeek 呼叫{left !== null ? `（今日還剩 ${left} 次）` : ""}。</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction onClick={() => void run(true)}>確認重新產生</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
