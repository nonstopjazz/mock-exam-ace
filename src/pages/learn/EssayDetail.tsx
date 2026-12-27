import { useState, useMemo } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { Layout } from "@/components/layout/Layout";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { AlertCircle, ArrowLeft, FileQuestion, Loader2, Trash2 } from "lucide-react";
import { useEssay } from "@/hooks/useEssays";
import { useWritingReport } from "@/hooks/learn/useWritingReport";
import { useTeacherFeedback } from "@/hooks/learn/useTeacherFeedback";
import { EssayStatusBadge, WritingLoading } from "@/components/learn/writing/writingShared";
import { formatEssayDate } from "@/components/learn/writing/writingFormat";
import { EssayPhotos } from "@/components/learn/writing/EssayPhotos";
import { DeleteDraftDialog } from "@/components/learn/writing/DeleteDraftDialog";
import { useDeleteEssayDraft } from "@/hooks/learn/useDeleteEssayDraft";
import { WritingReportView } from "@/components/learn/writing/report/WritingReportView";
import { useMyErrorOverview } from "@/hooks/learn/useMyErrors";
import { TeacherFeedbackSection } from "@/components/learn/writing/report/TeacherFeedbackSection";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EssayExpressionPanel } from "@/components/ai-teaching/expression/EssayExpressionPanel";
import { useEssayExpression, useWritingCoachAccess } from "@/hooks/learn/useWritingCoachStudent";
import { isNewMaterial } from "@/lib/ai-teaching/writingCoachSeen";

const TAB_REPORT = "report";
const TAB_EXPRESSION = "expression";

/**
 * 作文詳情（寫作系統 Phase 1）
 *
 * 唯讀。已送出的作文在資料庫層就不可修改，這裡也不提供任何編輯入口。
 */
