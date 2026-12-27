import { useCallback, useEffect, useState } from "react";
import { AlertCircle, Loader2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { TeacherExpressionReview, type TeacherActions } from "./TeacherExpressionReview";
import { labStateFromSetJson, writingCoachApi, type EssayCoachStatus } from "@/lib/ai-teaching/writingCoachApi";
import type { LabState } from "@/lib/ai-teaching/expressionLabStore";

/**
 * 一篇作文的寫作教練審核區：版本切換 → 審核、挑選、推薦、學生預覽、LINE 草稿、發布。
 *
 * 原本是 /admin/writing-coach/:essayId 整頁；現在放進作文批改頁的「進階表達法」頁籤，
 * 讓老師在同一篇作文裡做完所有教學工作。元件（TeacherExpressionReview）與 RPC 都沒變。
 *
 * setId：要看的版本（null＝預設：已發布優先，其次最新草稿）。由呼叫端放在網址（?set=）。
 * reloadKey：外面產生了新草稿時加一，這裡重新讀。
 */
export function TeacherCoachWorkspace({ essayId, setId, onPickSet, reloadKey = 0 }: {
  essayId: string;
  setId: string | null;
  onPickSet: (setId: string | null) => void;
  reloadKey?: number;
}) {
  const [state, setState] = useState<LabState | null>(null);
  const [versions, setVersions] = useState<EssayCoachStatus["sets"]>([]);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const [byId, status] = await Promise.all([
        setId ? writingCoachApi.adminGetSet(setId) : Promise.resolve(null),
        writingCoachApi.essayStatus(essayId).catch(() => null),
      ]);
      // 指定的版本不屬於這篇作文時，退回預設（已發布優先，其次最新草稿）
      const j = byId && byId.essay_id === essayId ? byId : await writingCoachApi.adminGet(essayId);
      setVersions(status?.sets ?? []);
      if (!j) { setMissing(true); setState(null); return; }
      setMissing(false);
      setState(labStateFromSetJson(j));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [essayId, setId]);
  // reloadKey 改變時也要重讀
  useEffect(() => { void load(); }, [load, reloadKey]);

  /** 每個動作：呼叫 RPC → 成功後重新讀一次（以資料庫為準，不在前端猜結果） */
  const run = useCallback((p: Promise<unknown>) => p.then(load), [load]);
  const cur = state?.set.set_id ?? "";
  const actions: TeacherActions = {
    updateVariant: (id, patch) => run(writingCoachApi.updateVariant(id, patch)),
    addVariant: (itemId, f) => run(writingCoachApi.addVariant(itemId, f)),
    markVariant: (id, sel, del) => run(writingCoachApi.mark("VARIANT", id, sel, del)),
    markLearnable: (id, sel, del) => run(writingCoachApi.mark("LEARNABLE", id, sel, del)),
    publish: (note) => run(writingCoachApi.publish(cur, note)),
    unpublish: () => run(writingCoachApi.unpublish(cur)),
    recommend: (type, id, p) => run(writingCoachApi.recommend(type, id, p)),
    recommendation: {
      setPriority: (id, p) => run(writingCoachApi.updateRecommendation(id, { priority: p })),
      unrecommend: (id) => run(writingCoachApi.unrecommend(id)),
      move: (id, dir) => run(writingCoachApi.moveRecommendation(id, dir)),
      update: (id, patch) => run(writingCoachApi.updateRecommendation(id, patch)),
    },
    clearFactCheck: (id, note) => run(writingCoachApi.clearFactCheck(id, note)),
  };

  if (error) {
    return (
      <Alert variant="destructive">
        <AlertCircle className="h-4 w-4" />
        <AlertDescription className="flex flex-wrap items-center gap-3">
          <span>教材讀取失敗：{error}</span>
          <Button variant="outline" size="sm" onClick={() => void load()}>重新載入</Button>
        </AlertDescription>
      </Alert>
    );
  }
  if (missing) {
    return (
      <Card className="p-6">
        <div className="py-12 text-center text-muted-foreground">
          <p>這篇作文還沒有進階表達教材</p>
          <p className="mt-2 text-sm">按上面的「產生進階表達」，AI 會產生一份草稿給你審核。</p>
        </div>
      </Card>
    );
  }
  if (!state) {
    return <Card className="p-6"><div className="flex justify-center py-12"><Loader2 className="h-12 w-12 animate-spin text-primary" /></div></Card>;
  }
  return (
    <>
      <VersionBar versions={versions} current={state.set.set_id} onPick={onPickSet} />
      <TeacherExpressionReview key={state.set.set_id} state={state} actions={actions} />
    </>
  );
}

const VERSION_LABEL = { DRAFT: "草稿", PUBLISHED: "已發布", ARCHIVED: "已封存" } as const;

/** 目前版本的狀態說明；一篇作文有多個版本時（重新產生過）可以切換。 */
function VersionBar({ versions, current, onPick }: {
  versions: EssayCoachStatus["sets"]; current: string; onPick: (setId: string) => void;
}) {
  const cur = versions.find((v) => v.set_id === current);
  return (
    <Card className="mb-6 p-4 md:p-6">
      <p className="font-semibold text-foreground">
        {versions.length > 1 ? `這篇作文有 ${versions.length} 個版本` : "教材版本"}
      </p>
      <p className="mt-1 text-sm text-muted-foreground">
        {cur?.status === "ARCHIVED"
          ? "這是已封存的舊版本，只能查看。"
          : cur?.status === "PUBLISHED"
            ? "學生目前在自己作文頁的「進階表達法」看到的是這個版本。要修改請先取消發布。"
            : "草稿：審核、挑選並發布之後，學生才會在作文頁的「進階表達法」看到。發布時會取代目前已發布的版本。"}
      </p>
      {versions.length > 1 ? (
        <div className="mt-4 flex flex-wrap gap-2">
          {versions.map((v, i) => (
            <Button key={v.set_id} size="sm" variant={v.set_id === current ? "default" : "outline"} onClick={() => onPick(v.set_id)}>
              版本 {versions.length - i}・{VERSION_LABEL[v.status]}
              <span className="hidden sm:inline">・{new Date(v.created_at).toLocaleDateString("zh-TW")}</span>
            </Button>
          ))}
        </div>
      ) : null}
    </Card>
  );
}
