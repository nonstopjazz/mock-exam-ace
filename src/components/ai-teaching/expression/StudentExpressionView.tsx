import { useState } from "react";
import { toast } from "sonner";
import { BookmarkCheck, BookmarkPlus, ChevronDown, Columns3, NotebookPen, PenLine } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { LEARNABLE_KIND_LABEL_ZH } from "@/lib/ai-teaching/expressionContract";
import { LabError, type LabBankItem, type StudentView } from "@/lib/ai-teaching/expressionLabStore";
import { LevelBadge, MeaningNote, RecommendationBadge, SourceQuote, UpgradeTypeBadge } from "./expressionUi";
import { LearningListCard, LearningListView } from "./LearningListView";

/**
 * 學生端：每一處原文下方列出老師挑選的升級版本。
 *
 * 可以：展開解釋、收藏單一表達、收藏整個句型、寫入個人寫作筆記、比較不同版本。
 * 🛑 這裡只拿得到 studentView() 的內容——沒有 AI 原始輸出、沒有老師備註、沒有未挑選的版本。
 */

export interface StudentActions {
  /** 原型是同步的；接上 RPC 的版本回傳 Promise */
  save: (type: "VARIANT" | "LEARNABLE", id: string, note?: string | null) => { alreadySaved: boolean } | Promise<{ alreadySaved: boolean }>;
}