const EssayDetail = () => {
  const { essayId } = useParams<{ essayId: string }>();
  const { essay, text, loading, error, notFound, refetch } = useEssay(essayId);
  const report = useWritingReport(essayId);
  // 跨作文的次數。只影響「你在 N 篇裡犯過」那一行——載入失敗或還沒回來時
  // 那一行不出現，報告本身完全不受影響。
  const { overview: myErrors } = useMyErrorOverview();
  const myErrorCounts = useMemo(
    () => Object.fromEntries(myErrors.rows.map((r) => [r.error_code, r.essay_count])),
    [myErrors.rows],
  );
  const teacherFeedback = useTeacherFeedback(essayId);
  const navigate = useNavigate();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const deleter = useDeleteEssayDraft();

  /**
   * 進階表達法頁籤。網站開了寫作教練、這個學生被開放，而且作文已送出【或】已經有老師發布的教材，才出現。
   * （教材只能從已送出的作文產生；「或已發布」是讓之前匯入的示範作文也看得到。）
   * 未開放的學生看到的頁面與原本完全相同：沒有頁籤，也不呼叫任何寫作教練 RPC。
   * 頁籤狀態放在網址（?tab=expression）：老師的 LINE 訊息、筆記、舊網址都能直接連到這一格。
   */
  const access = useWritingCoachAccess();
  const coach = useEssayExpression(essayId, access.enabled);
  const showCoach = access.enabled && !!essay && (essay.status === "SUBMITTED" || !!coach.view);
  const [params, setParams] = useSearchParams();
  const tab = showCoach && params.get("tab") === TAB_EXPRESSION ? TAB_EXPRESSION : TAB_REPORT;
  const changeTab = (next: string) => {
    const p = new URLSearchParams(params);
    if (next === TAB_EXPRESSION) p.set("tab", TAB_EXPRESSION);
    else p.delete("tab");
    setParams(p, { replace: true });
  };

  /**
   * 刪除只出現在草稿上。已送出的作文不可變，而且它底下掛著 AI 分析、
   * error findings、老師講評與檢閱紀錄，全部是 ON DELETE CASCADE ——
   * 那種刪除要逐筆確認，不該是一顆按鈕。伺服器也會再擋一次（409）。
   */
  const onDelete = () => {
    if (!essayId || !essay) return;
    void (async () => {
      const outcome = await deleter.remove(essayId);
      setDeleteOpen(false);
      if (!outcome.ok) {
        toast.error(outcome.error ?? "刪除失敗");
        return;
      }
      toast.success("草稿已刪除");
      navigate("/learn/student/writing", { replace: true });
    })();
  };

  /**
   * 作文、照片、給老師的話、老師講評、AI 批改報告 —— 原本整頁的內容，一個字都沒改。
   * 開放寫作教練的學生，這些放在「作文與批改」頁籤；其他學生照舊直接顯示（沒有頁籤）。
   */
  const reportBody = essay ? (
    <>
              {essay.essay_topic ? (
                <Card className="p-6 mb-6">
                  <h2 className="text-sm font-semibold text-muted-foreground mb-2">題目</h2>
                  <p className="text-foreground whitespace-pre-wrap">{essay.essay_topic}</p>
                </Card>
              ) : null}

              <Card className="p-6 mb-6">
                {text ? (
                  <p className="text-foreground whitespace-pre-wrap leading-relaxed">
                    {text.content}
                  </p>
                ) : essay.status === "DRAFT" ? (
                  /* 拍照作文在「上傳→辨識→校對」這段期間是草稿，還沒有文字。
                     這裡給一條回去完成它的路，而不是讓學生看到「還沒有內容」然後卡住。 */
                  <div className="text-center py-12 text-muted-foreground">
                    <p>這篇作文還沒完成</p>
                    <p className="text-sm mt-2">回去把辨識出來的文字確認一下就可以送出</p>
                    <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                      <Button asChild variant="outline" size="sm">
                        <Link to="/learn/student/writing/new">繼續完成</Link>
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-muted-foreground"
                        onClick={() => setDeleteOpen(true)}
                      >
                        <Trash2 className="h-4 w-4" />
                        刪除這篇草稿
                      </Button>
                    </div>
                    {essay.submission_type === "image" ? (
                      <p className="text-xs mt-3">
                        照片讀不出文字、怎麼重試都一樣的時候，多半是那張照片上傳時就壞了 ——
                        刪掉重拍會比一直重試快。
                      </p>
                    ) : null}
                  </div>
                ) : (
                  <div className="text-center py-12 text-muted-foreground">
                    <p>這篇作文還沒有內容</p>
                    <p className="text-sm mt-2">如果剛送出，請稍後重新整理</p>
                  </div>
                )}
              </Card>

              {/* 拍照作文的原始照片。過了保存期限之後這個區塊不會出現。 */}
              {essay.submission_type === "image" && essayId ? (
                <EssayPhotos essayId={essayId} />
              ) : null}

              {essay.student_notes ? (
                <Card className="p-6 mb-6">
                  <h2 className="text-sm font-semibold text-muted-foreground mb-2">給老師的話</h2>
                  <p className="text-foreground whitespace-pre-wrap">{essay.student_notes}</p>
                </Card>
              ) : null}

              <Separator className="my-8" />

              {/* 老師講評放在 AI 報告【之前】：它是人寫的、篇幅短，
                  而且對學生的份量比自動分析重。沒有講評時整個區塊不存在。 */}
              {teacherFeedback.feedback ? (
                <div className="mb-8">
                  <TeacherFeedbackSection feedback={teacherFeedback.feedback} />
                </div>
              ) : null}

              {/* ── 批改結果 ────────────────────────────────────
                  三種狀態要分得清楚，因為它們對學生的意義完全不同：
                    還沒開始批改 / 批改進行中 / 已完成
                  「進行中」不會顯示任何半套內容——RPC 在綜合層完成前
                  就已經把那四欄擋成 NULL 了。 */}
              {report.loading ? (
                <WritingLoading label="正在載入批改結果" />
              ) : report.error ? (
                <Alert variant="destructive">
                  <AlertCircle className="h-4 w-4" />
                  <AlertDescription className="flex flex-wrap items-center gap-3">
                    <span>批改結果載入失敗：{report.error}</span>
                    <Button variant="outline" size="sm" onClick={() => void report.refetch()}>
                      重新載入
                    </Button>
                  </AlertDescription>
                </Alert>
              ) : report.notRequested ? (
                <Card className="p-6">
                  <div className="text-center py-12 text-muted-foreground">
                    <p>老師還沒開始批改這篇作文</p>
                    <p className="text-sm mt-2">批改完成後，詳細分析會出現在這裡</p>
                  </div>
                </Card>
              ) : report.report && !report.report.report_ready ? (
                <Card className="p-6">
                  <div className="flex flex-col items-center justify-center py-12 gap-3">
                    <Loader2 className="h-12 w-12 animate-spin text-primary" />
                    <p className="text-sm text-muted-foreground">批改進行中</p>
                    <p className="text-xs text-muted-foreground">完成後重新整理就看得到</p>
                    <Button variant="outline" size="sm" onClick={() => void report.refetch()}>
                      重新整理
                    </Button>
                  </div>
                </Card>
              ) : report.report ? (
                <WritingReportView
                  report={report.report}
                  myErrorEssayCounts={myErrorCounts}
                />
              ) : null}
    </>
  ) : null;

  return (
    <Layout>
      <div className="min-h-screen bg-background">
        <div className="container mx-auto px-4 py-8">
          <Button asChild variant="ghost" size="sm" className="mb-4 -ml-2">
            <Link to="/learn/student/writing">
              <ArrowLeft className="h-4 w-4" />
              我的作文
            </Link>
          </Button>

          {loading ? (
            <WritingLoading label="正在載入作文" />
          ) : error ? (
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription className="flex flex-wrap items-center gap-3">
                <span>{error}</span>
                <Button variant="outline" size="sm" onClick={() => void refetch()}>
                  重新載入
                </Button>
              </AlertDescription>
            </Alert>
          ) : notFound || !essay ? (
            <Card className="p-6">
              <div className="text-center py-12 text-muted-foreground">
                <FileQuestion className="h-12 w-12 mx-auto mb-4 opacity-40" />
                <p>找不到這篇作文</p>
                <p className="text-sm mt-2">它可能已被刪除，或不屬於你的帳號</p>
                <Button asChild variant="outline" size="sm" className="mt-4">
                  <Link to="/learn/student/writing">回到我的作文</Link>
                </Button>
              </div>
            </Card>
          ) : (
            <>
              <div className="mb-6">
                <div className="flex items-start justify-between gap-3">
                  <h1 className="text-2xl md:text-4xl font-bold text-foreground min-w-0">
                    {essay.title}
                  </h1>
                  <EssayStatusBadge status={essay.status} />
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
                  <span>{formatEssayDate(essay.essay_date)}</span>
                  {text ? (
                    <span>
                      {text.word_count} 字
                      <span className="text-muted-foreground/70"> · {text.char_count} 字元</span>
                    </span>
                  ) : null}
                </div>
              </div>

              {showCoach ? (
                <Tabs value={tab} onValueChange={changeTab}>
                  <TabsList className="mb-6">
                    <TabsTrigger value={TAB_REPORT}>作文與批改</TabsTrigger>
                    <TabsTrigger value={TAB_EXPRESSION} className="gap-2">
                      進階表達法
                      {tab !== TAB_EXPRESSION && isNewMaterial(essay.id, coach.publishedAt) ? (
                        <Badge className="h-5 px-1.5 text-xs">新教材</Badge>
                      ) : null}
                    </TabsTrigger>
                  </TabsList>
                  <TabsContent value={TAB_REPORT}>{reportBody}</TabsContent>
                  <TabsContent value={TAB_EXPRESSION}>
                    <EssayExpressionPanel
                      essayId={essay.id}
                      view={coach.view}
                      publishedAt={coach.publishedAt}
                      error={coach.error}
                      onRetry={() => void coach.reload()}
                    />
                  </TabsContent>
                </Tabs>
              ) : (
                reportBody
              )}

              <DeleteDraftDialog
                open={deleteOpen}
                title={essay.title}
                isPhoto={essay.submission_type === "image"}
                deleting={deleter.deleting}
                onCancel={() => setDeleteOpen(false)}
                onConfirm={onDelete}
              />
            </>
          )}
        </div>
      </div>
    </Layout>
  );
};

export default EssayDetail;
