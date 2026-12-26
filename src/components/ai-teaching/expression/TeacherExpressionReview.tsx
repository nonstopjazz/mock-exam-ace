import { useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle, CheckCircle2, ClipboardCopy, Info, Pencil, Plus, Send, Sparkles, Trash2, Undo2,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  LEARNABLE_KIND_LABEL_ZH, PROFICIENCY_LEVELS, UPGRADE_TYPES, UPGRADE_TYPE_LABEL_ZH,
  type ProficiencyLevel, type UpgradeType,
} from "@/lib/ai-teaching/expressionContract";
import {
  LabError, followup, selectedCounts, variantConsistencyError,
  type LabItem, type LabState, type LabVariant, type VariantPatch,
} from "@/lib/ai-teaching/expressionLabStore";
import { buildLineDraft } from "@/lib/ai-teaching/lineDraft";
import { LevelBadge, MeaningNote, SourceQuote, UpgradeTypeBadge } from "./expressionUi";
import { BANK_STATUS_LABEL_ZH, type BankStatus } from "@/lib/ai-teaching/expressionBank";

/**
 * 老師端：審核 AI 產生的進階表達 → 編輯／刪除／新增 → 挑選 → 發布。
 *
 * 🛑 發布前學生什麼都看不到（與既有 AI 作文報告「完成就給學生看」不同，
 *    這是刻意的：改寫是教材，教材要老師點頭）。
 */

export interface TeacherActions {
  updateVariant: (id: string, patch: VariantPatch) => void;
  addVariant: (itemId: string, fields: VariantPatch & { rewrite_en: string }) => void;
  markVariant: (id: string, selected: boolean, deleted?: boolean) => void;
  markLearnable: (id: string, selected: boolean, deleted?: boolean) => void;
  selectRecommended: () => void;
  publish: (note: string | null) => void;
  unpublish: () => void;
}

/** 動作丟出 LabError 時轉成 toast，畫面不會壞 */
function guard(fn: () => void, success?: string) {
  try {
    fn();
    if (success) toast.success(success);
  } catch (e) {
    toast.error(e instanceof LabError ? e.message : "操作失敗，請再試一次");
  }
}

type EditorState = { mode: "edit"; variant: LabVariant } | { mode: "add"; item: LabItem } | null;

