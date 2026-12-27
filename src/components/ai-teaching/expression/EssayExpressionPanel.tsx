import { useEffect } from "react";
import { Link } from "react-router-dom";
import { AlertCircle, Loader2, NotebookPen } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { StudentExpressionView } from "./StudentExpressionView";
import { writingCoachApi } from "@/lib/ai-teaching/writingCoachApi";
import { WRITING_NOTES_PATH } from "@/lib/ai-teaching/writingCoachPaths";
import { markMaterialSeen } from "@/lib/ai-teaching/writingCoachSeen";
import { useStudentBank } from "@/hooks/learn/useWritingCoachStudent";
import type { StudentView } from "@/lib/ai-teaching/expressionLabStore";


/**
 * 學生作文頁的「進階表達法」頁籤內容。
 *
 * 只是把既有的 StudentExpressionView（學習清單、必學、逐句升級、解釋、跨主題例句、收藏與筆記）
 * 放進作文頁；資料一樣來自 writing_expression_student_get，資料庫只回自己作文、已發布、老師挑選的內容。
 * 頁籤打開時記下「看過了」，讓「新教材」提示消失。
 */
export function EssayExpressionPanel({ essayId, view, publishedAt, error, onRetry }: {
  essayId: string;
  view: StudentView | null | undefined;
  publishedAt: string | null;
  error: string | null;
  onRetry: () => void;
}) {
  const { bank, error: bankError, reload } = useStudentBank(true);

  useEffect(() => { markMaterialSeen(essayId, publishedAt); }, [essayId, publishedAt]);

  if (error || bankError) {
    return (
      <Alert variant="destructive">
        <AlertCircle className="h-4 w-4" />
        <AlertDescription className="flex flex-wrap items-center gap-3">
          <span>進階表達載入失敗：{error ?? bankError}</span>
          <Button variant="outline" size="sm" onClick={() => { onRetry(); void reload(); }}>重新載入</Button>
        </AlertDescription>
      </Alert>
    );
  }
  if (view === undefined || bank === null) {
    return (
      <Card className="p-6">
        <div className="flex justify-center py-12"><Loader2 className="h-12 w-12 animate-spin text-primary" /></div>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 text-sm text-muted-foreground">
          {view ? "老師從這篇作文挑出值得學的表達。收藏的內容會集中在「我的寫作筆記」。" : null}
        </p>
        <Button asChild variant="outline" size="sm" className="shrink-0">
          <Link to={WRITING_NOTES_PATH}>
            <NotebookPen className="h-4 w-4" />
            我的寫作筆記{bank.length > 0 ? `（${bank.length}）` : ""}
          </Link>
        </Button>
      </div>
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
