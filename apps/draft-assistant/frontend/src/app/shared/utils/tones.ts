/** Shared Tailwind colors for scores, grades and injuries. Position and tier colors use `data-pos` / `data-tier`. */

export function scoreTone(score: number | null): string {
  if (score === null) return "bg-line-subtle text-ink-secondary";
  if (score >= 90) return "bg-success-bold-bg text-success-strong";
  if (score >= 55) return "bg-caution-bg text-caution-fg";
  return "bg-surface-muted text-ink-faint";
}

export function adpDeltaTone(delta: number | null): string {
  if (delta === null) return "";
  if (delta > 1) return "text-success";
  if (delta < -1) return "text-danger";
  return "text-ink-faint";
}

const OUT = "border-danger-border bg-danger-bg text-danger-fg";
const DOUBTFUL = "border-warning-border bg-warning-bg text-warning-fg";
const QUESTIONABLE = "border-caution-border bg-caution-bg text-caution-fg";

const INJURIES: Record<string, { label: string; tone: string }> = {
  IR: { label: "IR", tone: OUT },
  PUP: { label: "PUP", tone: OUT },
  OUT: { label: "Out", tone: OUT },
  O: { label: "Out", tone: OUT },
  DOUBTFUL: { label: "Dbt", tone: DOUBTFUL },
  D: { label: "Dbt", tone: DOUBTFUL },
  QUESTIONABLE: { label: "Q", tone: QUESTIONABLE },
  Q: { label: "Q", tone: QUESTIONABLE },
};

export function injuryBadge(status: string | null): { label: string; tone: string } | null {
  return INJURIES[status?.toUpperCase() ?? ""] ?? null;
}

/** Letter grades: A is good, B fair, C neutral, the rest poor. */
export function gradeTone(grade: string): string {
  if (grade.startsWith("A")) return "bg-success-bold-bg text-success-strong";
  if (grade === "B") return "bg-caution-bg text-caution-fg";
  return grade === "C" ? "" : "bg-danger-bg text-danger-fg";
}
