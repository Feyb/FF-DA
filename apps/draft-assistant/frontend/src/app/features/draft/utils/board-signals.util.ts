/** Shared with the mock draft, so that both explain a score the same way. */
import { CfbdMetrics, normalizeCfbdName } from "../../../core/adapters/cfbd/cfbd.service";
import type { DraftPlayerRow } from "../../../core/models";
import type { DraftMode } from "../config/mode-weights";
import type { ExplanationSignals } from "../score-explanation.util";
import { countRecentPositionPicks, POSITION_RUN_WINDOW, RecentPick } from "./board-state.util";
import type { PlayerScore, PreparedBoard } from "./draft-score.util";
import { recentNflRound } from "./wcs-pipeline.util";

export function boardSignals(input: {
  rows: readonly DraftPlayerRow[];
  /** Players still on the board, best first. */
  ranked: readonly DraftPlayerRow[];
  board: PreparedBoard;
  scores: ReadonlyMap<string, PlayerScore>;
  needMultipliers: ReadonlyMap<string, number>;
  picks: readonly RecentPick[];
  currentPickNumber: number;
  mode: DraftMode;
  qbByTeam: ReadonlyMap<string, string>;
  cfbdByName: ReadonlyMap<string, CfbdMetrics>;
  nflDraftPicks: ReadonlyMap<string, { round: number | null }>;
}): Map<string, ExplanationSignals> {
  const { board, rows, ranked } = input;
  const positionById = new Map<string, string>(input.rows.map((r) => [r.playerId, r.position]));
  const recentPositions = countRecentPositionPicks(input.picks, positionById);
  const tierKey = (row: DraftPlayerRow) => `${row.position}:${board.tiers.get(row.playerId)}`;
  const leftInTier = new Map<string, number>();
  for (const row of ranked) leftInTier.set(tierKey(row), (leftInTier.get(tierKey(row)) ?? 0) + 1);
  const open = new Set(ranked.map((row) => row.playerId));

  const out = new Map<string, ExplanationSignals>();
  for (const row of rows) {
    const base = board.base.get(row.playerId);
    if (!base || base.baseValue === null) continue;
    const score = input.scores.get(row.playerId);
    const college = input.cfbdByName.get(normalizeCfbdName(row.fullName));
    out.set(row.playerId, {
      baseValue: base.baseValue,
      baseValueDivergence: base.divergence,
      pAvailAtNext: score?.pAvailAtNext ?? null,
      waitingBonus: score?.waitingBonus ?? 0,
      valueIfWaiting: score?.valueIfWaiting ?? null,
      tier: board.tiers.get(row.playerId) ?? null,
      lastInTier: open.has(row.playerId) && leftInTier.get(tierKey(row)) === 1,
      expectedPick: board.expected.get(row.playerId)?.mean ?? null,
      currentPickNumber: input.currentPickNumber,
      age: row.age,
      position: row.position,
      positionRunCount: recentPositions[row.position] ?? 0,
      positionRunWindow: POSITION_RUN_WINDOW,
      needMultiplier: input.needMultipliers.get(row.playerId) ?? 1,
      draftMode: input.mode,
      nflRound: recentNflRound(row, input.nflDraftPicks),
      breakoutAge: college?.breakoutAge ?? null,
      ras: college?.ras ?? null,
      stackSynergyQbName:
        row.position !== "QB" && row.team ? (input.qbByTeam.get(row.team) ?? null) : null,
      injuryStatus: row.injuryStatus,
    });
  }
  return out;
}
