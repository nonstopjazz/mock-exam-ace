/**
 * 寫作教練 M2 —— 老師在作文批改頁按「產生進階表達」（伺服器端）
 *
 * 由 api/analyze-writing.ts 的 mode "expression" 呼叫。放在那一支是因為 Vercel 的
 * 函式數量已經用滿（12/12），而兩者的授權模型完全一樣：登入的管理員、針對一篇作文。
 * 授權（JWT → 身分 → is_admin → 作文存在）已經由 requireEssayAccess({ adminOnly }) 做完，
 * 這裡拿到的 admin（service-role）client 是授權通過之後才交出來的。
 *
 * 🛑 與 AI 作文批改的邏輯完全分開：不讀寫 writing_analyses、不佔用批改的每日額度，
 *    只【讀】既有批改指出的錯誤原文（writing_error_findings.quote），讓模型分工。
 *
 * 一次請求最多呼叫 DeepSeek 一次（單次 16–31 秒，兩次會超過 60 秒的函式上限）：
 *
 *   請求 1  預扣額度 → 呼叫 → 驗證
 *           通過 → 落地成一份【草稿】教材 → SUCCEEDED
 *           沒通過 → 保存缺漏清單 → NEEDS_RETRY（前端自動送出請求 2）
 *   請求 2  預扣第二次 → 帶著上一次的輸出與缺漏清單請模型修正 → 驗證 → SUCCEEDED / FAILED
 *
 * 與已驗收的流程（expressionUpgrade.ts 的 generateExpressionUpgrade）相同的部分：
 * prompt（expressionMessages）、呼叫參數（EXPRESSION_CALL_OPTIONS）、驗證器
 * （validateExpressionUpgrade + minItemsForEssay）、修正指示（expressionRepairInstruction）、
 * 最多 2 次。差別只有「兩次嘗試分在兩個請求」。
 */
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { callDeepSeek, DeepSeekError, DEFAULT_MODEL, type AttemptRecord, type DeepSeekMessage } from "./deepseek.js";
import {
  expressionRepairInstruction,
  isExprOk,
  minItemsForEssay,
  validateExpressionUpgrade,
  type ExprIssue,
} from "./expressionContract.js";
import { EXPRESSION_PROMPT_VERSION, expressionInputHash, expressionMessages, type ExpressionEssayInput } from "./expressionPrompts.js";
import { EXPRESSION_CALL_OPTIONS } from "./expressionUpgrade.js";
import { redactEssayInput } from "./expressionPrivacy.js";
import type { VercelLikeResponse } from "./essayAuth.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 回應的形狀。前端依 status 決定下一步。 */
export type ExpressionGenResponse =
  | { status: "SUCCEEDED"; essay_id: string; set_id: string; attempts: number; flags: number; redactions: number }
  | { status: "NEEDS_RETRY"; essay_id: string; job_id: string; detail: string }
  | { status: "FAILED"; essay_id: string; detail: string }
  | { status: "REJECTED"; essay_id: string; code: string; detail: string };

interface ReserveOk { ok: true; job_id: string; attempt: number; retry_context: RetryContext | null; student_id: string; kind: "GENERATE" | "REGENERATE" }
interface ReserveNo { ok: false; code: string; message: string }
interface RetryContext { raw: unknown; issues: ExprIssue[] }

/** 被拒絕時的 HTTP 狀態：額度 429、狀態衝突 409、作文本身不符合 422 */
export function rejectStatus(code: string): number {
  if (code.startsWith("QUOTA_")) return 429;
  if (code === "IN_PROGRESS" || code === "EXISTS" || code === "JOB_INVALID") return 409;
  if (code === "NOT_FOUND") return 404;
  return 422;
}

/** 模型呼叫。預設是真的 DeepSeek；測試注入假的。 */
export type GenModelCaller = (messages: DeepSeekMessage[], telemetry: AttemptRecord, signal?: AbortSignal) => Promise<unknown>;

export interface ExpressionGenDeps {
  admin: SupabaseClient;
  caller: SupabaseClient;
  essayId: string;
  userId: string;
  apiKey: string;
  signal?: AbortSignal;
  body: { regenerate?: unknown; jobId?: unknown };
  /** 測試注入 */
  model?: GenModelCaller;
  env?: Record<string, string | undefined>;
}

