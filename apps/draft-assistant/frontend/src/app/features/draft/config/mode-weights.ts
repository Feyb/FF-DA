/**
 * Draft mode determines which weight set is applied to the consensus aggregator,
 * NeedMultiplier, and ContextMod. Three modes are supported:
 *   - startup:  dynasty startup draft (long-horizon, age matters most)
 *   - rookie:   rookie-only draft (NFL draft capital dominant)
 *   - redraft:  single-season redraft (in-season production dominant)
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
    projection: 0.05,
  },
  rookie: {
    ktc: 0.2,
    flock: 0.0,
    flockRookie: 0.45,
    fantasycalc: 0.15,
    fpAdp: 0.1,
    ffcAdp: 0.0,
    projection: 0.1,
  },
  redraft: {
    ktc: 0.05,
    flock: 0.2,
    flockRookie: 0.05,
    fantasycalc: 0.15,
    fpAdp: 0.05,
    ffcAdp: 0.0,
    projection: 0.5,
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

/**
 * Per-mode guard rails for the WCS. BaseValue (consensus) is the anchor; every
 * other signal may only nudge it. Without these limits a mid-tier TE could
 * overtake an elite RB through stacked scarcity/need bonuses.
 *
 *   needMin/needMax: NeedMultiplier clamp
 *   cliffMax:        max tier-cliff bonus inside the bracket
 *   vnpMax:          |VNP| clamp inside the bracket
 *   bracketMin/Max:  clamp of (1 + cliff + valueDelta + runHeat + vnp)
 *   effMax:          max ± effect of EffMult (efficiency / rookie score)
 *
 * Startup is tightest (consensus value dominates). Redraft is loosest
 * (roster construction matters more in a single season).
 */
export const WCS_LIMITS: Record<
  DraftMode,
  {
    needMin: number;
    needMax: number;
    cliffMax: number;
    vnpMax: number;
    bracketMin: number;
    bracketMax: number;
    effMax: number;
  }
> = {
  startup: {
    needMin: 0.85,
    needMax: 1.15,
    cliffMax: 0.15,
    vnpMax: 0.15,
    bracketMin: 0.85,
    bracketMax: 1.25,
    effMax: 0.08,
  },
  rookie: {
    needMin: 0.9,
    needMax: 1.1,
    cliffMax: 0.15,
    vnpMax: 0.15,
    bracketMin: 0.85,
    bracketMax: 1.25,
    effMax: 0.15,
  },
  redraft: {
    needMin: 0.8,
    needMax: 1.3,
    cliffMax: 0.2,
    vnpMax: 0.2,
    bracketMin: 0.85,
    bracketMax: 1.3,
    effMax: 0.15,
  },
};

/**
 * ContextMod exponents applied to AgeMult per mode:
 *   startup → full curve (^1.0)
 *   rookie  → attenuated (^0.5), most prospects are 21-23
 *   redraft → minimal (^0.25), year-one production barely drops 27→28
 */
export const AGE_MULT_EXPONENT: Record<DraftMode, number> = {
  startup: 1.0,
  rookie: 0.5,
  redraft: 0.25,
};

/** Human-readable labels for the mode selector UI. */
export const DRAFT_MODE_LABELS: Record<DraftMode, string> = {
  startup: "Startup / Dynasty",
  rookie: "Rookie Draft",
  redraft: "Redraft / Win-now",
};
