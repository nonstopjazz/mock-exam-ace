import { AlertCircle, Loader2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { ExpressionBankPanel } from "./ExpressionBankPanel";
import { essayExpressionPath } from "@/lib/ai-teaching/writingCoachPaths";
import { useStudentBank } from "@/hooks/learn/useWritingCoachStudent";

/**
 * 「我的作文」的「我的寫作筆記」分頁：跨作文收藏的用字、片語、句型與個人筆記。
 * 只有清單，不另外做一套作文或教材瀏覽 —— 每一則都連回來源作文的「進階表達法」頁籤。
 */
export function WritingNotesPanel() {
  const { bank, error, reload } = useStudentBank(true);
  if (error) {
    return (
      <Alert variant="destructive">
        <AlertCircle className="h-4 w-4" />
        <AlertDescription className="flex flex-wrap items-center gap-3">
          <span>寫作筆記載入失敗：{error}</span>
          <Button variant="outline" size="sm" onClick={() => void reload()}>重新載入</Button>
        </AlertDescription>
      </Alert>
    );
  }
  if (bank === null) {
    return (
      <Card className="p-6">
        <div className="flex justify-center py-12"><Loader2 className="h-12 w-12 animate-spin text-primary" /></div>
      </Card>
    );
  }
  return <ExpressionBankPanel bank={bank} essayLink={essayExpressionPath} />;
}