export function StudentExpressionView({ view, bank, actions }: { view: StudentView | null; bank: LabBankItem[]; actions: StudentActions }) {
  const [noteTarget, setNoteTarget] = useState<{ id: string; text: string } | null>(null);
  const [noteText, setNoteText] = useState("");
  const [compareItem, setCompareItem] = useState<StudentView["items"][number] | null>(null);

  if (!view) {
    return (
      <Card className="p-6">
        <div className="py-12 text-center text-muted-foreground">
          <PenLine className="mx-auto mb-3 h-12 w-12" />
          <p>老師還在準備這篇作文的進階表達</p>
          <p className="mt-2 text-sm">老師確認發布之後，這裡會出現你的專屬寫作教材。</p>
        </div>
      </Card>
    );
  }

  const saved = new Set(bank.map((b) => b.target_id));
  const savedKeys = new Set(bank.map((b) => `${b.target_type}:${b.target_id}`));
  const doSave = (type: "VARIANT" | "LEARNABLE", id: string, note: string | null = null) => {
    const ok = (r: { alreadySaved: boolean }) =>
      toast.success(r.alreadySaved ? "已經在你的寫作筆記裡了" : note ? "已寫入你的寫作筆記" : "已收藏到你的寫作筆記");
    const fail = (e: unknown) => toast.error(e instanceof LabError ? e.message : "收藏失敗，請再試一次");
    try {
      const r = actions.save(type, id, note);
      if (r instanceof Promise) r.then(ok, fail);
      else ok(r);
    } catch (e) {
      fail(e);
    }
  };

  return (
    <div className="space-y-6">
      {view.teacher_note && (
        <Card className="p-4 bg-gradient-to-br from-primary/10 to-accent/10 border-primary/20">
          <p className="text-sm font-medium text-foreground">老師的話</p>
          <p className="mt-1 text-foreground">{view.teacher_note}</p>
        </Card>
      )}

      {view.learning_list.length > 0 && (
        <LearningListCard count={view.learning_list.length}>
          <p className="mb-3 text-sm text-muted-foreground">老師從你的作文裡挑出最值得帶走的表達。「必學」的請優先練熟，下一篇作文試著用用看。</p>
          <LearningListView entries={view.learning_list} savedKeys={savedKeys} onSave={(e) => doSave(e.target_type, e.target_id)} />
        </LearningListCard>
      )}

      {view.items.length > 0 && <h3 className="pt-2 font-semibold text-foreground">逐句看升級寫法</h3>}
      {view.items.map((item, idx) => (
        <Card key={item.id} className="p-4 md:p-6">
          <div className="mb-3 flex items-start justify-between gap-3">
            <p className="text-sm font-semibold text-foreground">第 {idx + 1} 處 · {item.variants.length} 種升級寫法</p>
            {item.variants.length > 1 && (
              <Button variant="ghost" size="sm" onClick={() => setCompareItem(item)} className="shrink-0">
                <Columns3 className="mr-1 h-4 w-4" />比較版本
              </Button>
            )}
          </div>
          <SourceQuote quote={item.source_quote} />
          <p className="mt-2 text-sm text-muted-foreground">{item.why_selected_zh}</p>

          <div className="mt-4 space-y-3">
            {item.variants.map((v) => (
              <Collapsible key={v.id} className="rounded-lg border border-border">
                <div className="flex items-start gap-3 p-3">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <RecommendationBadge priority={v.recommendation_priority} />
                      <UpgradeTypeBadge type={v.upgrade_type} />
                      <LevelBadge level={v.level} />
                    </div>
                    <p className="break-words font-medium text-foreground">{v.rewrite_en}</p>
                    <CollapsibleTrigger className="group flex items-center gap-1 rounded text-sm text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      看解釋 <ChevronDown className="h-4 w-4 transition-transform group-data-[state=open]:rotate-180" />
                    </CollapsibleTrigger>
                  </div>
                  <div className="flex shrink-0 flex-col gap-1">
                    <Button
                      variant={saved.has(v.id) ? "secondary" : "outline"} size="sm"
                      onClick={() => doSave("VARIANT", v.id)} aria-label="收藏這個表達"
                    >
                      {saved.has(v.id) ? <BookmarkCheck className="h-4 w-4 sm:mr-1" /> : <BookmarkPlus className="h-4 w-4 sm:mr-1" />}
                      <span className="hidden sm:inline">{saved.has(v.id) ? "已收藏" : "收藏"}</span>
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => { setNoteTarget({ id: v.id, text: v.rewrite_en }); setNoteText(""); }} aria-label="寫入筆記">
                      <NotebookPen className="h-4 w-4 sm:mr-1" /><span className="hidden sm:inline">寫筆記</span>
                    </Button>
                  </div>
                </div>
                <CollapsibleContent className="space-y-1.5 border-t border-border bg-muted/30 px-3 py-3 text-sm">
                  <p className="text-foreground">{v.translation_zh}</p>
                  <p><span className="text-muted-foreground">為什麼更好：</span>{v.teaching_point_zh}</p>
                  <p><span className="text-muted-foreground">什麼時候用：</span>{v.usage_context_zh}</p>
                  <MeaningNote preserves={v.preserves_meaning} extendsIdea={v.extends_idea} note={v.meaning_change_note_zh} />
                </CollapsibleContent>
              </Collapsible>
            ))}
          </div>
        </Card>
      ))}

      {view.learnables.length > 0 && (
        <Card className="p-4 md:p-6 bg-gradient-to-br from-secondary/10 to-explorer/10 border-secondary/20">
          <h3 className="font-semibold text-foreground">可以帶到下一篇作文的表達</h3>
          <p className="mb-4 text-sm text-muted-foreground">收藏句型或搭配詞，下次寫別的題目也用得上。</p>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {view.learnables.map((l) => (
              <div key={l.id} className="rounded-lg border border-border bg-card p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="mb-1 flex flex-wrap items-center gap-1.5">
                      <RecommendationBadge priority={l.recommendation_priority} />
                      <Badge variant="outline">{LEARNABLE_KIND_LABEL_ZH[l.kind]}</Badge>
                    </div>
                    <p className="break-words font-medium text-foreground">{l.reusable_pattern || l.text_en}</p>
                    <p className="text-sm text-muted-foreground">{l.meaning_zh}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{l.pattern_explanation_zh}</p>
                  </div>
                  <Button variant={saved.has(l.id) ? "secondary" : "outline"} size="sm" className="shrink-0"
                    onClick={() => doSave("LEARNABLE", l.id)} aria-label={`收藏${LEARNABLE_KIND_LABEL_ZH[l.kind]}`}>
                    {saved.has(l.id) ? <BookmarkCheck className="h-4 w-4" /> : <BookmarkPlus className="h-4 w-4" />}
                  </Button>
                </div>
                {l.transfer_examples.slice(0, 2).map((x) => (
                  <p key={x.example_en} className="mt-2 break-words text-xs italic text-muted-foreground">［{x.topic_zh}］{x.example_en}</p>
                ))}
              </div>
            ))}
          </div>
        </Card>
      )}

      <Dialog open={noteTarget !== null} onOpenChange={(o) => { if (!o) setNoteTarget(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>寫入我的寫作筆記</DialogTitle>
            <DialogDescription className="break-words">{noteTarget?.text}</DialogDescription>
          </DialogHeader>
          <Textarea value={noteText} onChange={(e) => setNoteText(e.target.value)} placeholder="例如：下次寫科技類題目的開頭可以用" />
          <DialogFooter>
            <Button variant="outline" onClick={() => setNoteTarget(null)}>取消</Button>
            <Button onClick={() => { if (noteTarget) doSave("VARIANT", noteTarget.id, noteText || null); setNoteTarget(null); }}>
              寫入筆記
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={compareItem !== null} onOpenChange={(o) => { if (!o) setCompareItem(null); }}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>比較不同寫法</DialogTitle>
            <DialogDescription className="break-words">原句：{compareItem?.source_quote}</DialogDescription>
          </DialogHeader>
          <div className="max-h-[60vh] overflow-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="min-w-[14rem]">寫法</TableHead>
                  <TableHead>類型</TableHead>
                  <TableHead>程度</TableHead>
                  <TableHead>原意</TableHead>
                  <TableHead className="min-w-[12rem]">差在哪裡</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {compareItem?.variants.map((v) => (
                  <TableRow key={v.id}>
                    <TableCell className="font-medium">{v.rewrite_en}</TableCell>
                    <TableCell><UpgradeTypeBadge type={v.upgrade_type} /></TableCell>
                    <TableCell className="tabular-nums">{v.level}</TableCell>
                    <TableCell className="text-sm">{v.preserves_meaning ? "保留" : v.extends_idea ? "有發展" : "有調整"}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">{v.teaching_point_zh}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
