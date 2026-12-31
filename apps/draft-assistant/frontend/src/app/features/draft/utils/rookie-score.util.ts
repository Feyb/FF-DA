/** Without college metrics the score is built from the draft capital alone, on the same scale. */

import { getCapitalMult } from "../capital-mult";
import { type CfbdMetrics } from "../../../core/adapters/cfbd/cfbd.service";

export type { CfbdMetrics };

export interface RookieScoreInputs {
  playerId: string;
  position: string;
  nflRound: number | null;
  yearsExp: number | null;
  cfbd: CfbdMetrics | null;
}

// Population statistics for z-score normalization, derived from 2019-2025 draft class data.
const CFBD_NORMS: Record<
  string,
  {
    dominatorMean: number;
    dominatorSd: number;
    breakoutMean: number;
    breakoutSd: number;
    yptpaMean: number;
    yptpaSd: number;
    rasMean: number;
    rasSd: number;
  }
> = {
  WR: {
    dominatorMean: 0.21,
    dominatorSd: 0.09,
    breakoutMean: 19.5,
    breakoutSd: 1.2,
    yptpaMean: 1.4,
    yptpaSd: 0.35,
    rasMean: 5.8,
    rasSd: 1.8,
  },
  RB: {
    dominatorMean: 0.28,
    dominatorSd: 0.1,
    breakoutMean: 19.0,
    breakoutSd: 1.1,
    yptpaMean: 1.2,
    yptpaSd: 0.3,
    rasMean: 6.0,
    rasSd: 1.7,
  },
  TE: {
    dominatorMean: 0.18,
    dominatorSd: 0.08,
    breakoutMean: 20.0,
    breakoutSd: 1.3,
    yptpaMean: 0.0,
    yptpaSd: 1.0,
    rasMean: 5.5,
    rasSd: 1.9,
  },
  QB: {
    dominatorMean: 0.25,
    dominatorSd: 0.09,
    breakoutMean: 19.8,
    breakoutSd: 1.2,
    yptpaMean: 1.5,
    yptpaSd: 0.4,
    rasMean: 5.0,
    rasSd: 2.0,
  },
};

function z(value: number | null, mean: number, sd: number): number | null {
  if (value === null || sd === 0) return null;
  return Math.max(-3, Math.min(3, (value - mean) / sd));
}

// Breaking out younger is better, so the z-score is negated.
function zBreakout(age: number | null, mean: number, sd: number): number | null {
  const raw = z(age, mean, sd);
  return raw === null ? null : -raw;
}

/** Puts the draft capital multiplier on the same scale as the z-scores. */
function capMultToZScale(capMult: number): number {
  return Math.max(-1.5, Math.min(1.5, (capMult - 1.0) * 5));
}

type PosFn = (
  capZ: number,
  norms: (typeof CFBD_NORMS)[string],
  cfbd: CfbdMetrics | null,
) => number | null;

const POSITION_FN: Record<string, PosFn> = {
  WR: (capZ, n, cfbd) => {
    const dom = cfbd ? z(cfbd.dominatorRating, n.dominatorMean, n.dominatorSd) : null;
    const ba = cfbd ? zBreakout(cfbd.breakoutAge, n.breakoutMean, n.breakoutSd) : null;
    const yp = cfbd ? z(cfbd.yptpa, n.yptpaMean, n.yptpaSd) : null;
    const ras = cfbd ? z(cfbd.ras, n.rasMean, n.rasSd) : null;
    if (dom === null && ba === null && yp === null && ras === null) {
      return capZ === 0 ? null : capZ * 0.35;
    }
    return 0.35 * capZ + 0.3 * (dom ?? 0) + 0.1 * (ba ?? 0) + 0.1 * (yp ?? 0) + 0.15 * (ras ?? 0);
  },
  RB: (capZ, n, cfbd) => {
    const dom = cfbd ? z(cfbd.dominatorRating, n.dominatorMean, n.dominatorSd) : null;
    const ba = cfbd ? zBreakout(cfbd.breakoutAge, n.breakoutMean, n.breakoutSd) : null;
    const yp = cfbd ? z(cfbd.yptpa, n.yptpaMean, n.yptpaSd) : null;
    const ras = cfbd ? z(cfbd.ras, n.rasMean, n.rasSd) : null;
    if (dom === null && ba === null && yp === null && ras === null) {
      return capZ === 0 ? null : capZ * 0.4;
    }
    return 0.4 * capZ + 0.25 * (dom ?? 0) + 0.2 * (ba ?? 0) + 0.1 * (yp ?? 0) + 0.05 * (ras ?? 0);
  },
  TE: (capZ, n, cfbd) => {
    const dom = cfbd ? z(cfbd.dominatorRating, n.dominatorMean, n.dominatorSd) : null;
    const ba = cfbd ? zBreakout(cfbd.breakoutAge, n.breakoutMean, n.breakoutSd) : null;
    const ras = cfbd ? z(cfbd.ras, n.rasMean, n.rasSd) : null;
    if (dom === null && ba === null && ras === null) {
      return capZ === 0 ? null : capZ * 0.45;
    }
    return 0.45 * capZ + 0.2 * (dom ?? 0) + 0.2 * (ba ?? 0) + 0.15 * (ras ?? 0);
  },
  QB: (capZ, n, cfbd) => {
    const dom = cfbd ? z(cfbd.dominatorRating, n.dominatorMean, n.dominatorSd) : null;
    const ba = cfbd ? zBreakout(cfbd.breakoutAge, n.breakoutMean, n.breakoutSd) : null;
    const ras = cfbd ? z(cfbd.ras, n.rasMean, n.rasSd) : null;
    if (dom === null && ba === null && ras === null) {
      return capZ === 0 ? null : capZ * 0.5;
    }
    return 0.5 * capZ + 0.2 * (dom ?? 0) + 0.2 * (ba ?? 0) + 0.1 * (ras ?? 0);
  },
};

export function computeRookieScore(inputs: RookieScoreInputs): number | null {
  if (inputs.yearsExp !== null && inputs.yearsExp > 2) return null;

  const norms = CFBD_NORMS[inputs.position];
  if (!norms) return null;

  const capMult = getCapitalMult(inputs.position, inputs.nflRound, inputs.yearsExp);
  const capZ = capMultToZScale(capMult);
  const fn = POSITION_FN[inputs.position];
  if (!fn) return null;

  return fn(capZ, norms, inputs.cfbd);
}

export function buildRookieScoreMap(inputs: RookieScoreInputs[]): Map<string, number | null> {
  const out = new Map<string, number | null>();
  for (const inp of inputs) {
    if (inp.yearsExp !== null && inp.yearsExp > 2) continue;
    out.set(inp.playerId, computeRookieScore(inp));
  }
  return out;
}
