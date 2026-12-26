/**
 * Writing Expression Upgrade —— 生成流程（伺服器端）
 *
 *   快取查詢 → 呼叫 DeepSeek → 驗證 →（失敗就帶缺漏清單重試一次）→ 回傳結果與來源資訊
 *
 * 為什麼不直接用 deepseek.ts 的 runValidatedPass：
 *   它的 validate 型別綁死在 analysisContract 的 ValidationIssueKind（作文分析的
 *   canonical node 語彙），而且直接呼叫 callDeepSeek、無法注入。這一支需要
 *   (1) 自己的缺漏種類、(2) 可以注入假的模型呼叫，讓 M0 在【不呼叫付費 API】的
 *   前提下完整測試重試與失敗路徑。重用的部分：callDeepSeek（HTTP、逾時、錯誤分類）
 *   與 DEFAULT_MODEL。
 *
 * 🛑 這一層不碰資料庫。快取與落地由呼叫端（未來的 API endpoint / worker）
 *    透過 ExpressionCache 介面提供——M0 只有記憶體版與測試用版本。
 */

import { callDeepSeek, DeepSeekError, DEFAULT_MODEL, type DeepSeekMessage } from "./deepseek.js";
import {
  expressionRepairInstruction,
  isExprOk,
  minItemsForEssay,
  validateExpressionUpgrade,
  type ExprIssue,
  type ExpressionUpgradeOutput,
  type QualityFlag,
} from "./expressionContract.js";
import {
  EXPRESSION_PROMPT_VERSION,
  expressionInputHash,
  expressionMessages,
  type ExpressionEssayInput,
} from "./expressionPrompts.js";

/** 模型呼叫。預設是 callDeepSeek；測試注入假的。 */
export type ModelCaller = (messages: DeepSeekMessage[], opts: { model: string; signal?: AbortSignal }) => Promise<unknown>;

/** 一次生成的來源資訊。全部寫進資料庫，讓每一句改寫都追得到出處。 */
export interface ExpressionProvenance {
  essay_id: string;
  student_id: string;
  /** writing_texts.id —— 作文可能被修改過，要記住是哪一版內容 */
  text_id: string;
  provider: "deepseek";
  model: string;
  prompt_version: string;
  schema_version: string;
  input_hash: string;
  generated_at: string;
  attempts: number;
}

export type ExpressionRunResult =
  | { status: "OK"; fromCache: boolean; output: ExpressionUpgradeOutput; flags: QualityFlag[]; provenance: ExpressionProvenance }
  | { status: "FAILED"; reason: "VALIDATION" | "MODEL_ERROR"; detail: string; issues: ExprIssue[]; attempts: number; input_hash: string };

export interface CachedExpression {
  output: ExpressionUpgradeOutput;
  flags: QualityFlag[];
  provenance: ExpressionProvenance;
}

/**
 * 快取／重複生成防護。正式版由資料庫的 UNIQUE (essay_id, input_hash) 實作：
 * 第二次請求在 INSERT 時撞到唯一鍵，直接讀回既有那一筆。
 */
export interface ExpressionCache {
  get(essayId: string, inputHash: string): Promise<CachedExpression | null>;
  put(essayId: string, inputHash: string, value: CachedExpression): Promise<void>;
}

export class MemoryExpressionCache implements ExpressionCache {
  private readonly store = new Map<string, CachedExpression>();
  async get(essayId: string, inputHash: string) { return this.store.get(`${essayId}:${inputHash}`) ?? null; }
  async put(essayId: string, inputHash: string, value: CachedExpression) { this.store.set(`${essayId}:${inputHash}`, value); }
}

/**
 * 呼叫參數。maxTokens 12000：2026-12-26 評估中單次輸出最長已到 7,386，8000 太接近上限（見 07_DEEPSEEK_EVAL.md）。
 * 評估腳本也用這組參數，確保量到的就是正式版的行為。
 */
export const EXPRESSION_CALL_OPTIONS = { temperature: 0.4, maxTokens: 12000 } as const;

const defaultCaller = (apiKey: string): ModelCaller => (messages, opts) =>
  callDeepSeek(messages, { apiKey, model: opts.model, signal: opts.signal, ...EXPRESSION_CALL_OPTIONS });

export async function generateExpressionUpgrade(args: {
  essay: ExpressionEssayInput;
  ids: { essayId: string; studentId: string; textId: string };
  cache: ExpressionCache;
  /** 不給就用真的 DeepSeek（需要 apiKey）。M0 的測試一律注入假的。 */
  caller?: ModelCaller;
  apiKey?: string;
  model?: string;
  signal?: AbortSignal;
  /** 總嘗試次數（含第一次）。預設 2：一次原始 + 一次修正 */
  maxAttempts?: number;
  /** 強制重新生成（老師按「重新產生」）。仍然會更新快取。 */
  force?: boolean;
  now?: () => Date;
}): Promise<ExpressionRunResult> {
  const model = args.model ?? DEFAULT_MODEL;
  const inputHash = expressionInputHash(args.essay, model);

  if (!args.force) {
    const hit = await args.cache.get(args.ids.essayId, inputHash);
    if (hit) return { status: "OK", fromCache: true, ...hit };
  }

  let caller = args.caller;
  if (!caller) {
    if (!args.apiKey) throw new Error("沒有注入 caller 時必須提供 apiKey");
    caller = defaultCaller(args.apiKey);
  }

  const messages = expressionMessages(args.essay);
  const minItems = minItemsForEssay(args.essay.content);
  const maxAttempts = args.maxAttempts ?? 2;
  let lastIssues: ExprIssue[] = [];
  let lastDetail = "";

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    let raw: unknown;
    try {
      raw = await caller(messages, { model, signal: args.signal });
    } catch (err) {
      lastDetail = err instanceof Error ? err.message : "模型呼叫失敗";
      const retriable = err instanceof DeepSeekError ? err.retriable : false;
      if (!retriable || attempt === maxAttempts) {
        return { status: "FAILED", reason: "MODEL_ERROR", detail: lastDetail, issues: [], attempts: attempt, input_hash: inputHash };
      }
      continue;
    }

    const result = validateExpressionUpgrade(raw, args.essay.content, { minItems });
    if (isExprOk(result)) {
      const provenance: ExpressionProvenance = {
        essay_id: args.ids.essayId,
        student_id: args.ids.studentId,
        text_id: args.ids.textId,
        provider: "deepseek",
        model,
        prompt_version: EXPRESSION_PROMPT_VERSION,
        schema_version: result.value.schema_version,
        input_hash: inputHash,
        generated_at: (args.now?.() ?? new Date()).toISOString(),
        attempts: attempt,
      };
      const value: CachedExpression = { output: result.value, flags: result.flags, provenance };
      await args.cache.put(args.ids.essayId, inputHash, value);
      return { status: "OK", fromCache: false, ...value };
    }

    lastIssues = result.issues;
    lastDetail = `驗證失敗（${result.issues.length} 項）`;
    // 修正：把模型上一次的輸出與缺漏清單一起餵回去，而不是從零重寫
    messages.push(
      { role: "assistant", content: JSON.stringify(raw) },
      { role: "user", content: expressionRepairInstruction(result.issues) },
    );
  }

  return { status: "FAILED", reason: "VALIDATION", detail: lastDetail, issues: lastIssues, attempts: maxAttempts, input_hash: inputHash };
}
