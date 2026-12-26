import { useState } from "react";
import { toast } from "sonner";
import { Ban, Check, ClipboardCopy, Inbox, Pencil, Send, ShieldAlert, Undo2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  CAPABILITY_LABEL_ZH, ConciergeError, LEVEL_LABEL_ZH, transition,
  type DraftAction, type DraftStatus, type Level, type MessageDraft,
} from "@/lib/ai-teaching/conciergeContract";
import { MOCK_CTX, buildMockDrafts } from "@/lib/ai-teaching/mockConciergeData";

/**
 * /admin/ai-teaching/concierge-lab —— 教師 AI 秘書：訊息審核佇列（M0 原型）
 *
 * 🛑 虛構資料。沒有傳送功能：「傳送」鍵永遠停用，唯一出口是「複製」。
 *    狀態機在 api/_lib/conciergeContract.ts，這頁只是把它畫出來。
 */

const LEVEL_CLASS: Record<Level, string> = {
  L1: "border-border bg-muted text-muted-foreground",
  L2: "border-primary/20 bg-primary/10 text-primary",
  L3: "border-accent/20 bg-accent/10 text-accent",
};

const STATUS_LABEL: Record<DraftStatus, string> = {
  DRAFT: "草稿", BLOCKED: "未通過檢查", PENDING_REVIEW: "待審核", APPROVED: "已核准",
  REJECTED: "已退回", COPIED: "已複製", CANCELLED: "已取消",
};
const STATUS_CLASS: Partial<Record<DraftStatus, string>> = {
  BLOCKED: "border-destructive/20 bg-destructive/10 text-destructive",
  APPROVED: "border-success/20 bg-success/10 text-success",
  COPIED: "border-secondary/20 bg-secondary/10 text-secondary",
};

const AUDIENCE_LABEL = { TEACHER: "給老師", STUDENT: "給學生", PARENT: "給家長" } as const;