export function TeacherExpressionReview({ state, actions }: { state: LabState; actions: TeacherActions }) {
  const { set } = state;
  const draft = set.status === "DRAFT";
  const counts = selectedCounts(set);
  const fu = followup(state);
  const [note, setNote] = useState(set.teacher_note ?? "");
  const [editor, setEditor] = useState<EditorState>(null);
  const [lineOpen, setLineOpen] = useState(false);

  const lineText = buildLineDraft({
    studentName: set.essay.student_name.replace(/（.*）/, ""),
    essayTitle: set.essay.title,
    teacherNote: note.trim() || null,
    items: set.items.filter((it) => !it.is_deleted).map((it) => ({
      source_quote: it.source_quote,
      variants: it.variants.filter((v) => v.is_selected && !v.is_deleted),
    })).filter((it) => it.variants.length > 0),
    learnables: set.learnables.filter((l) => l.is_selected && !l.is_deleted),
  });

  const copyLine = async () => {
    try {
      await navigator.clipboard.writeText(lineText);
      toast.success("已複製，可以貼到 LINE（系統不會自動傳送）");
    } catch {
      toast.error("瀏覽器不允許複製，請手動選取文字");
    }
  };

  return (
    <div className="space-y-6">
      {/* 來源與狀態 */}
      <Card className="p-6 bg-gradient-to-br from-primary/10 to-accent/10 border-primary/20">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-semibold text-foreground">{set.essay.title}</h2>
              <Badge variant="outline" className={draft ? "border-warning/20 bg-warning/10 text-warning" : "border-success/20 bg-success/10 text-success"}>
                {draft ? "草稿（學生看不到）" : "已發布"}
              </Badge>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              {set.essay.student_name} · 提交於 {new Date(set.essay.submitted_at).toLocaleString("zh-TW")}
            </p>
          </div>
          <div className="text-right text-xs text-muted-foreground">
            <p>模型 {set.provenance.model} · Prompt {set.provenance.prompt_version}</p>
            <p>產生於 {new Date(set.provenance.generated_at).toLocaleString("zh-TW")} · 嘗試 {set.provenance.attempts} 次</p>
          </div>
        </div>
        <div className="mt-4 rounded-md bg-card/70 p-3 text-sm">
          <p className="flex items-center gap-1.5 font-medium text-foreground"><Info className="h-4 w-4 text-primary" />AI 給老師的整體觀察</p>
          <p className="mt-1 text-muted-foreground">{set.notes_for_teacher_zh}</p>
        </div>
        {set.quality_flags.length > 0 && (
          <Alert className="mt-3 border-warning/30 bg-warning/10">
            <AlertTriangle className="h-4 w-4 text-warning" />
            <AlertDescription>
              {set.quality_flags.map((f) => <p key={f.path} className="text-sm">{f.detail}</p>)}
            </AlertDescription>
          </Alert>
        )}
      </Card>

      {/* 挑選列 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          已挑選 <span className="font-semibold text-foreground tabular-nums">{counts.variants}</span> 則改寫、
          <span className="font-semibold text-foreground tabular-nums">{counts.learnables}</span> 個學習單位
        </p>
        <Button variant="outline" size="sm" onClick={() => guard(actions.selectRecommended, "已挑選每一處的建議版本")} disabled={!draft}>
          <Sparkles className="mr-2 h-4 w-4" />一鍵挑選建議版本
        </Button>
      </div>

      {/* 每一處原句 */}
      {set.items.map((item, idx) => (
        <Card key={item.id} className={`p-4 md:p-6 ${item.is_deleted ? "opacity-50" : ""}`}>
          <div className="mb-3 flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1 space-y-2">
              <p className="text-sm font-semibold text-foreground">第 {idx + 1} 處</p>
              <SourceQuote quote={item.source_quote} label="學生原句" />
              <p className="text-sm text-muted-foreground">{item.why_selected_zh}</p>
            </div>
            <Button variant="ghost" size="sm" disabled={!draft} onClick={() => setEditor({ mode: "add", item })} className="shrink-0">
              <Plus className="mr-1 h-4 w-4" />新增改寫
            </Button>
          </div>

          <div className="space-y-3">
            {item.variants.map((v) => (
              <div
                key={v.id}
                className={`rounded-lg border p-3 transition-colors ${v.is_deleted ? "border-dashed opacity-50" : v.is_selected ? "border-primary/40 bg-primary/5" : "border-border"}`}
              >
                <div className="flex items-start gap-3">
                  <Checkbox
                    id={`sel-${v.id}`}
                    checked={v.is_selected}
                    disabled={!draft || v.is_deleted}
                    onCheckedChange={(c) => guard(() => actions.markVariant(v.id, c === true))}
                    aria-label="挑選給學生"
                    className="mt-1"
                  />
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <UpgradeTypeBadge type={v.upgrade_type} />
                      <LevelBadge level={v.level} />
                      {v.origin === "TEACHER" && <Badge variant="outline">老師新增</Badge>}
                      {v.origin === "AI" && v.edited_at && !v.is_deleted && <Badge variant="outline">老師修改過</Badge>}
                    </div>
                    <label htmlFor={`sel-${v.id}`} className="block cursor-pointer break-words font-medium text-foreground">{v.rewrite_en}</label>
                    <p className="text-sm text-muted-foreground">{v.translation_zh}</p>
                    <p className="text-sm text-foreground"><span className="text-muted-foreground">教學重點：</span>{v.teaching_point_zh}</p>
                    <p className="text-xs text-muted-foreground">使用情境：{v.usage_context_zh}</p>
                    <MeaningNote preserves={v.preserves_meaning} extendsIdea={v.extends_idea} note={v.meaning_change_note_zh} />
                    {v.origin === "AI" && v.edited_at && v.ai_snapshot && v.ai_snapshot.rewrite_en !== v.rewrite_en && (
                      <p className="text-xs text-muted-foreground">AI 原本：{String(v.ai_snapshot.rewrite_en)}</p>
                    )}
                  </div>
                  <div className="flex shrink-0 flex-col gap-1 sm:flex-row">
                    <Button variant="ghost" size="icon" className="h-8 w-8" disabled={!draft || v.is_deleted} onClick={() => setEditor({ mode: "edit", variant: v })} aria-label="編輯">
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost" size="icon" className="h-8 w-8" disabled={!draft}
                      onClick={() => guard(() => actions.markVariant(v.id, false, !v.is_deleted))}
                      aria-label={v.is_deleted ? "復原" : "刪除"}
                    >
                      {v.is_deleted ? <Undo2 className="h-4 w-4" /> : <Trash2 className="h-4 w-4" />}
                    </Button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </Card>
      ))}

      {/* 學習單位 */}
      <Card className="p-4 md:p-6">
        <h3 className="mb-1 font-semibold text-foreground">可獨立學習的單位</h3>
        <p className="mb-4 text-sm text-muted-foreground">勾選的會出現在學生頁面，學生可以收藏到個人寫作筆記。</p>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {set.learnables.map((l) => (
            <div key={l.id} className={`flex items-start gap-3 rounded-lg border p-3 ${l.is_deleted ? "border-dashed opacity-50" : l.is_selected ? "border-primary/40 bg-primary/5" : "border-border"}`}>
              <Checkbox
                checked={l.is_selected}
                disabled={!draft || l.is_deleted}
                onCheckedChange={(c) => guard(() => actions.markLearnable(l.id, c === true))}
                aria-label="挑選給學生"
                className="mt-1"
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant="outline">{LEARNABLE_KIND_LABEL_ZH[l.kind]}</Badge>
                  <span className="break-words font-medium text-foreground">{l.text_en}</span>
                </div>
                <p className="mt-1 text-sm text-muted-foreground">{l.meaning_zh}</p>
                <p className="mt-1 text-xs italic text-muted-foreground">{l.example_en}</p>
              </div>
              <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" disabled={!draft}
                onClick={() => guard(() => actions.markLearnable(l.id, false, !l.is_deleted))} aria-label={l.is_deleted ? "復原" : "刪除"}>
                {l.is_deleted ? <Undo2 className="h-4 w-4" /> : <Trash2 className="h-4 w-4" />}
              </Button>
            </div>
          ))}
        </div>
      </Card>

      {/* 發布 */}
      <Card className="p-4 md:p-6">
        <h3 className="mb-3 font-semibold text-foreground">發布給學生</h3>
        <Label htmlFor="teacher-note" className="text-sm text-muted-foreground">給學生的一句話（選填）</Label>
        <Textarea id="teacher-note" value={note} onChange={(e) => setNote(e.target.value)} disabled={!draft} className="mt-1" placeholder="例如：這次先把搭配詞練熟" />
        <div className="mt-4 flex flex-wrap gap-2">
          {draft ? (
            <Button onClick={() => guard(() => actions.publish(note), "已發布，學生現在看得到了")} disabled={counts.variants === 0}>
              <Send className="mr-2 h-4 w-4" />確認並發布
            </Button>
          ) : (
            <Button variant="outline" onClick={() => guard(actions.unpublish, "已取消發布，可以再編輯")}>
              <Undo2 className="mr-2 h-4 w-4" />取消發布
            </Button>
          )}
          <Button variant="outline" onClick={() => setLineOpen(true)} disabled={counts.variants === 0}>
            <ClipboardCopy className="mr-2 h-4 w-4" />複製成 LINE 訊息
          </Button>
        </div>
        {counts.variants === 0 && <p className="mt-2 text-xs text-muted-foreground">至少挑選一則改寫才能發布。</p>}
      </Card>

      {/* 後續學習 */}
      <Card className="p-4 md:p-6 bg-gradient-to-br from-secondary/10 to-explorer/10 border-secondary/20">
        <h3 className="mb-3 flex items-center gap-2 font-semibold text-foreground"><CheckCircle2 className="h-5 w-5 text-secondary" />學生後續學習</h3>
        {set.status !== "PUBLISHED" && fu.saved === 0 ? (
          <p className="text-sm text-muted-foreground">發布之後，這裡會顯示學生收藏與練習的情況。</p>
        ) : (
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <Stat label="已收藏" value={fu.saved} />
            <Stat label="練習過" value={fu.practiced} />
            {(["APPLIED", "MASTERED"] as BankStatus[]).map((s) => <Stat key={s} label={BANK_STATUS_LABEL_ZH[s]} value={fu.byStatus[s] ?? 0} />)}
          </div>
        )}
      </Card>

      <VariantEditor editor={editor} onClose={() => setEditor(null)} actions={actions} />

      <Dialog open={lineOpen} onOpenChange={setLineOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>LINE 訊息草稿</DialogTitle>
            <DialogDescription>系統不會自動傳送。複製後請自行確認內容再貼到 LINE。</DialogDescription>
          </DialogHeader>
          <Textarea readOnly value={lineText} className="h-72 font-mono text-xs" />
          <DialogFooter>
            <Button onClick={copyLine}><ClipboardCopy className="mr-2 h-4 w-4" />複製</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="text-3xl font-bold tabular-nums text-foreground">{value}</p>
    </div>
  );
}

const EMPTY: Required<VariantPatch> = {
  rewrite_en: "", translation_zh: "", teaching_point_zh: "", upgrade_type: "STRUCTURAL", level: "B1",
  usage_context_zh: "", preserves_meaning: true, extends_idea: false, meaning_change_note_zh: null,
};

function VariantEditor({ editor, onClose, actions }: { editor: EditorState; onClose: () => void; actions: TeacherActions }) {
  const initial: Required<VariantPatch> = editor?.mode === "edit"
    ? {
      rewrite_en: editor.variant.rewrite_en, translation_zh: editor.variant.translation_zh,
      teaching_point_zh: editor.variant.teaching_point_zh, upgrade_type: editor.variant.upgrade_type,
      level: editor.variant.level, usage_context_zh: editor.variant.usage_context_zh,
      preserves_meaning: editor.variant.preserves_meaning, extends_idea: editor.variant.extends_idea,
      meaning_change_note_zh: editor.variant.meaning_change_note_zh,
    }
    : EMPTY;
  const key = editor?.mode === "edit" ? editor.variant.id : editor?.mode === "add" ? `add-${editor.item.id}` : "none";
  return (
    <Dialog open={editor !== null} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{editor?.mode === "add" ? "新增改寫" : "編輯改寫"}</DialogTitle>
          <DialogDescription>{editor?.mode === "add" ? editor.item.source_quote : "AI 原本的內容會保留，之後仍可比對。"}</DialogDescription>
        </DialogHeader>
        {editor && <EditorForm key={key} initial={initial} onCancel={onClose} onSave={(f) => {
          try {
            if (editor.mode === "edit") actions.updateVariant(editor.variant.id, f);
            else actions.addVariant(editor.item.id, f);
            toast.success("已儲存");
            onClose();
          } catch (e) {
            toast.error(e instanceof LabError ? e.message : "儲存失敗");
          }
        }} />}
      </DialogContent>
    </Dialog>
  );
}

function EditorForm({ initial, onSave, onCancel }: { initial: Required<VariantPatch>; onSave: (f: Required<VariantPatch>) => void; onCancel: () => void }) {
  const [f, setF] = useState(initial);
  const set = <K extends keyof VariantPatch>(k: K, v: Required<VariantPatch>[K]) => setF((p) => ({ ...p, [k]: v }));
  const err = variantConsistencyError(f);
  return (
    <div className="space-y-3">
      <Field label="英文改寫"><Textarea value={f.rewrite_en} onChange={(e) => set("rewrite_en", e.target.value)} /></Field>
      <Field label="中文翻譯"><Input value={f.translation_zh} onChange={(e) => set("translation_zh", e.target.value)} /></Field>
      <Field label="教學重點"><Textarea value={f.teaching_point_zh} onChange={(e) => set("teaching_point_zh", e.target.value)} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="改寫類型">
          <Select value={f.upgrade_type} onValueChange={(v) => set("upgrade_type", v as UpgradeType)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{UPGRADE_TYPES.map((t) => <SelectItem key={t} value={t}>{UPGRADE_TYPE_LABEL_ZH[t]}</SelectItem>)}</SelectContent>
          </Select>
        </Field>
        <Field label="適合程度">
          <Select value={f.level} onValueChange={(v) => set("level", v as ProficiencyLevel)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{PROFICIENCY_LEVELS.map((l) => <SelectItem key={l} value={l}>{l}</SelectItem>)}</SelectContent>
          </Select>
        </Field>
      </div>
      <Field label="使用情境"><Input value={f.usage_context_zh} onChange={(e) => set("usage_context_zh", e.target.value)} /></Field>
      <div className="flex flex-wrap gap-6">
        <label className="flex items-center gap-2 text-sm"><Switch checked={f.preserves_meaning} onCheckedChange={(c) => set("preserves_meaning", c)} />完全保留原意</label>
        <label className="flex items-center gap-2 text-sm"><Switch checked={f.extends_idea} onCheckedChange={(c) => set("extends_idea", c)} />發展了觀點</label>
      </div>
      {!f.preserves_meaning && (
        <Field label="多了或少了什麼"><Input value={f.meaning_change_note_zh ?? ""} onChange={(e) => set("meaning_change_note_zh", e.target.value)} /></Field>
      )}
      {err && <p className="text-sm text-destructive">{err}</p>}
      <DialogFooter>
        <Button variant="outline" onClick={onCancel}>取消</Button>
        <Button onClick={() => onSave(f)} disabled={err !== null}>儲存</Button>
      </DialogFooter>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <Label className="text-sm text-muted-foreground">{label}</Label>
      {children}
    </div>
  );
}
