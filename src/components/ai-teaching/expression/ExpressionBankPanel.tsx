import { useMemo } from "react";
import { Link } from "react-router-dom";
import { BookMarked, Dumbbell, Search } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  BANK_STATUSES, BANK_STATUS_LABEL_ZH, USAGE_KIND_LABEL_ZH, detectUsageCandidates, usageKindFor,
  type UsageJudgement,
} from "@/lib/ai-teaching/expressionBank";
import { LEARNABLE_KIND_LABEL_ZH, UPGRADE_TYPE_LABEL_ZH, type LearnableKind, type UpgradeType } from "@/lib/ai-teaching/expressionContract";
import type { LabBankItem, LabLearnable } from "@/lib/ai-teaching/expressionLabStore";
import type { MockEssay } from "@/lib/ai-teaching/mockExpressionData";
import { BankStatusBadge, RecommendationBadge } from "./expressionUi";

/**
 * 個人寫作表達筆記（Task D 原型）
 *
 * 每一則都追溯得到：來源作文、來源原句、收藏的內容、收藏時間、老師審核狀態、事件紀錄。
 */
/** onPractice 省略時不顯示「我練習過了」（M1 正式版尚無練習紀錄 RPC） */
/** essayLink：給了就把「來源作文」做成連結（正式站連回該篇作文的進階表達法頁籤；原型不給）。 */
export function ExpressionBankPanel({ bank, onPractice, essayLink }: {
  bank: LabBankItem[]; onPractice?: (id: string) => void; essayLink?: (essayId: string) => string;
}) {
  return (
    <div className="space-y-6">
      <Card className="p-4">
        <p className="mb-2 text-sm font-medium text-foreground">學習狀態</p>
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          {BANK_STATUSES.map((s, i) => (
            <span key={s} className="flex items-center gap-2">
              <BankStatusBadge status={s} />{i < BANK_STATUSES.length - 1 && <span aria-hidden>→</span>}
            </span>
          ))}
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          「自主運用」與「已精熟」只能由新作文的運用判斷推進（精熟需要兩篇不同作文、且至少一次由老師確認），按練習或收藏不會讓它升上去。
        </p>
      </Card>

      {bank.length === 0 ? (
        <Card className="p-6">
          <div className="py-12 text-center text-muted-foreground">
            <BookMarked className="mx-auto mb-3 h-12 w-12" />
            <p>筆記還是空的</p>
            <p className="mt-2 text-sm">
              {essayLink
                ? "打開作文的「進階表達法」頁籤，收藏喜歡的表達或句型，就會集中在這裡。"
                : "到「學生頁面」收藏喜歡的表達或句型，就會出現在這裡。"}
            </p>
          </div>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {bank.map((b) => {
            const s = b.snapshot as Record<string, string>;
            // 老師推薦的項目，收藏時一併凍結了推薦等級
            const rec = (b.snapshot as { teacher_recommendation?: { priority?: "MUST_LEARN" | "RECOMMENDED" } }).teacher_recommendation;
            const isVariant = b.target_type === "VARIANT";
            return (
              <Card key={b.id} className="p-4 transition-all duration-300 hover:shadow-lg">
                <div className="mb-2 flex flex-wrap items-center gap-1.5">
                  <BankStatusBadge status={b.status} />
                  <Badge variant="outline">
                    {isVariant ? UPGRADE_TYPE_LABEL_ZH[s.upgrade_type as UpgradeType] : LEARNABLE_KIND_LABEL_ZH[s.kind as LearnableKind]}
                  </Badge>
                  <Badge variant="outline" className="border-success/20 bg-success/10 text-success">老師已審核</Badge>
                </div>
                {rec?.priority && <div className="mb-1"><RecommendationBadge priority={rec.priority} /></div>}
                <p className="break-words font-medium text-foreground">{isVariant ? s.rewrite_en : (s.reusable_pattern ?? s.text_en)}</p>
                <p className="text-sm text-muted-foreground">{isVariant ? s.translation_zh : s.meaning_zh}</p>
                {b.personal_note && <p className="mt-2 rounded bg-primary/5 px-2 py-1 text-sm text-foreground">📝 {b.personal_note}</p>}
                <div className="mt-3 space-y-0.5 border-t border-border pt-2 text-xs text-muted-foreground">
                  <p className="truncate">
                    來源作文：{essayLink && b.source_essay_id
                      ? <Link to={essayLink(b.source_essay_id)} className="text-primary hover:underline">{b.source_essay_title}</Link>
                      : b.source_essay_title}
                  </p>
                  <p className="break-words">來源原句：{b.source_quote}</p>
                  <p>收藏於 {new Date(b.saved_at).toLocaleString("zh-TW")} · 紀錄 {b.events.length} 筆</p>
                </div>
                {onPractice && (
                  <Button variant="outline" size="sm" className="mt-3" onClick={() => onPractice(b.id)}>
                    <Dumbbell className="mr-2 h-4 w-4" />我練習過了
                  </Button>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

/**
 * 新作文運用分析（Task D 原型）
 *
 * 示範兩層判斷：先用字面找「候選」，再由判斷（M0 用寫死的示範判斷，未來是 AI + 老師確認）
 * 區分四種情況。畫面上明確標出「候選 ≠ 已學會」。
 */
export function UsageAnalysisPanel({ learnables, essay, judgements }: { learnables: LabLearnable[]; essay: MockEssay; judgements: UsageJudgement[] }) {
  const rows = useMemo(() => learnables.map((l) => ({
    l,
    candidates: detectUsageCandidates(l, essay.content),
    kind: usageKindFor(l.learnable_ref, essay.essay_id, judgements),
    judgement: judgements.find((j) => j.learnable_ref === l.learnable_ref && j.essay_id === essay.essay_id),
  })), [learnables, essay, judgements]);

  const KIND_CLASS: Record<string, string> = {
    USED_AUTONOMOUSLY: "border-success/20 bg-success/10 text-success",
    USED_INCORRECTLY: "border-destructive/20 bg-destructive/10 text-destructive",
    USED_WITH_PROMPT: "border-warning/20 bg-warning/10 text-warning",
    SEEN_ONLY: "border-border bg-muted text-muted-foreground",
  };

  return (
    <div className="space-y-6">
      <Alert>
        <Search className="h-4 w-4" />
        <AlertDescription>
          原型示範：用同一位學生的下一篇虛構作文〈{essay.title}〉，比對他學過的表達。
          字面比對只產生「候選」；「用得對不對」「是不是自主」由判斷決定（這裡是寫死的示範判斷，正式版由 AI 判斷、老師確認）。
        </AlertDescription>
      </Alert>
      <Card className="p-4 md:p-6">
        <p className="mb-2 text-sm font-medium text-foreground">新作文</p>
        <p className="whitespace-pre-line text-sm text-muted-foreground">{essay.content}</p>
      </Card>
      <div className="space-y-3">
        {rows.map(({ l, candidates, kind, judgement }) => (
          <Card key={l.id} className="p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <Badge variant="outline">{LEARNABLE_KIND_LABEL_ZH[l.kind]}</Badge>
                <span className="truncate font-medium text-foreground">{l.text_en}</span>
              </div>
              <Badge variant="outline" className={KIND_CLASS[kind]}>{USAGE_KIND_LABEL_ZH[kind]}</Badge>
            </div>
            {candidates.length > 0 ? (
              <div className="mt-2 space-y-1">
                {candidates.map((c) => (
                  <p key={c.sentence} className="text-sm">
                    <span className="mr-1 text-xs text-muted-foreground">候選（{c.match === "EXACT" ? "字面完全相同" : c.match === "FRAGMENTS" ? "句型片段" : "字形相近"}）</span>
                    <span className="text-foreground">{c.sentence}</span>
                  </p>
                ))}
                {judgement ? (
                  <p className="text-xs text-muted-foreground">判斷（{judgement.judged_by === "TEACHER" ? "老師" : "AI 示範"}）：{judgement.reason_zh}</p>
                ) : (
                  <p className="text-xs text-warning">有候選但尚未判斷——不會改變學習狀態。</p>
                )}
              </div>
            ) : (
              <p className="mt-2 text-xs text-muted-foreground">新作文沒有找到候選句。</p>
            )}
          </Card>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        狀態說明：{BANK_STATUSES.map((s) => BANK_STATUS_LABEL_ZH[s]).join(" → ")}。
      </p>
    </div>
  );
}