export default function ConciergeLab() {
  const [drafts, setDrafts] = useState<MessageDraft[]>(buildMockDrafts);
  const [editing, setEditing] = useState<{ id: string; body: string } | null>(null);

  const act = (d: MessageDraft, action: DraftAction, success?: string) => {
    try {
      const next = transition(d, action, { ...MOCK_CTX, now: new Date().toISOString() });
      setDrafts((all) => all.map((x) => (x.draft_id === d.draft_id ? next : x)));
      if (success) toast.success(success);
      return next;
    } catch (e) {
      toast.error(e instanceof ConciergeError ? e.message : "操作失敗");
      return null;
    }
  };

  const copy = async (d: MessageDraft) => {
    if (d.status !== "APPROVED") { act(d, { type: "COPY" }); return; } // 讓狀態機丟出「要先核准」
    try {
      await navigator.clipboard.writeText(d.body);
    } catch {
      toast.error("瀏覽器不允許複製，請手動選取文字");
      return;
    }
    act(d, { type: "COPY" }, "已複製，請自行貼到 LINE（系統不會傳送）");
  };

  const order: Level[] = ["L3", "L2", "L1"];
  const pending = drafts.filter((d) => d.status === "PENDING_REVIEW" || d.status === "BLOCKED").length;

  return (
    <div className="min-h-screen bg-background">
      <div className="container mx-auto px-4 py-8">
        <div className="mb-6 flex items-center gap-3">
          <div className="shrink-0 rounded-lg bg-primary/10 p-2 md:p-3"><Inbox className="h-6 w-6 text-primary md:h-8 md:w-8" /></div>
          <div className="min-w-0">
            <h1 className="truncate text-2xl font-bold text-foreground md:text-4xl">訊息審核佇列</h1>
            <p className="hidden text-sm text-muted-foreground sm:block md:text-base">AI 秘書準備的訊息，老師點頭才出得去</p>
          </div>
        </div>

        <Alert className="mb-6 border-warning/30 bg-warning/10">
          <AlertDescription className="text-sm">
            M0 原型：學生、家長、內容全部虛構。系統沒有傳送功能，核准後只能複製，再由老師自己貼到 LINE。
          </AlertDescription>
        </Alert>

        <p className="mb-4 text-sm text-muted-foreground">
          需要處理 <span className="font-semibold tabular-nums text-foreground">{pending}</span> 則
        </p>

        <div className="space-y-4">
          {[...drafts].sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level)).map((d) => {
            const errors = d.rule_results.filter((r) => r.severity === "ERROR");
            const warnings = d.rule_results.filter((r) => r.severity === "WARNING");
            const isEditing = editing?.id === d.draft_id;
            const done = d.status === "COPIED" || d.status === "CANCELLED";
            return (
              <Card key={d.draft_id} className={`p-4 md:p-6 ${done ? "opacity-60" : ""}`}>
                <div className="mb-3 flex flex-wrap items-center gap-1.5">
                  <Badge variant="outline" className={LEVEL_CLASS[d.level]}>{d.level} {LEVEL_LABEL_ZH[d.level]}</Badge>
                  <Badge variant="outline">{CAPABILITY_LABEL_ZH[d.capability]}</Badge>
                  <Badge variant="outline">{AUDIENCE_LABEL[d.audience]}：{d.recipient_label}</Badge>
                  <Badge variant="outline" className={STATUS_CLASS[d.status] ?? ""}>{STATUS_LABEL[d.status]}</Badge>
                  <span className="ml-auto text-xs tabular-nums text-muted-foreground">第 {d.version} 版</span>
                </div>

                {isEditing ? (
                  <Textarea value={editing.body} onChange={(e) => setEditing({ id: d.draft_id, body: e.target.value })} className="min-h-32" />
                ) : (
                  <p className="whitespace-pre-line rounded-md bg-muted/40 p-3 text-foreground">{d.body}</p>
                )}

                {errors.length > 0 && (
                  <Alert className="mt-3 border-destructive/30 bg-destructive/10">
                    <ShieldAlert className="h-4 w-4 text-destructive" />
                    <AlertDescription>{errors.map((r) => <p key={r.code} className="text-sm">{r.message_zh}</p>)}</AlertDescription>
                  </Alert>
                )}
                {warnings.map((r) => <p key={r.code} className="mt-2 text-xs text-warning">⚠ {r.message_zh}</p>)}

                <div className="mt-3">
                  <p className="text-xs font-medium text-muted-foreground">資料證據（{d.evidence.length}）</p>
                  {d.evidence.length === 0 ? (
                    <p className="text-xs text-muted-foreground">沒有附證據</p>
                  ) : (
                    <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                      {d.evidence.map((e) => <li key={e.evidence_id}>・{e.summary_zh}（{new Date(e.observed_at).toLocaleDateString("zh-TW")}）</li>)}
                    </ul>
                  )}
                </div>

                <div className="mt-4 flex flex-wrap gap-2">
                  {isEditing ? (
                    <>
                      <Button size="sm" onClick={() => { if (act(d, { type: "EDIT", body: editing.body }, "已儲存，需要重新核准")) setEditing(null); }}>儲存</Button>
                      <Button size="sm" variant="outline" onClick={() => setEditing(null)}>取消</Button>
                    </>
                  ) : (
                    <>
                      <Button size="sm" onClick={() => act(d, { type: "APPROVE" }, "已核准")} disabled={d.status !== "PENDING_REVIEW"}>
                        <Check className="mr-1 h-4 w-4" />核准
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => setEditing({ id: d.draft_id, body: d.body })} disabled={done}>
                        <Pencil className="mr-1 h-4 w-4" />編輯
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => copy(d)} disabled={done}>
                        <ClipboardCopy className="mr-1 h-4 w-4" />複製
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => act(d, { type: "REJECT" }, "已退回")} disabled={d.status !== "PENDING_REVIEW" && d.status !== "APPROVED"}>
                        <Undo2 className="mr-1 h-4 w-4" />退回
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => act(d, { type: "CANCEL" }, "已取消")} disabled={done}>
                        <Ban className="mr-1 h-4 w-4" />不送了
                      </Button>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span tabIndex={0}>
                            <Button size="sm" variant="outline" disabled aria-label="傳送（M0 停用）"><Send className="mr-1 h-4 w-4" />傳送</Button>
                          </span>
                        </TooltipTrigger>
                        <TooltipContent>M0 沒有串接 LINE，不會傳送</TooltipContent>
                      </Tooltip>
                    </>
                  )}
                </div>

                <details className="mt-3 text-xs text-muted-foreground">
                  <summary className="cursor-pointer">紀錄（{d.history.length}）</summary>
                  <ul className="mt-1 space-y-0.5">
                    {d.history.map((h, i) => (
                      <li key={i} className="tabular-nums">
                        {new Date(h.at).toLocaleTimeString("zh-TW")} · {h.actor === "TEACHER" ? "老師" : "系統"} · {h.action} · {h.from ? STATUS_LABEL[h.from] : "—"} → {STATUS_LABEL[h.to]} · 第 {h.version} 版{h.note ? ` · ${h.note}` : ""}
                      </li>
                    ))}
                  </ul>
                </details>
              </Card>
            );
          })}
        </div>
      </div>
    </div>
  );
}
