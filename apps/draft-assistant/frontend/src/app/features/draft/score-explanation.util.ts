/**
 * Score-explanation utility: turns the ranking signals into a short, human-readable
 * "why this pick?" string.
 *
 * Reasons come first and name what the draft score uses (waiting cost, roster need,
 * stack, bye week) or what the draft board shows (tier, falling, position run). Facts
 * such as age, draft capital, efficiency and injuries follow after "Info", because they
 * do not change the score (REQ-EX-02).
 */

import type { DraftMode } from "./config/mode-weights";

export interface ExplanationSignals {
  baseValue: number | null;
  baseValueDivergence: number | null;
  pAvailAtNext: number | null;
  /** Part of the score: 0 to 0.15 for a position that gets worse until the next pick. */
  waitingBonus: number;
  /** Expected value of the best player at the position at the user's next pick. */
  valueIfWaiting: number | null;
  /** Overall ranking tier, 1 = best. */
  tier: number | null;
  /** True when no other undrafted player at the position is in this tier. */
  lastInTier: boolean;
  /** Pick number at which the player is usually drafted. */
  expectedPick: number | null;
  /** Current pick number when the explanation was generated. */
  currentPickNumber: number;
  /** Player age (for age-curve templates). */
  age: number | null;
  /** Player position. */
  position: "QB" | "RB" | "WR" | "TE";
  /** Number of position picks in the trailing run-window. */
  positionRunCount: number;
  /** Run-window size (for the count denominator). */
  positionRunWindow: number;
  /** NeedMultiplier for this player (from roster analysis). */
  needMultiplier?: number;
  /** Active draft mode. */
  draftMode?: DraftMode;
  /** Bye-week cluster flag (3+ of the user's picks share this player's bye week). */
  byeWeekCluster?: boolean;
  /** NFL draft round (1-7; 8 = UDFA). Null for veterans. */
  nflRound?: number | null;
  /** Efficiency score z-composite (position-normalized). */
  effScore?: number | null;
  /** Position-specific display stats for efficiency template. */
  effDisplayStats?: {
    wopr?: number;
    yprr?: number;
    cpoe?: number;
    weightedOpportunity?: number;
  } | null;
  /** QB name on the user's roster that shares this player's team (pass-catchers only). */
  stackSynergyQbName?: string | null;
  /** Number of Sleeper adds for this player in the last 24 h (null = not in top-100). */
  trendingAdds?: number | null;
  /** Active Sleeper injury designation string (e.g. "Questionable", "Out", "IR"). */
  injuryStatus?: string | null;
  /** Age at first 20% Dominator Rating season (lower = earlier breakout). */
  breakoutAge?: number | null;
  /** Relative Athletic Score from NFL combine (0–10). */
  ras?: number | null;
}

export interface ExplanationOptions {
  /** Maximum number of clauses to include (default 3). */
  maxClauses?: number;
}

interface Clause {
  /** Magnitude used to rank clauses; larger = surfaced first. */
  magnitude: number;
  text: string;
}

/** Separates the reasons from facts that do not change the score. */
export const INFO_PREFIX = "ℹ️ Info: ";

const POSITION_RUN_THRESHOLD = 0.45;
/** Picks past the usual draft position before a player counts as falling. */
const FALLING_MIN_PICKS = 2;
const WAITING_BONUS_THRESHOLD = 0.05;
/** Reachable in every mode; the rookie need multiplier ends at 1.1. */
const NEED_MULT_THRESHOLD = 1.08;

const YOUNG_AGE_BY_POS: Record<string, number> = {
  RB: 24,
  WR: 25,
  TE: 25,
  QB: 26,
};

const AGE_RISK_BY_POS: Record<string, number> = {
  RB: 28,
  WR: 30,
  TE: 31,
  QB: 35,
};

// Age range for "prime window" template (#10) — used in redraft mode.
const PRIME_WINDOW_MIN = 27;
const PRIME_WINDOW_MAX = 29;

