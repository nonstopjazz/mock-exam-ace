import { useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle, CheckCircle2, Info, Pencil, Plus, Send, ShieldAlert, Sparkles, Star, Trash2, Undo2,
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
  LabError, followup, isTeacherEdited, learningList, recommendationFor, selectedCounts, variantConsistencyError,
  type LabItem, type LabState, type LabVariant, type VariantPatch,
} from "@/lib/ai-teaching/expressionLabStore";
import {
  RECOMMENDATION_COUNT, recommendationPublishError, type RecommendationPriority, type RecommendationTarget,
} from "@/lib/ai-teaching/expressionRecommendations";
import {
  REVIEW_DISCLAIMER_ZH, REVIEW_ISSUE_LABEL_ZH, REVIEW_VERDICT_LABEL_ZH, weightedScore, type VariantReview,
} from "@/lib/ai-teaching/expressionReviewer";
import { SEMANTIC_AXIS_LABEL_ZH } from "@/lib/ai-teaching/expressionChecks";
import { LevelBadge, MeaningNote, RecommendationBadge, SourceQuote, UpgradeTypeBadge } from "./expressionUi";
import { TeacherRecommendationPanel, type RecommendationActions } from "./TeacherRecommendationPanel";
import { BANK_STATUS_LABEL_ZH, type BankStatus } from "@/lib/ai-teaching/expressionBank";

/**
 * 老師端：審核 AI 產生的進階表達 → 編輯／刪除／新增 → 挑選 → 發布。
 *
 * 🛑 發布前學生什麼都看不到（與既有 AI 作文報告「完成就給學生看」不同，
 *    這是刻意的：改寫是教材，教材要老師點頭）。
 */

/** 原型（記憶體版）是同步的；接上 RPC 的版本回傳 Promise。兩種都支援 */
type Act = void | Promise<void>;

export interface TeacherActions {
  updateVariant: (id: string, patch: VariantPatch) => Act;
  addVariant: (itemId: string, fields: VariantPatch & { rewrite_en: string }) => Act;
  markVariant: (id: string, selected: boolean, deleted?: boolean) => Act;
  markLearnable: (id: string, selected: boolean, deleted?: boolean) => Act;
  /** 原型才有；接上 RPC 的版本不提供（逐則挑選） */
  selectRecommended?: () => Act;
  publish: (note: string | null) => Act;
  unpublish: () => Act;
  /** M1：推薦一項（同時挑選），已推薦則只改優先順序 */
  recommend: (type: RecommendationTarget, id: string, priority?: RecommendationPriority) => Act;
  recommendation: RecommendationActions;
  /** M1：老師確認擋發布的旗標（原文沒有的人名、地名等） */
  clearFactCheck: (variantId: string, note: string) => Act;
}

const errorText = (e: unknown) => (e instanceof LabError ? e.message : "操作失敗，請再試一次");

