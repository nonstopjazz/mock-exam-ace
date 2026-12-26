import { Badge } from "@/components/ui/badge";
import {
  PROFICIENCY_LABEL_ZH,
  UPGRADE_TYPE_LABEL_ZH,
  type ProficiencyLevel,
  type UpgradeType,
} from "@/lib/ai-teaching/expressionContract";
import { BANK_STATUS_LABEL_ZH, type BankStatus } from "@/lib/ai-teaching/expressionBank";

/**
 * 進階表達法共用的小元件。
 *
 * 顏色一律用既有 token 的 /10 底色 + /20 邊框（設計系統的招牌做法），
 * 不新增任何色票——七種類型對到七個既有語意色。
 */

const TYPE_CLASS: Record<UpgradeType, string> = {
  LEXICAL: "bg-muted text-muted-foreground border-border",
  COLLOCATION: "bg-primary/10 text-primary border-primary/20",
  STRUCTURAL: "bg-secondary/10 text-secondary border-secondary/20",
  RHETORICAL: "bg-accent/10 text-accent border-accent/20",
  IDEA_DEVELOPMENT: "bg-explorer/10 text-explorer border-explorer/20",
  CONCISION: "bg-success/10 text-success border-success/20",
  COHERENCE: "bg-treasure/10 text-treasure border-treasure/20",
};

export function UpgradeTypeBadge({ type }: { type: UpgradeType }) {
  return (
    <Badge variant="outline" className={`shrink-0 font-medium ${TYPE_CLASS[type]}`}>
      {UPGRADE_TYPE_LABEL_ZH[type]}
    </Badge>
  );
}

export function LevelBadge({ level }: { level: ProficiencyLevel }) {
  return (
    <Badge variant="outline" className="shrink-0 tabular-nums" title={PROFICIENCY_LABEL_ZH[level]}>
      {level}
      <span className="ml-1 hidden text-muted-foreground sm:inline">{PROFICIENCY_LABEL_ZH[level]}</span>
    </Badge>
  );
}

const STATUS_CLASS: Record<BankStatus, string> = {
  EXPOSED: "bg-muted text-muted-foreground border-border",
  SAVED: "bg-primary/10 text-primary border-primary/20",
  PRACTICED: "bg-secondary/10 text-secondary border-secondary/20",
  APPLIED: "bg-accent/10 text-accent border-accent/20",
  MASTERED: "bg-success/10 text-success border-success/20",
};

export function BankStatusBadge({ status }: { status: BankStatus }) {
  return (
    <Badge variant="outline" className={`shrink-0 ${STATUS_CLASS[status]}`}>
      {BANK_STATUS_LABEL_ZH[status]}
    </Badge>
  );
}

/** 「你的原句」區塊：學生與老師兩端共用 */
export function SourceQuote({ quote, label = "你的原句" }: { quote: string; label?: string }) {
  return (
    <div className="rounded-md border-l-4 border-muted-foreground/30 bg-muted/40 px-3 py-2">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="mt-0.5 break-words text-foreground">{quote}</p>
    </div>
  );
}

/** 保留原意／發展觀點的提示 */
export function MeaningNote({ preserves, extendsIdea, note }: { preserves: boolean; extendsIdea: boolean; note: string | null }) {
  if (preserves) return <p className="text-xs text-muted-foreground">✓ 完全保留原意</p>;
  return (
    <p className="text-xs text-warning">
      {extendsIdea ? "＋ 發展了原本的觀點" : "≈ 意思有調整"}
      {note ? `：${note}` : ""}
    </p>
  );
}

/** 「老師推薦／必學」標記：學生端與老師端共用，學生一眼就能分辨 */
export function RecommendationBadge({ priority }: { priority: "MUST_LEARN" | "RECOMMENDED" | null | undefined }) {
  if (!priority) return null;
  return priority === "MUST_LEARN" ? (
    <Badge variant="outline" className="shrink-0 border-accent/20 bg-accent/10 font-medium text-accent">必學</Badge>
  ) : (
    <Badge variant="outline" className="shrink-0 border-primary/20 bg-primary/10 font-medium text-primary">老師推薦</Badge>
  );
}