/** 主流程。不直接寫 res，回傳 [HTTP 狀態, 內容]，方便測試。 */
export async function runExpressionGeneration(d: ExpressionGenDeps): Promise<[number, ExpressionGenResponse | { error: string }]> {
  const env = d.env ?? process.env;
  // 只有開了寫作教練的網站（GSAT）能產生。TOEIC、KIDS 沒有設定這個變數，一律拒絕。
  if (env.VITE_FEATURE_WRITING_COACH !== "on") {
    return [403, { error: "寫作教練目前沒有開啟" }];
  }
  const kind = d.body.regenerate === true ? "REGENERATE" : "GENERATE";
  const jobId = typeof d.body.jobId === "string" && UUID.test(d.body.jobId) ? d.body.jobId : null;
  if (d.body.jobId !== undefined && d.body.jobId !== null && !jobId) {
    return [400, { error: "jobId 格式不正確" }];
  }

  // ── 預扣：以老師身分呼叫，資料庫的 is_admin() 再擋一次；額度、重複、作文狀態都在這裡判斷 ──
  const { data: rv, error: rvErr } = await d.caller.rpc("writing_expression_gen_reserve", {
    p_essay_id: d.essayId, p_kind: kind, p_job_id: jobId,
  });
  if (rvErr) {
    console.error("[expression] reserve 失敗:", rvErr.message);
    return [rvErr.code === "42501" ? 403 : 500, { error: rvErr.code === "42501" ? "沒有執行這項操作的權限" : "無法確認使用額度" }];
  }
  const reserve = rv as ReserveOk | ReserveNo;
  if (reserve.ok !== true) {
    const no = reserve as ReserveNo;
    return [rejectStatus(no.code), { status: "REJECTED", essay_id: d.essayId, code: no.code, detail: no.message }];
  }

  // 從這裡開始已經預扣了一次。任何意外都必須把工作結束掉，否則這篇作文會被鎖住。
  const telemetry: AttemptRecord = { attempt: reserve.attempt, isRepair: false, offsetMs: 0, latencyMs: 0, outcome: "OK" as AttemptRecord["outcome"] };
  const finish = async (status: "SUCCEEDED" | "NEEDS_RETRY" | "FAILED", extra: { set?: string; error?: string; ctx?: RetryContext } = {}) => {
    const { error } = await d.admin.rpc("writing_expression_gen_finish", {
      p_job_id: reserve.job_id, p_status: status, p_set_id: extra.set ?? null, p_error: extra.error ?? null,
      p_retry_context: extra.ctx ?? null, p_prompt_tokens: telemetry.promptTokens ?? 0,
      p_completion_tokens: telemetry.completionTokens ?? 0, p_prompt_version: EXPRESSION_PROMPT_VERSION,
    });
    if (error) console.error("[expression] finish 失敗:", error.message);
  };

  try {
    const loaded = await loadEssay(d.admin, d.essayId, reserve.student_id);
    if ("error" in loaded) {
      await finish("FAILED", { error: loaded.error });
      return [422, { status: "FAILED", essay_id: d.essayId, detail: loaded.error }];
    }
    const { essay, textId, redactions } = loaded;

    const messages = expressionMessages(essay);
    const ctx = reserve.retry_context;
    if (reserve.attempt > 1 && ctx && Array.isArray(ctx.issues)) {
      telemetry.isRepair = true;
      messages.push(
        { role: "assistant", content: JSON.stringify(ctx.raw) },
        { role: "user", content: expressionRepairInstruction(ctx.issues) },
      );
    }

    const model = DEFAULT_MODEL;
    const callModel: GenModelCaller = d.model ?? ((msgs, tel, signal) =>
      callDeepSeek(msgs, { apiKey: d.apiKey, model, signal, telemetry: tel, ...EXPRESSION_CALL_OPTIONS }));

    let raw: unknown;
    try {
      raw = await callModel(messages, telemetry, d.signal);
    } catch (err) {
      const aborted = d.signal?.aborted === true;
      const retriable = aborted || (err instanceof DeepSeekError ? err.retriable : false);
      const detail = aborted ? "DeepSeek 回應太慢，這一次已中止" : err instanceof Error ? err.message : "DeepSeek 呼叫失敗";
      if (retriable && reserve.attempt < 2) {
        await finish("NEEDS_RETRY", { error: detail });
        return [200, { status: "NEEDS_RETRY", essay_id: d.essayId, job_id: reserve.job_id, detail }];
      }
      await finish("FAILED", { error: detail });
      return [502, { status: "FAILED", essay_id: d.essayId, detail }];
    }

    const result = validateExpressionUpgrade(raw, essay.content, { minItems: minItemsForEssay(essay.content) });
    if (!isExprOk(result)) {
      const detail = `產生的內容沒有通過品質檢查（${result.issues.length} 項）`;
      if (reserve.attempt < 2) {
        await finish("NEEDS_RETRY", { error: detail, ctx: { raw, issues: result.issues.slice(0, 40) } });
        return [200, { status: "NEEDS_RETRY", essay_id: d.essayId, job_id: reserve.job_id, detail }];
      }
      await finish("FAILED", { error: detail });
      return [422, { status: "FAILED", essay_id: d.essayId, detail: `${detail}。可以明天再試，或改用其他作文。` }];
    }

    // 重新產生、或者同一份輸入已經有（被封存的）版本：input_hash 加上這次工作的 id，
    // 一定建立【新的一份草稿】，不會讀回舊版本，也不會改到任何既有版本。
    const baseHash = expressionInputHash(essay, model);
    const { data: same } = await d.admin.from("writing_expression_sets").select("id").eq("essay_id", d.essayId).eq("input_hash", baseHash).maybeSingle();
    const inputHash = kind === "REGENERATE" || same
      ? createHash("sha256").update(`${baseHash}:regen:${reserve.job_id}`).digest("hex")
      : baseHash;

    const { data: landed, error: landErr } = await d.admin.rpc("writing_expression_record_generation", {
      p_payload: {
        essay_id: d.essayId, text_id: textId, created_by: d.userId,
        provenance: {
          provider: "deepseek", model, prompt_version: EXPRESSION_PROMPT_VERSION,
          schema_version: result.value.schema_version, input_hash: inputHash,
          generated_at: new Date().toISOString(), attempts: reserve.attempt,
        },
        output: result.value, flags: result.flags,
      },
    });
    if (landErr || !landed) {
      console.error("[expression] 落地失敗:", landErr?.message);
      await finish("FAILED", { error: "教材存檔失敗" });
      return [500, { status: "FAILED", essay_id: d.essayId, detail: "教材存檔失敗，請稍後再試" }];
    }
    const setId = (landed as { set_id: string }).set_id;
    await finish("SUCCEEDED", { set: setId });
    return [200, { status: "SUCCEEDED", essay_id: d.essayId, set_id: setId, attempts: reserve.attempt, flags: result.flags.length, redactions }];
  } catch (err) {
    console.error("[expression] 未預期的錯誤:", err instanceof Error ? err.message : err);
    await finish("FAILED", { error: "產生過程發生未預期的錯誤" });
    return [500, { status: "FAILED", essay_id: d.essayId, detail: "產生過程發生未預期的錯誤，請稍後再試" }];
  }
}

