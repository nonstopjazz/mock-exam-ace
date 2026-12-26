import { BookmarkCheck, BookmarkPlus, GraduationCap } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import type { LearningListEntry } from "@/lib/ai-teaching/expressionRecommendations";
import { RecommendationBadge, SourceQuote } from "./expressionUi";

/**
 * 老師推薦的學習清單。
 * 學生端與老師預覽共用同一個元件（資料都來自 learningList()），確保老師看到的就是學生看到的。
 */
export function LearningListView({
  entries, savedKeys, onSave, preview = false,
}: {
  entries: LearningListEntry[];
  savedKeys?: Set<string>;
  onSave?: (e: LearningListEntry) => void;
  preview?: boolean;
}) {
  if (entries.length === 0) {
    return (
      <div className="py-12 text-center text-muted-foreground">
        <GraduationCap className="mx-auto mb-3 h-12 w-12" />
        <p>還沒有推薦項目</p>
        <p className="mt-2 text-sm">{preview ? "在改寫或學習單位旁按「推薦」，這裡就會出現學生的學習清單。" : "老師推薦之後，這裡會出現你的學習清單。"}</p>
      </div>
    );
  }
  return (
    <ol className="space-y-3">
      {entries.map((e, i) => {
        const key = `${e.target_type}:${e.target_id}`;
        const saved = savedKeys?.has(key) ?? false;
        return (
          <li key={e.recommendation_id} className={`rounded-lg border p-4 ${e.priority === "MUST_LEARN" ? "border-accent/30 bg-accent/5" : "border-border bg-card"}`}>
            <div className="flex items-start gap-3">
              <span className="mt-0.5 shrink-0 text-sm font-semibold tabular-nums text-muted-foreground">{i + 1}.</span>
              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <RecommendationBadge priority={e.priority} />
                  <span className="text-xs text-muted-foreground">{e.target_type === "LEARNABLE" ? "可以帶到下一篇的句型" : "整句升級寫法"}</span>
                </div>
                <p className="break-words font-medium text-foreground">{e.headline_en}</p>
                <p className="text-sm text-muted-foreground">{e.meaning_zh}</p>
                <p className="text-sm text-foreground">{e.explanation_zh}</p>
                {e.usage_constraints.length > 0 && (
                  <ul className="list-inside list-disc text-xs text-muted-foreground">
                    {e.usage_constraints.map((c) => <li key={c}>{c}</li>)}
                  </ul>
                )}
                {e.examples.length > 0 && (
                  <div className="space-y-1.5 rounded-md bg-muted/40 px-3 py-2">
                    <p className="text-xs font-medium text-muted-foreground">換個題目也能用</p>
                    {e.examples.map((x) => (
                      <div key={x.example_en}>
                        <p className="break-words text-sm text-foreground">{x.example_en}</p>
                        <p className="text-xs text-muted-foreground">{x.translation_zh}</p>
                      </div>
                    ))}
                  </div>
                )}
                {e.source_quote && <SourceQuote quote={e.source_quote} label="出自你的原句" />}
              </div>
              {onSave && (
                <Button variant={saved ? "secondary" : "outline"} size="sm" className="shrink-0" onClick={() => onSave(e)} aria-label="收藏到寫作筆記">
                  {saved ? <BookmarkCheck className="h-4 w-4 sm:mr-1" /> : <BookmarkPlus className="h-4 w-4 sm:mr-1" />}
                  <span className="hidden sm:inline">{saved ? "已收藏" : "收藏"}</span>
                </Button>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function LearningListCard({ children, count }: { children: React.ReactNode; count: number }) {
  return (
    <Card className="p-4 md:p-6 bg-gradient-to-br from-primary/10 to-accent/10 border-primary/20">
      <div className="mb-4 flex items-center gap-2">
        <GraduationCap className="h-5 w-5 text-primary" />
        <h3 className="font-semibold text-foreground">老師推薦的學習清單</h3>
        <span className="text-sm text-muted-foreground tabular-nums">{count} 項</span>
      </div>
      {children}
    </Card>
  );
}
