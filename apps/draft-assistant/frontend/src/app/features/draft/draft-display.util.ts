import { DraftSortSource } from "./draft-sort.util";

const SORT_LABELS: Record<DraftSortSource, { long: string; short: string }> = {
  combinedTier: { long: "Comb. Tier", short: "CT" },
  sleeperRank: { long: "Sleeper Rank", short: "Slpr" },
  ktcRank: { long: "KTC Rank", short: "KTC" },
  flockRank: { long: "Flock Rank", short: "Flock" },
  combinedPositionalTier: { long: "Comb. Pos. Tier", short: "CPT" },
  adpDelta: { long: "ADP Delta", short: "ΔADP" },
  valueGap: { long: "Value Gap", short: "Gap" },
  fpAdpRank: { long: "FP Rank", short: "FP" },
  weightedComposite: { long: "Draft ranking", short: "WCS" },
};

export const sortSourceRankLabel = (source: DraftSortSource): string => SORT_LABELS[source].long;
export const sortSourceShortLabel = (source: DraftSortSource): string => SORT_LABELS[source].short;

export function adpDeltaLabel(delta: number | null): string {
  if (delta === null) return "—";
  if (delta > 0) return `+${delta}`;
  return String(delta);
}

export function effGradeFromScore(score: number | null | undefined): string | null {
  if (score === null || score === undefined) return null;
  if (score >= 1.5) return "A+";
  if (score >= 0.75) return "A";
  if (score >= 0) return "B";
  if (score >= -0.75) return "C";
  return "D";
}
