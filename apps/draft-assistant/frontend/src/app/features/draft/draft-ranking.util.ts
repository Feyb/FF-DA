import { DraftPlayerRow, TierSource } from "../../core/models";
import { resolveTier as resolveTierUtil } from "../../core/utils/tier-resolution.util";

export type DraftValueSource = "ktcValue" | "averageRank";

export function resolveDraftTier(row: DraftPlayerRow, tierSrc: TierSource): number {
  const ktcTier = row.positionalTier ?? row.overallTier ?? null;
  // Prospects are missing from Flock's veteran rankings, so their rookie tier stands in.
  const flockTier =
    row.flockAveragePositionalTier ?? row.flockAverageTier ?? row.flockRookieTier ?? null;

  if (tierSrc === "flock" && flockTier === null) {
    return ktcTier ?? Number.MAX_SAFE_INTEGER;
  }

  return resolveTierUtil(ktcTier, flockTier, tierSrc) ?? Number.MAX_SAFE_INTEGER;
}
