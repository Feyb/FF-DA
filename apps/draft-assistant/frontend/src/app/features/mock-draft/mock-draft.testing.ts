import type { HistoryDraft } from "../../core/services/draft-history/draft-history.util";
import { DraftPlayerRow } from "../../core/models";
import recorded from "../draft/utils/pick-backtest.fixture.json";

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
    fpDetails: null,
    fantasyCalcValue: null,
    fantasyCalcTrend30Day: null,
    adpMean: null,
    adpStd: null,
    sleeperAdp: null,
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
    ...overrides,
  };
}

const POS: DraftPlayerRow["position"][] = ["RB", "WR", "WR", "QB", "RB", "TE", "WR", "RB"];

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

/** The players of a recorded ADP list with their real positions. */
export function buildRecordedPool(list: keyof typeof recorded.adp): DraftPlayerRow[] {
  const positionById = new Map(
    Object.entries(recorded.positions).flatMap(([position, ids]) =>
      ids.split(" ").map((id) => [id, position as DraftPlayerRow["position"]] as const),
    ),
  );
  return recorded.adp[list].split(" ").map((entry, i) => {
    const [playerId, adp] = entry.split(":");
    return buildMockRow({
      playerId,
      position: positionById.get(playerId)!,
      sleeperAdp: Number(adp),
      adpMean: Number(adp),
      fantasyCalcValue: 10000 - i * 20,
      ktcRank: i + 1,
      averageRank: i + 1,
      fpAdpRank: i + 1,
      sleeperRank: i + 1,
    });
  });
}

/** A finished startup draft of 12 teams, one round, in which only the manager takes a quarterback. */
export function earlyQbDraft(draftId: string, managerId: string, qbId: string): HistoryDraft {
  return {
    draftId,
    leagueId: null,
    season: 2026,
    startTime: Date.UTC(2026, 7, 1),
    mode: "startup",
    rookiesOnly: false,
    superflex: false,
    receptionPoints: 0.5,
    teams: 12,
    rounds: 1,
    picks: Array.from({ length: 12 }, (_, i) => ({
      pickNo: i + 1,
      round: 1,
      managerId: i === 0 ? managerId : `other${i}`,
      playerId: i === 0 ? qbId : `past${i}`,
      position: i === 0 ? "QB" : i % 2 ? "RB" : "WR",
      team: null,
      rookie: false,
    })),
  };
}
