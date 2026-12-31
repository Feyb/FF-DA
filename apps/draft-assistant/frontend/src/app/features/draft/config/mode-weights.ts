/**
 * Draft mode determines which weight set is applied to the consensus aggregator,
 * and the NeedMultiplier. Three modes are supported:
 *   - startup:  dynasty startup draft (dynasty values)
 *   - rookie:   rookie-only draft (rookie rankings)
 *   - redraft:  single-season redraft (redraft values and ADP)
 */
export type DraftMode = "startup" | "rookie" | "redraft";

/**
 * Per-source weights for the consensus aggregator.
 * Keys must match the `source` strings used in ConsensusInput observations.
 * Weights are renormalized per-player after dropping missing sources —
 * they do not need to sum to 1.
 */
export const SOURCE_WEIGHTS: Record<DraftMode, Record<string, number>> = {
  startup: {
    ktc: 0.3,
    flock: 0.2, // veteran rank (flock main)
    flockRookie: 0.05,
    fantasycalc: 0.25,
    fpAdp: 0.2,
    ffcAdp: 0.0,
  },
  rookie: {
    ktc: 0.2,
    flock: 0.0,
    flockRookie: 0.45,
    fantasycalc: 0.15,
    fpAdp: 0.1,
    ffcAdp: 0.0,
  },
  redraft: {
    // KTC, Flock and FantasyPros are dynasty rankings and say nothing about one season.
    fantasycalc: 0.5,
    ffcAdp: 0.5,
  },
};

/**
 * NeedMultiplier mode weights.
 *   alpha: unfilled-starter gain
 *   beta:  stacked-at-position penalty
 *   gamma: stack synergy bonus (QB + pass-catcher already on roster)
 *   delta: bye-cluster penalty
 */
export const NEED_WEIGHTS: Record<
  DraftMode,
  { alpha: number; beta: number; gamma: number; delta: number }
> = {
  startup: { alpha: 0.25, beta: 0.3, gamma: 0.05, delta: 0.0 },
  rookie: { alpha: 0.15, beta: 0.1, gamma: 0.0, delta: 0.0 },
  redraft: { alpha: 0.35, beta: 0.2, gamma: 0.08, delta: 0.05 },
};

/** Clamp of the need multiplier per mode; redraft allows most, startup least. */
export const NEED_LIMITS: Record<DraftMode, { needMin: number; needMax: number }> = {
  startup: { needMin: 0.85, needMax: 1.15 },
  rookie: { needMin: 0.9, needMax: 1.1 },
  redraft: { needMin: 0.8, needMax: 1.3 },
};

/** Human-readable labels for the mode selector UI. */
export const DRAFT_MODE_LABELS: Record<DraftMode, string> = {
  startup: "Startup / Dynasty",
  rookie: "Rookie Draft",
  redraft: "Redraft / Win-now",
};