/** 讀作文與既有批改的錯誤原文，並去識別化。只讀，不寫。 */
async function loadEssay(admin: SupabaseClient, essayId: string, studentId: string):
  Promise<{ essay: ExpressionEssayInput; textId: string; redactions: number } | { error: string }> {
  const [{ data: sub }, { data: text }, { data: findings }] = await Promise.all([
    admin.from("writing_submissions").select("title, essay_topic, student_id").eq("id", essayId).maybeSingle(),
    admin.from("writing_texts").select("id, content").eq("essay_id", essayId).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    admin.from("writing_error_findings").select("quote").eq("essay_id", essayId).order("finding_index", { ascending: true }).limit(60),
  ]);
  if (!sub || sub.student_id !== studentId) return { error: "作文與學生資料不一致" };
  if (!text?.content?.trim()) return { error: "這篇作文沒有文字內容" };

  // 學生自己的識別資料：只用來把它從作文裡遮掉，不會送出去
  const names: string[] = [];
  const { data: u } = await admin.auth.admin.getUserById(studentId);
  const meta = (u?.user?.user_metadata ?? {}) as Record<string, unknown>;
  for (const k of ["full_name", "name", "display_name"]) if (typeof meta[k] === "string") names.push(meta[k] as string);
  const { data: profiles } = await admin.from("user_profiles").select("display_name").eq("user_id", studentId);
  for (const p of profiles ?? []) if (typeof p.display_name === "string") names.push(p.display_name);

  const { essay, redactions } = redactEssayInput({
    title: sub.title ?? "",
    topic: sub.essay_topic ?? null,
    content: text.content,
    knownErrorQuotes: (findings ?? []).map((f) => String(f.quote ?? "")).filter(Boolean),
    levelHint: null,
  }, names);
  return { essay, textId: text.id, redactions };
}

/** analyze-writing 用的薄包裝：把結果寫進 res */
export async function handleExpressionMode(d: ExpressionGenDeps, res: VercelLikeResponse) {
  const [status, body] = await runExpressionGeneration(d);
  return res.status(status).json(body);
}
