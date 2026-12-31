import { DraftPlayerRow } from "../../core/models";

/** Test-only DraftPlayerRow factory for mock-draft specs. */
export function buildMockRow(overrides: Partial<DraftPlayerRow> = {}): DraftPlayerRow {
  return {
    playerId: "p1",
    fullName: "Player One",
    position: "WR",
    team: "KC",
    age: 25,
    yearsExp: 3,
    rookie: false,
    ktcValue: 1000,
    ktcRank: 10,
    ktcPositionalRank: 2,
    overallTier: 2,
    positionalTier: 1,
    flockAverageTier: 3,
    flockAveragePositionalTier: 2,
    flockAveragePositionalRank: 3,
    averageRank: 12,
    flockRookieRank: null,
    flockRookieTier: null,
    sleeperRank: 20,
    combinedTier: 3,
    combinedPositionalTier: 2,
    adpRank: 15,
    adpDelta: 1,
    valueGap: 1,
    fpAdpRank: 18,
    fantasyCalcValue: null,
    fantasyCalcTrend30Day: null,
    adpMean: null,
    adpStd: null,
    byeWeek: null,
    baseValue: null,
    baseValueDivergence: null,
    pAvailAtNext: null,
    waitingBonus: null,
    rankingTier: null,
    weightedCompositeScore: null,
    injuryStatus: null,
    rookieScore: null,
    schemeFit: null,
    dominatorRating: null,
    breakoutAge: null,
    ras: null,
    landingVacatedTargetPct: null,
    ...overrides,
  };
}

const POS: DraftPlayerRow["position"][] = ["RB", "WR", "WR", "QB", "RB", "TE", "WR", "RB"];

/** A deterministic pool of `n` players with descending ranks across positions. */
export function buildMockPool(n: number): DraftPlayerRow[] {
  return Array.from({ length: n }, (_, i) =>
    buildMockRow({
      playerId: `p${i + 1}`,
      fullName: `Player ${i + 1}`,
      position: POS[i % POS.length],
      team: ["KC", "BUF", "DAL", "SF", "PHI"][i % 5],
      ktcRank: i + 1,
      averageRank: i + 1.5,
      fpAdpRank: i + 1,
      adpMean: i + 1,
      fantasyCalcValue: 10000 - i * 20,
      sleeperRank: i + 1,
      rookie: i % 3 === 0,
      flockRookieRank: i % 3 === 0 ? i / 3 + 1 : null,
    }),
  );
}
