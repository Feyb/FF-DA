import { DraftSortSource } from "./draft-sort.util";

export function sortSourceRankLabel(source: DraftSortSource): string {
  switch (source) {
    case "combinedTier":
      return "Comb. Tier";
    case "sleeperRank":
      return "Sleeper Rank";
    case "ktcRank":
      return "KTC Rank";
    case "flockRank":
      return "Flock Rank";
    case "combinedPositionalTier":
      return "Comb. Pos. Tier";
    case "adpDelta":
      return "ADP Delta";
    case "valueGap":
      return "Value Gap";
    case "fpAdpRank":
      return "FP ADP";
    case "weightedComposite":
      return "Draft ranking";
  }
}

export function sortSourceShortLabel(source: DraftSortSource): string {
  switch (source) {
    case "combinedTier":
      return "CT";
    case "sleeperRank":
      return "Slpr";
    case "ktcRank":
      return "KTC";
    case "flockRank":
      return "Flock";
    case "combinedPositionalTier":
      return "CPT";
    case "adpDelta":
      return "ΔADP";
    case "valueGap":
      return "Gap";
    case "fpAdpRank":
      return "FP";
    case "weightedComposite":
      return "WCS";
  }
}

export function adpDeltaLabel(delta: number | null): string {
  if (delta === null) return "—";
  if (delta > 0) return `+${delta}`;
  return String(delta);
}

export function adpDeltaClass(delta: number | null): string {
  if (delta === null) return "";
  if (delta > 1) return "adp-value";
  if (delta < -1) return "adp-reach";
  return "adp-neutral";
}

export function effGradeFromScore(score: number | null | undefined): string | null {
  if (score === null || score === undefined) return null;
  if (score >= 1.5) return "A+";
  if (score >= 0.75) return "A";
  if (score >= 0) return "B";
  if (score >= -0.75) return "C";
  return "D";
}

export function effGradePillClass(grade: string | null): string {
  if (!grade) return "";
  if (grade === "A+" || grade === "A") return "eff-high";
  if (grade === "B") return "eff-mid";
  if (grade === "C") return "eff-neutral";
  return "eff-low";
}