export function generateExplanation(
  signals: ExplanationSignals,
  options: ExplanationOptions = {},
): string {
  const maxClauses = options.maxClauses ?? 3;
  const reasons: Clause[] = [];
  const info: Clause[] = [];
  const mode = signals.draftMode ?? "startup";

  // #1 Falling: the current pick is past the usual draft position
  if (signals.expectedPick !== null) {
    const past = signals.currentPickNumber - signals.expectedPick;
    if (past >= FALLING_MIN_PICKS) {
      reasons.push({
        magnitude: 10 + Math.min(20, past),
        text: `🔥 Falling: usually drafted around pick ${Math.round(signals.expectedPick)}, now pick ${signals.currentPickNumber}`,
      });
    }
  }

  // #2 Cost of waiting
  if (
    signals.waitingBonus >= WAITING_BONUS_THRESHOLD &&
    signals.baseValue !== null &&
    signals.baseValue > 0 &&
    signals.valueIfWaiting !== null
  ) {
    const drop = Math.round((1 - signals.valueIfWaiting / signals.baseValue) * 100);
    reasons.push({
      magnitude: signals.waitingBonus * 200,
      text: `⏳ Waiting costs value: best ${signals.position} at your next pick is about ${drop}% weaker`,
    });
  }

  // #15 Last player of the position in the tier
  if (signals.lastInTier && signals.tier !== null) {
    reasons.push({
      magnitude: 13,
      text: `⚠️ Last ${signals.position} in Tier ${signals.tier}`,
    });
  }

  // #3 Position run
  const runRate =
    signals.positionRunWindow > 0 ? signals.positionRunCount / signals.positionRunWindow : 0;
  if (runRate >= POSITION_RUN_THRESHOLD && signals.positionRunCount >= 3) {
    reasons.push({
      magnitude: runRate * 30,
      text: `📉 ${signals.position} run: ${signals.positionRunCount} of last ${signals.positionRunWindow} picks`,
    });
  }

  // #4 Fills roster slot (NeedMultiplier high)
  if (signals.needMultiplier !== undefined && signals.needMultiplier >= NEED_MULT_THRESHOLD) {
    reasons.push({
      magnitude: (signals.needMultiplier - 1) * 40,
      text: `🎯 Fills a needed ${signals.position} slot`,
    });
  }

  // #9 / #10 / #11 Age curve flags
  if (signals.age !== null) {
    const youngThreshold = YOUNG_AGE_BY_POS[signals.position];
    const riskThreshold = AGE_RISK_BY_POS[signals.position];

    if (mode === "redraft" && signals.age >= PRIME_WINDOW_MIN && signals.age <= PRIME_WINDOW_MAX) {
      // #10 Prime window — redraft mode only
      info.push({
        magnitude: 9,
        text: `⏳ Prime window: age ${signals.age}, proven producer`,
      });
    } else if (youngThreshold !== undefined && signals.age <= youngThreshold) {
      // #9 Young asset
      info.push({
        magnitude: 8,
        text: `🌱 Young (${signals.age}): rising side of the ${signals.position} curve`,
      });
    } else if (riskThreshold !== undefined && signals.age >= riskThreshold) {
      // #11 Age risk
      info.push({
        magnitude: 6,
        text: `📉 Age risk (${signals.age}): ${signals.position} value drops sharply from here`,
      });
    }
  }

  // #5 Elite NFL draft capital (rookie, R1-R2)
  if (signals.nflRound !== null && signals.nflRound !== undefined && signals.nflRound <= 2) {
    info.push({
      magnitude: (3 - signals.nflRound) * 12,
      text: `🏈 Elite NFL draft capital (Round ${signals.nflRound})`,
    });
  }

  // #6 Elite efficiency — WR / TE
  if (
    signals.effScore !== null &&
    signals.effScore !== undefined &&
    signals.effScore >= 1.5 &&
    (signals.position === "WR" || signals.position === "TE")
  ) {
    const d = signals.effDisplayStats;
    const detail = d?.yprr !== undefined ? ` · ${d.yprr.toFixed(2)} YPRR` : "";
    const woprStr = d?.wopr !== undefined ? ` · ${(d.wopr * 100).toFixed(0)}% WOPR` : "";
    info.push({
      magnitude: signals.effScore * 8,
      text: `📈 Elite efficiency${detail}${woprStr}`,
    });
  }

  // #7 Elite volume — RB
  if (
    signals.effScore !== null &&
    signals.effScore !== undefined &&
    signals.effScore >= 1.5 &&
    signals.position === "RB"
  ) {
    const d = signals.effDisplayStats;
    const detail =
      d?.weightedOpportunity !== undefined ? ` · ${d.weightedOpportunity.toFixed(1)} wtd opp` : "";
    info.push({
      magnitude: signals.effScore * 8,
      text: `🏋 Elite volume${detail}`,
    });
  }

  // #8 Elite accuracy — QB
  if (
    signals.effScore !== null &&
    signals.effScore !== undefined &&
    signals.effScore >= 1.5 &&
    signals.position === "QB"
  ) {
    const d = signals.effDisplayStats;
    const cpoeStr =
      d?.cpoe !== undefined ? ` · ${d.cpoe > 0 ? "+" : ""}${d.cpoe.toFixed(1)} CPOE` : "";
    info.push({
      magnitude: signals.effScore * 8,
      text: `🎯 Elite accuracy${cpoeStr}`,
    });
  }

  // #14 Bye-week cluster warning
  if (signals.byeWeekCluster) {
    reasons.push({
      magnitude: 7,
      text: `⛔ Bye-week cluster: 3+ of your picks already share this bye`,
    });
  }

  // #16 Ranker divergence / splits
  if (signals.baseValueDivergence !== null && signals.baseValueDivergence >= 0.7) {
    info.push({
      magnitude: signals.baseValueDivergence * 5,
      text: `🎭 Rankings disagree about this player`,
    });
  }

  // #12 QB stack synergy
  if (signals.stackSynergyQbName && signals.position !== "QB") {
    reasons.push({
      magnitude: 11,
      text: `🔗 QB stack with ${signals.stackSynergyQbName} (on your roster)`,
    });
  }

  // #17 Sleeper trending adds
  if (signals.trendingAdds !== null && signals.trendingAdds !== undefined) {
    info.push({
      magnitude: 14,
      text: `🔥 Trending: +${signals.trendingAdds.toLocaleString()} adds in last 24h`,
    });
  }

  // #21 Injury designation
  if (signals.injuryStatus) {
    info.push({
      magnitude: 100,
      text: `🏥 ${signals.injuryStatus}`,
    });
  }

  // #22 Win-now bonus — startup mode, prime age + strong base value
  if (
    mode === "startup" &&
    signals.age !== null &&
    signals.age >= 24 &&
    signals.age <= 29 &&
    signals.baseValue !== null &&
    signals.baseValue >= 70
  ) {
    info.push({
      magnitude: 5,
      text: `💪 Win-now asset: prime age (${signals.age}) and top-tier value`,
    });
  }

  // #18 Early breakout age (rookie)
  if (
    signals.breakoutAge !== null &&
    signals.breakoutAge !== undefined &&
    signals.breakoutAge <= 19 &&
    signals.nflRound !== null &&
    signals.nflRound !== undefined
  ) {
    info.push({
      magnitude: (20 - signals.breakoutAge) * 3,
      text: `⚡ Early breakout (age ${signals.breakoutAge}): elite college production young`,
    });
  }

  // #19 Elite athleticism (RAS)
  if (signals.ras !== null && signals.ras !== undefined && signals.ras >= 8.5) {
    info.push({
      magnitude: (signals.ras - 8.5) * 10 + 8,
      text: `🏃 Elite athleticism (RAS ${signals.ras.toFixed(1)}/10)`,
    });
  }

  const byMagnitude = (a: Clause, b: Clause): number => b.magnitude - a.magnitude;
  const shownReasons = reasons
    .sort(byMagnitude)
    .slice(0, maxClauses - (signals.injuryStatus ? 1 : 0)); // an injury is always shown
  const shownInfo = info.sort(byMagnitude).slice(0, maxClauses - shownReasons.length);
  return [
    ...shownReasons.map((c) => c.text),
    ...shownInfo.map((c, i) => (i === 0 ? INFO_PREFIX : "") + c.text),
  ].join(" • ");
}
