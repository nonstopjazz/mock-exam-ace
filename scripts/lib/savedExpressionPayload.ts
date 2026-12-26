/**
 * 從 eval 資料夾裡【已保存】的生成結果，組出 writing_expression_record_generation 的 payload。
 * 本機驗收（writing-coach-local-acceptance.ts）與正式站驗收匯入（writing-coach-canary.ts）共用，
 * 兩邊落地的內容才會一模一樣。不呼叫 AI。
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { isExprOk, minItemsForEssay, validateExpressionUpgrade } from "../../api/_lib/expressionContract";
import { HOLDOUT_ESSAYS } from "../eval/expression-essays-holdout";
import type { EvalEssay } from "../eval/expression-essays";

export const HOLDOUT_RESULTS = "docs/ai-teaching/eval/2026-12-26-m1.2-holdout/results.json";

export interface SavedPayload {
  id: string;
  essay: EvalEssay;
  /** 沒有任何一次嘗試通過目前的驗證器時為 null */
  body: { output: unknown; flags: unknown[]; provenance: Record<string, unknown> } | null;
}

export function savedPayloads(resultsPath = HOLDOUT_RESULTS): SavedPayload[] {
  const saved = JSON.parse(readFileSync(resultsPath, "utf8")) as {
    summary: { prompt_version: string };
    results: { id: string; attempts: { attempt: number; raw?: unknown; servedModel?: string }[] }[];
  };
  return saved.results.map((r) => {
    const essay = HOLDOUT_ESSAYS.find((e) => e.id === r.id);
    if (!essay) throw new Error(`找不到作文 ${r.id}`);
    const minItems = minItemsForEssay(essay.content);
    for (const a of r.attempts) {
      if (a.raw === undefined) continue;
      const v = validateExpressionUpgrade(a.raw, essay.content, { minItems });
      if (!isExprOk(v)) continue;
      return {
        id: r.id, essay,
        body: {
          output: v.value, flags: v.flags as unknown[],
          provenance: {
            provider: "deepseek", model: a.servedModel ?? "deepseek-chat", prompt_version: saved.summary.prompt_version,
            schema_version: (v.value as { schema_version: string }).schema_version,
            input_hash: createHash("sha256").update(`${saved.summary.prompt_version}\n${essay.content}`).digest("hex"),
            generated_at: "2026-12-26T00:00:00Z", attempts: a.attempt,
          },
        },
      };
    }
    return { id: r.id, essay, body: null };
  });
}
