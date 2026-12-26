import { useState } from "react";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, ClipboardCopy, Eye, Pencil, Plus, Star, Trash2, X } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  RECOMMENDATION_COUNT, RECOMMENDATION_EXAMPLE_MAX, buildLearningListLineDraft, recommendationEditError,
  type LearningListEntry, type Recommendation, type RecommendationExample, type RecommendationPriority,
} from "@/lib/ai-teaching/expressionRecommendations";
import { LearningListView } from "./LearningListView";
import { RecommendationBadge } from "./expressionUi";

/**
 * 老師端：管理推薦項目（3–10 項）、編輯說明與例句、預覽學生的學習清單、產生 LINE 草稿。
 *
 * 🛑 LINE 只產生文字讓老師複製，不會傳送。
 * 🛑 老師改的說明與例句存在推薦這一層，AI 原始輸出不受影響。
 */

type Act = void | Promise<void>;

export interface RecommendationActions {
  setPriority: (recId: string, p: RecommendationPriority) => Act;
  unrecommend: (recId: string) => Act;
  move: (recId: string, dir: -1 | 1) => Act;
  update: (recId: string, patch: { explanation_zh: string; examples: RecommendationExample[] }) => Act;
}

export function TeacherRecommendationPanel({
  draft, recommendations, entries, essayTitle, teacherNote, actions, guard,
}: {
  draft: boolean;
  recommendations: Recommendation[];
  entries: LearningListEntry[];
  essayTitle: string;
  teacherNote: string | null;
  actions: RecommendationActions;
  guard: (fn: () => Act, success?: string, after?: () => void) => void;
}) {
  const [editing, setEditing] = useState<Recommendation | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [lineOpen, setLineOpen] = useState(false);
  const [lineName, setLineName] = useState("");
  const n = recommendations.length;
  const ok = n >= RECOMMENDATION_COUNT.min && n <= RECOMMENDATION_COUNT.max;
  const byId = new Map(recommendations.map((r) => [r.id, r]));

  const lineText = buildLearningListLineDraft({ studentName: lineName || null, essayTitle, teacherNote, entries });
  const copyLine = async () => {
    try {
      await navigator.clipboard.writeText(lineText);
      toast.success("已複製，可以貼到 LINE（系統不會自動傳送）");
    } catch {
      toast.error("瀏覽器不允許複製，請手動選取文字");
    }
  };

  return (
    <Card className="p-4 md:p-6">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 font-semibold text-foreground"><Star className="h-5 w-5 text-primary" />教師推薦</h3>
        <span className={`text-sm tabular-nums ${ok ? "text-success" : "text-muted-foreground"}`}>
          已推薦 {n} 項（需要 {RECOMMENDATION_COUNT.min}–{RECOMMENDATION_COUNT.max} 項）
        </span>
      </div>
      <p className="mb-4 text-sm text-muted-foreground">
        在下方的改寫或學習單位旁按「推薦」。最重要的標成「必學」，學生的清單會把必學排在最前面。
      </p>

      {n === 0 ? (
        <div className="rounded-lg border border-dashed border-border py-8 text-center text-muted-foreground">
          <p>還沒有推薦項目</p>
          <p className="mt-2 text-sm">優先挑學生下一篇作文也用得上的句型與搭配詞。</p>
        </div>
      ) : (
        <ul className="space-y-2">
          {entries.map((e, i) => {
            const r = byId.get(e.recommendation_id);
            if (!r) return null;
            return (
              <li key={r.id} className="flex items-start gap-2 rounded-lg border border-border p-3">
                <span className="mt-0.5 shrink-0 text-sm tabular-nums text-muted-foreground">{i + 1}.</span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <RecommendationBadge priority={r.priority} />
                    {r.edited && <span className="text-xs text-muted-foreground">老師改過說明</span>}
                  </div>
                  <p className="mt-1 break-words text-sm font-medium text-foreground">{e.headline_en}</p>
                  <p className="line-clamp-2 text-xs text-muted-foreground">{r.explanation_zh}</p>
                </div>
                <div className="flex shrink-0 flex-wrap justify-end gap-1">
                  <Button
                    variant={r.priority === "MUST_LEARN" ? "secondary" : "ghost"} size="sm" disabled={!draft}
                    onClick={() => guard(() => actions.setPriority(r.id, r.priority === "MUST_LEARN" ? "RECOMMENDED" : "MUST_LEARN"))}
                    aria-pressed={r.priority === "MUST_LEARN"}
                  >
                    必學
                  </Button>
                  <Button variant="ghost" size="icon" className="h-8 w-8" disabled={!draft} onClick={() => guard(() => actions.move(r.id, -1))} aria-label="往前">
                    <ArrowUp className="h-4 w-4" />
                  </Button>
                  <Button variant="ghost" size="icon" className="h-8 w-8" disabled={!draft} onClick={() => guard(() => actions.move(r.id, 1))} aria-label="往後">
                    <ArrowDown className="h-4 w-4" />
                  </Button>
                  <Button variant="ghost" size="icon" className="h-8 w-8" disabled={!draft} onClick={() => setEditing(r)} aria-label="編輯說明與例句">
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button variant="ghost" size="icon" className="h-8 w-8" disabled={!draft} onClick={() => guard(() => actions.unrecommend(r.id))} aria-label="取消推薦">
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => setPreviewOpen(true)}>
          <Eye className="mr-2 h-4 w-4" />預覽學生的學習清單
        </Button>
        <Button variant="outline" onClick={() => setLineOpen(true)} disabled={n === 0}>
          <ClipboardCopy className="mr-2 h-4 w-4" />產生 LINE 訊息草稿
        </Button>
      </div>

      <RecommendationEditor rec={editing} onClose={() => setEditing(null)} onSave={(patch) => {
        if (!editing) return;
        guard(() => actions.update(editing.id, patch), "已儲存", () => setEditing(null));
      }} />

      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>學生會看到的學習清單</DialogTitle>
            <DialogDescription>發布後，學生的作文頁最上方會出現這份清單，每一項都可以收藏到寫作筆記。</DialogDescription>
          </DialogHeader>
          <LearningListView entries={entries} preview />
        </DialogContent>
      </Dialog>

      <Dialog open={lineOpen} onOpenChange={setLineOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>LINE 訊息草稿</DialogTitle>
            <DialogDescription>系統不會自動傳送。複製後請自行確認內容再貼到 LINE。草稿不含學號、email 或分數。</DialogDescription>
          </DialogHeader>
          <div className="space-y-1">
            <Label htmlFor="line-name" className="text-sm text-muted-foreground">稱呼（選填，空白就用「同學」）</Label>
            <Input id="line-name" value={lineName} onChange={(e) => setLineName(e.target.value)} placeholder="例如：小明" maxLength={20} />
          </div>
          <Textarea readOnly value={lineText} className="h-72 font-mono text-xs" />
          <DialogFooter>
            <Button onClick={copyLine}><ClipboardCopy className="mr-2 h-4 w-4" />複製</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function RecommendationEditor({ rec, onClose, onSave }: {
  rec: Recommendation | null;
  onClose: () => void;
  onSave: (patch: { explanation_zh: string; examples: RecommendationExample[] }) => void;
}) {
  return (
    <Dialog open={rec !== null} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>編輯推薦內容</DialogTitle>
          <DialogDescription>只改學生看到的說明與例句，AI 原本的內容會保留。</DialogDescription>
        </DialogHeader>
        {rec && <EditorBody key={rec.id} rec={rec} onCancel={onClose} onSave={onSave} />}
      </DialogContent>
    </Dialog>
  );
}

function EditorBody({ rec, onCancel, onSave }: {
  rec: Recommendation;
  onCancel: () => void;
  onSave: (patch: { explanation_zh: string; examples: RecommendationExample[] }) => void;
}) {
  const [explanation, setExplanation] = useState(rec.explanation_zh);
  const [examples, setExamples] = useState<RecommendationExample[]>(rec.examples);
  const err = recommendationEditError({ explanation_zh: explanation, examples });
  const setEx = (i: number, k: keyof RecommendationExample, v: string) =>
    setExamples((xs) => xs.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <Label htmlFor="rec-expl" className="text-sm text-muted-foreground">繁中說明</Label>
        <Textarea id="rec-expl" value={explanation} onChange={(e) => setExplanation(e.target.value)} />
      </div>
      <div className="space-y-2">
        <Label className="text-sm text-muted-foreground">例句（最多 {RECOMMENDATION_EXAMPLE_MAX} 句，建議換不同題目）</Label>
        {examples.map((x, i) => (
          <div key={i} className="space-y-1.5 rounded-md border border-border p-2">
            <div className="flex items-start gap-2">
              <Textarea value={x.example_en} onChange={(e) => setEx(i, "example_en", e.target.value)} placeholder="英文例句" className="min-h-0" rows={2} />
              <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" onClick={() => setExamples((xs) => xs.filter((_, j) => j !== i))} aria-label="刪除例句">
                <X className="h-4 w-4" />
              </Button>
            </div>
            <Input value={x.translation_zh} onChange={(e) => setEx(i, "translation_zh", e.target.value)} placeholder="中文翻譯" />
          </div>
        ))}
        {examples.length < RECOMMENDATION_EXAMPLE_MAX && (
          <Button variant="outline" size="sm" onClick={() => setExamples((xs) => [...xs, { example_en: "", translation_zh: "" }])}>
            <Plus className="mr-1 h-4 w-4" />新增例句
          </Button>
        )}
      </div>
      {err && <p className="text-sm text-destructive">{err}</p>}
      <DialogFooter>
        <Button variant="outline" onClick={onCancel}>取消</Button>
        <Button onClick={() => onSave({ explanation_zh: explanation.trim(), examples })} disabled={err !== null}>儲存</Button>
      </DialogFooter>
    </div>
  );
}