/** 動作丟出 LabError（同步或非同步）時轉成 toast，畫面不會壞。成功才顯示成功訊息、才執行 after */
function guard(fn: () => Act, success?: string, after?: () => void) {
  try {
    const r = fn();
    if (r instanceof Promise) {
      r.then(() => { if (success) toast.success(success); after?.(); }, (e) => toast.error(errorText(e)));
      return;
    }
    if (success) toast.success(success);
    after?.();
  } catch (e) {
    toast.error(errorText(e));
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
  const [factCheck, setFactCheck] = useState<LabVariant | null>(null);
  const entries = learningList(state);
  const recCount = set.recommendations.length;
  const recErr = recommendationPublishError(set.recommendations);
  const pendingFacts = set.items.flatMap((it) => it.variants)
    .filter((v) => v.is_selected && !v.is_deleted && v.fact_check_required && !v.fact_check_cleared_note).length;
  const publishBlocker = counts.variants === 0 ? "至少挑選一則改寫才能發布。" : recErr ? `${recErr}。` : pendingFacts > 0 ? `還有 ${pendingFacts} 則需要確認事實。` : null;
  const reviewByRef = new Map((set.review?.output.variant_reviews ?? []).map((r) => [r.variant_ref, r]));
  // 只顯示整份層級的旗標；每一則改寫的旗標顯示在該則下面
  const setLevelFlags = set.quality_flags.filter((f) => !/^items\[\d+\]\.variants\[\d+\]/.test(f.path));

  const recommendButton = (type: RecommendationTarget, id: string, disabled: boolean) => {
    const rec = recommendationFor(set, type, id);
    return rec ? (
      <Button variant="secondary" size="sm" disabled={!draft} className="shrink-0"
        onClick={() => guard(() => actions.recommendation.unrecommend(rec.id))} aria-pressed="true" aria-label="取消推薦">
        <Star className="h-4 w-4 fill-current sm:mr-1" /><span className="hidden sm:inline">已推薦</span>
      </Button>
    ) : (
      <Button variant="outline" size="sm" disabled={!draft || disabled || recCount >= RECOMMENDATION_COUNT.max} className="shrink-0"
        onClick={() => guard(() => actions.recommend(type, id))} aria-label="推薦給學生">
        <Star className="h-4 w-4 sm:mr-1" /><span className="hidden sm:inline">推薦</span>
      </Button>
    );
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
        {setLevelFlags.length > 0 && (
          <Alert className="mt-3 border-warning/30 bg-warning/10">
            <AlertTriangle className="h-4 w-4 text-warning" />
            <AlertDescription>
              {setLevelFlags.map((f) => <p key={f.path + f.kind} className="text-sm">{f.detail}</p>)}
            </AlertDescription>
          </Alert>
        )}
        {set.review && (
          <div className="mt-3 rounded-md border border-border bg-card/70 p-3 text-sm">
            <p className="font-medium text-foreground">AI Reviewer 參考意見</p>
            <p className="mt-1 text-muted-foreground">{set.review.output.summary_zh}</p>
            <p className="mt-1 text-xs text-muted-foreground">{REVIEW_DISCLAIMER_ZH}</p>
          </div>
        )}
      </Card>

      <TeacherRecommendationPanel
        draft={draft}
        recommendations={set.recommendations}
        entries={entries}
        essayTitle={set.essay.title}
        teacherNote={note.trim() || null}
        actions={actions.recommendation}
        guard={guard}
      />

      {/* 挑選列 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          已挑選 <span className="font-semibold text-foreground tabular-nums">{counts.variants}</span> 則改寫、
          <span className="font-semibold text-foreground tabular-nums">{counts.learnables}</span> 個學習單位
        </p>
        {actions.selectRecommended && (
          <Button variant="outline" size="sm" onClick={() => guard(actions.selectRecommended!, "已挑選每一處的建議版本")} disabled={!draft}>
            <Sparkles className="mr-2 h-4 w-4" />一鍵挑選建議版本
          </Button>
        )}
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
                      <RecommendationBadge priority={recommendationFor(set, "VARIANT", v.id)?.priority} />
                      <UpgradeTypeBadge type={v.upgrade_type} />
                      <LevelBadge level={v.level} />
                      {v.origin === "TEACHER" && <Badge variant="outline">老師新增</Badge>}
                      {isTeacherEdited(v) && !v.is_deleted && <Badge variant="outline">老師修改過</Badge>}
                    </div>
                    <label htmlFor={`sel-${v.id}`} className="block cursor-pointer break-words font-medium text-foreground">{v.rewrite_en}</label>
                    <p className="text-sm text-muted-foreground">{v.translation_zh}</p>
                    <p className="text-sm text-foreground"><span className="text-muted-foreground">教學重點：</span>{v.teaching_point_zh}</p>
                    <p className="text-xs text-muted-foreground">使用情境：{v.usage_context_zh}</p>
                    <MeaningNote preserves={v.preserves_meaning} extendsIdea={v.extends_idea} note={v.meaning_change_note_zh} />
                    {v.origin === "AI" && v.edited_at && v.ai_snapshot && v.ai_snapshot.rewrite_en !== v.rewrite_en && (
                      <p className="text-xs text-muted-foreground">AI 原本：{String(v.ai_snapshot.rewrite_en)}</p>
                    )}
                    <VariantFlags variant={v} draft={draft} onConfirm={() => setFactCheck(v)} />
                    <ReviewLine review={reviewByRef.get(v.variant_ref)} />
                  </div>
                  <div className="flex shrink-0 flex-col gap-1 sm:flex-row">
                    {!v.is_deleted && recommendButton("VARIANT", v.id, v.fact_check_required && !v.fact_check_cleared_note)}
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
        <h3 className="mb-1 font-semibold text-foreground">可遷移的學習單位</h3>
        <p className="mb-4 text-sm text-muted-foreground">換個題目也用得上的句型與搭配詞。勾選的會出現在學生頁面；按「推薦」會放進學生的學習清單。</p>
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
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <RecommendationBadge priority={recommendationFor(set, "LEARNABLE", l.id)?.priority} />
                  <Badge variant="outline">{LEARNABLE_KIND_LABEL_ZH[l.kind]}</Badge>
                  <span className="break-words font-medium text-foreground">{l.text_en}</span>
                </div>
                <p className="text-sm text-muted-foreground">{l.meaning_zh}</p>
                <p className="text-sm"><span className="text-muted-foreground">可套用：</span><span className="font-medium text-foreground">{l.reusable_pattern}</span></p>
                <p className="text-xs text-muted-foreground">{l.pattern_explanation_zh}</p>
                {l.transfer_examples.map((x) => (
                  <p key={x.example_en} className="break-words text-xs italic text-muted-foreground">［{x.topic_zh}］{x.example_en}</p>
                ))}
              </div>
              {!l.is_deleted && recommendButton("LEARNABLE", l.id, false)}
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
            <Button onClick={() => guard(() => actions.publish(note), "已發布，學生現在看得到了")} disabled={publishBlocker !== null}>
              <Send className="mr-2 h-4 w-4" />確認並發布
            </Button>
          ) : (
            <Button variant="outline" onClick={() => guard(actions.unpublish, "已取消發布，可以再編輯")}>
              <Undo2 className="mr-2 h-4 w-4" />取消發布
            </Button>
          )}
        </div>
        {draft && publishBlocker && <p className="mt-2 text-xs text-muted-foreground">{publishBlocker}</p>}
      </Card>

      {/* 後續學習 */}
      <Card className="p-4 md:p-6 bg-gradient-to-br from-secondary/10 to-explorer/10 border-secondary/20">
        <h3 className="mb-3 flex items-center gap-2 font-semibold text-foreground"><CheckCircle2 className="h-5 w-5 text-secondary" />學生後續學習</h3>
        {set.status !== "PUBLISHED" && fu.saved === 0 ? (
          <p className="text-sm text-muted-foreground">發布之後，這裡會顯示學生收藏與練習的情況。</p>
        ) : (
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <Stat label="推薦已收藏" value={fu.recommendedSaved} />
            <Stat label="已收藏" value={fu.saved} />
            <Stat label="練習過" value={fu.practiced} />
            {(["APPLIED", "MASTERED"] as BankStatus[]).map((s) => <Stat key={s} label={BANK_STATUS_LABEL_ZH[s]} value={fu.byStatus[s] ?? 0} />)}
          </div>
        )}
      </Card>

      <VariantEditor editor={editor} onClose={() => setEditor(null)} actions={actions} />

      <FactCheckDialog variant={factCheck} onClose={() => setFactCheck(null)} onConfirm={(n) => {
        if (!factCheck) return;
        guard(() => actions.clearFactCheck(factCheck.id, n), "已確認，可以挑選了", () => setFactCheck(null));
      }} />
    </div>
  );
}

const FLAG_LABEL_ZH: Record<string, string> = {
  POSSIBLE_NEW_PROPER_NOUN: "原文沒有的專有名詞",
  SEMANTIC_SHIFT: "語意強度改變",
  NEAR_DUPLICATE: "和另一個版本太像",
  NEEDS_REVIEW: "程式無法確定，請老師確認",
  LONG_REWRITE: "比原句長很多",
};

/** 每一則改寫的品質旗標。擋發布的旗標要老師確認後才能挑選 */
function VariantFlags({ variant: v, draft, onConfirm }: { variant: LabVariant; draft: boolean; onConfirm: () => void }) {
  if (v.flags.length === 0) return null;
  const pending = v.fact_check_required && !v.fact_check_cleared_note;
  return (
    <div className={`space-y-1 rounded-md px-2 py-1.5 text-xs ${pending ? "bg-destructive/10" : "bg-warning/10"}`}>
      {v.flags.map((f, i) => (
        <p key={i} className={`flex items-start gap-1 ${f.blocks_publish ? "text-destructive" : "text-warning"}`}>
          {f.blocks_publish ? <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" /> : <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />}
          <span className="min-w-0 break-words">
            <span className="font-medium">{FLAG_LABEL_ZH[f.kind] ?? f.kind}{f.axis ? `（${SEMANTIC_AXIS_LABEL_ZH[f.axis]}）` : ""}</span>：{f.detail}
          </span>
        </p>
      ))}
      {v.fact_check_required && (v.fact_check_cleared_note ? (
        <p className="text-muted-foreground">老師已確認：{v.fact_check_cleared_note}</p>
      ) : (
        <Button variant="outline" size="sm" className="h-7" disabled={!draft} onClick={onConfirm}>確認事實後才能挑選</Button>
      ))}
    </div>
  );
}

/** 選配 AI Reviewer 的單則參考分數 */
function ReviewLine({ review }: { review: VariantReview | undefined }) {
  if (!review) return null;
  return (
    <div className="rounded-md bg-muted/40 px-2 py-1.5 text-xs text-muted-foreground">
      <span className="font-medium text-foreground">AI 參考 {weightedScore(review.scores)} 分</span>
      {" · "}{REVIEW_VERDICT_LABEL_ZH[review.verdict]}
      {review.issues.length > 0 && <> · {review.issues.map((k) => REVIEW_ISSUE_LABEL_ZH[k]).join("、")}</>}
      <p className="mt-0.5">{review.comment_zh}</p>
    </div>
  );
}

function FactCheckDialog({ variant, onClose, onConfirm }: { variant: LabVariant | null; onClose: () => void; onConfirm: (note: string) => void }) {
  const [text, setText] = useState("");
  return (
    <Dialog open={variant !== null} onOpenChange={(o) => { if (!o) { onClose(); setText(""); } }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>確認事實</DialogTitle>
          <DialogDescription className="break-words">{variant?.rewrite_en}</DialogDescription>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">
          這一則出現了原文沒有的人名、地名或機構。若確實是學生的意思（例如學生在別處提過），請寫下理由；若不是，請改用「編輯」把它拿掉。
        </p>
        <Textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="例如：學生上課說過他住在台中" />
        <DialogFooter>
          <Button variant="outline" onClick={() => { onClose(); setText(""); }}>取消</Button>
          <Button onClick={() => { onConfirm(text); setText(""); }} disabled={!text.trim()}>確認</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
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
          guard(() => (editor.mode === "edit" ? actions.updateVariant(editor.variant.id, f) : actions.addVariant(editor.item.id, f)), "已儲存", onClose);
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
