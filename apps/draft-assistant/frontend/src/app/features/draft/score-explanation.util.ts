/**
 * Facts such as age, draft capital and efficiency come last, after "Info", because they do not
 * change the score.
 */

import type { DraftMode } from "./config/mode-weights";

export interface ExplanationSignals {
  baseValue: number | null;
  baseValueDivergence: number | null;
  pAvailAtNext: number | null;
  waitingBonus: number;
  valueIfWaiting: number | null;
  tier: number | null;
  lastInTier: boolean;
  expectedPick: number | null;
  currentPickNumber: number;
  age: number | null;
  position: "QB" | "RB" | "WR" | "TE";
  positionRunCount: number;
  positionRunWindow: number;
  needMultiplier?: number;
  draftMode?: DraftMode;
  byeWeekCluster?: boolean;
  nflRound?: number | null;
  effScore?: number | null;
  effDisplayStats?: {
    wopr?: number;
    cpoe?: number;
    weightedOpportunity?: number;
  } | null;
  stackSynergyQbName?: string | null;
  trendingAdds?: number | null;
  injuryStatus?: string | null;
  breakoutAge?: number | null;
  ras?: number | null;
}

export interface ExplanationOptions {
  maxClauses?: number;
}

interface Clause {
  magnitude: number;
  text: string;
}

/** Separates the reasons from facts that do not change the score. */
export const INFO_PREFIX = "ℹ️ Info: ";

const POSITION_RUN_THRESHOLD = 0.45;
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

  if (signals.expectedPick !== null) {
    const past = signals.currentPickNumber - signals.expectedPick;
    if (past >= FALLING_MIN_PICKS) {
      reasons.push({
        magnitude: 10 + Math.min(20, past),
        text: `🔥 Falling: usually drafted around pick ${Math.round(signals.expectedPick)}, now pick ${signals.currentPickNumber}`,
      });
    }
  }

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

  if (signals.lastInTier && signals.tier !== null) {
    reasons.push({
      magnitude: 13,
      text: `⚠️ Last ${signals.position} in Tier ${signals.tier}`,
    });
  }

  const runRate =
    signals.positionRunWindow > 0 ? signals.positionRunCount / signals.positionRunWindow : 0;
  if (runRate >= POSITION_RUN_THRESHOLD && signals.positionRunCount >= 3) {
    reasons.push({
      magnitude: runRate * 30,
      text: `📉 ${signals.position} run: ${signals.positionRunCount} of last ${signals.positionRunWindow} picks`,
    });
  }

  if (signals.needMultiplier !== undefined && signals.needMultiplier >= NEED_MULT_THRESHOLD) {
    reasons.push({
      magnitude: (signals.needMultiplier - 1) * 40,
      text: `🎯 Fills a needed ${signals.position} slot`,
    });
  }

  if (signals.age !== null) {
    const youngThreshold = YOUNG_AGE_BY_POS[signals.position];
    const riskThreshold = AGE_RISK_BY_POS[signals.position];

    if (mode === "redraft" && signals.age >= PRIME_WINDOW_MIN && signals.age <= PRIME_WINDOW_MAX) {
      info.push({
        magnitude: 9,
        text: `⏳ Prime window: age ${signals.age}, proven producer`,
      });
    } else if (youngThreshold !== undefined && signals.age <= youngThreshold) {
      info.push({
        magnitude: 8,
        text: `🌱 Young (${signals.age}): rising side of the ${signals.position} curve`,
      });
    } else if (riskThreshold !== undefined && signals.age >= riskThreshold) {
      info.push({
        magnitude: 6,
        text: `📉 Age risk (${signals.age}): ${signals.position} value drops sharply from here`,
      });
    }
  }

  if (signals.nflRound !== null && signals.nflRound !== undefined && signals.nflRound <= 2) {
    info.push({
      magnitude: (3 - signals.nflRound) * 12,
      text: `🏈 Elite NFL draft capital (Round ${signals.nflRound})`,
    });
  }

  if (
    signals.effScore !== null &&
    signals.effScore !== undefined &&
    signals.effScore >= 1.5 &&
    (signals.position === "WR" || signals.position === "TE")
  ) {
    const d = signals.effDisplayStats;
    const woprStr = d?.wopr !== undefined ? ` · ${d.wopr.toFixed(2)} WOPR` : "";
    info.push({
      magnitude: signals.effScore * 8,
      text: `📈 Elite efficiency${woprStr}`,
    });
  }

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

  if (signals.byeWeekCluster) {
    reasons.push({
      magnitude: 7,
      text: `⛔ Bye-week cluster: 3+ of your picks already share this bye`,
    });
  }

  if (signals.baseValueDivergence !== null && signals.baseValueDivergence >= 0.7) {
    info.push({
      magnitude: signals.baseValueDivergence * 5,
      text: `🎭 Rankings disagree about this player`,
    });
  }

  if (signals.stackSynergyQbName && signals.position !== "QB") {
    reasons.push({
      magnitude: 11,
      text: `🔗 QB stack with ${signals.stackSynergyQbName} (on your roster)`,
    });
  }

  if (signals.trendingAdds !== null && signals.trendingAdds !== undefined) {
    info.push({
      magnitude: 14,
      text: `🔥 Trending: +${signals.trendingAdds.toLocaleString()} adds in last 24h`,
    });
  }

  if (signals.injuryStatus) {
    info.push({
      magnitude: 100,
      text: `🏥 ${signals.injuryStatus}`,
    });
  }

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
