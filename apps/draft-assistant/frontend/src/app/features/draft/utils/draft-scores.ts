/** Shared by the Draft page and the mock draft, so that both show the same scores and odds. */
import { computed, inject, type Signal } from "@angular/core";
import { toObservable, toSignal } from "@angular/core/rxjs-interop";
import { catchError, debounceTime, distinctUntilChanged, map, of, switchMap } from "rxjs";
import { type CfbdMetrics, normalizeCfbdName } from "../../../core/adapters/cfbd/cfbd.service";
import type { DraftPlayerRow, SleeperDraftPick } from "../../../core/models";
import { DraftMcService, type McSimRequest } from "../../../core/services/draft-mc.service";
import { runHazardFactors } from "./board-state.util";
import type { ManagerHabits } from "./draft-habits.util";
import {
  type PlayerScore,
  type PreparedBoard,
  scoreBoard,
  sortByRanking,
} from "./draft-score.util";
import { openPicksBefore, roundForPick } from "./pick-order.util";
import { oddsHabitFactors } from "./pick-prediction.util";
import { buildRookieScoreMap } from "./rookie-score.util";
import { buildSchemeFitMap } from "./scheme-fit.util";
import { buildRookieScoreInputs, buildSchemeFitInputs } from "./wcs-pipeline.util";

export interface DraftScoresInput {
  /** Everybody who gets a score. */
  rows: Signal<DraftPlayerRow[]>;
  board: Signal<PreparedBoard>;
  picks: Signal<readonly SleeperDraftPick[]>;
  pickedIds: Signal<ReadonlySet<string>>;
  teams: Signal<number>;
  userNextPickNumber: Signal<number | null>;
  isUserOnClock: Signal<boolean>;
  upcomingManagerPicks: Signal<readonly { pickNo: number; habits: ManagerHabits | null }[]>;
  needMultiplierByPlayer: Signal<ReadonlyMap<string, number>>;
  avoidIds: Signal<ReadonlySet<string> | null>;
  selectedDetailPlayerId: Signal<string | null>;
  /** Whether the first three are simulated, too, when their scores are about equal. */
  simulateTies: boolean;
}

/** The score, the ranking and the survival odds of everybody, for the state of the draft. */
export function injectDraftScores(input: DraftScoresInput) {
  const mcService = inject(DraftMcService);

  const opponentPicks = computed((): number[] | null => {
    const next = input.userNextPickNumber();
    // The user's own pick on the clock is not an opponent's pick.
    return next === null
      ? null
      : openPicksBefore(input.picks(), next).slice(input.isUserOnClock() ? 1 : 0);
  });

  const positionById = computed(
    () => new Map(input.rows().map((r) => [r.playerId, r.position as string])),
  );
  const hazardFactors = computed(() => runHazardFactors(input.picks(), positionById()));

  const habitFactors = computed(() => {
    const habitsByPick = new Map(
      input.upcomingManagerPicks().map(({ pickNo, habits }) => [pickNo, habits]),
    );
    const picks = (opponentPicks() ?? []).map((pickNo) => ({
      round: roundForPick(pickNo, input.teams()),
      habits: habitsByPick.get(pickNo) ?? null,
    }));
    return oddsHabitFactors(input.rows(), picks);
  });

  const scoreByPlayer = computed(() =>
    scoreBoard({
      rows: input.rows(),
      board: input.board(),
      pickedIds: input.pickedIds(),
      opponentPicks: opponentPicks(),
      needMultipliers: input.needMultiplierByPlayer(),
      hazardFactors: hazardFactors(),
      habitFactors: habitFactors(),
      avoidIds: input.avoidIds(),
    }),
  );

  const rankedAvailable = computed((): DraftPlayerRow[] => {
    const picked = input.pickedIds();
    return sortByRanking(
      input.rows().filter((r) => !picked.has(r.playerId)),
      input.board().tiers,
      scoreByPlayer(),
    );
  });

  // The player open in the detail drawer is always simulated, because the drawer shows the
  // survival odds.
  const simulation = computed((): McSimRequest | null => {
    const selectedId = input.selectedDetailPlayerId();
    if (!input.simulateTies && selectedId === null) return null;
    const pickNumbers = opponentPicks();
    if (!pickNumbers || pickNumbers.length === 0) return null;
    const scores = scoreByPlayer();
    const { expected, tiers } = input.board();
    const undrafted = rankedAvailable().filter((r) => scores.has(r.playerId));

    const targets = new Set(input.simulateTies ? tiedLeaders(undrafted, tiers, scores) : []);
    if (selectedId !== null) targets.add(selectedId);
    if (targets.size === 0) return null;
    const players = undrafted.flatMap((r) => {
      const pick = expected.get(r.playerId);
      return pick
        ? [
            {
              playerId: r.playerId,
              ...pick,
              hazardFactor: hazardFactors()[r.position] ?? 1,
              habitFactors: habitFactors().get(r.playerId),
            },
          ]
        : [];
    });
    const playerIds = new Set(players.map((player) => player.playerId));
    const targetPlayerIds = [...targets].filter((playerId) => playerIds.has(playerId));
    return targetPlayerIds.length === 0
      ? null
      : { players, pickNumbers, targetPlayerIds, trials: 1000 };
  });

  const mcConfidenceByPlayer = toSignal(
    toObservable(simulation).pipe(
      distinctUntilChanged((a, b) => simulationKey(a) === simulationKey(b)),
      debounceTime(150),
      switchMap((req) => (req ? mcService.runSimulation(req) : of({ confidence: [] }))),
      map(
        (result) =>
          new Map(result.confidence.map(({ playerId, survivalRate }) => [playerId, survivalRate])),
      ),
      catchError(() => of(new Map<string, number>())),
    ),
    { initialValue: new Map<string, number>() },
  );

  return { scoreByPlayer, rankedAvailable, mcConfidenceByPlayer };
}

function tiedLeaders(
  ranked: readonly DraftPlayerRow[],
  tiers: ReadonlyMap<string, number>,
  scores: ReadonlyMap<string, PlayerScore>,
): string[] {
  const top = ranked.slice(0, 3).map((r) => r.playerId);
  const topScores = top.map((id) => scores.get(id)!.score);
  const isTie =
    top.length >= 2 &&
    top.every((id) => tiers.get(id) === tiers.get(top[0])) &&
    Math.max(...topScores) - Math.min(...topScores) <= 2;
  return isTie ? top : [];
}

const simulationKey = (req: McSimRequest | null): string =>
  req === null
    ? "null"
    : JSON.stringify([
        req.pickNumbers,
        [...req.targetPlayerIds].sort(),
        // They change when the draft history has loaded.
        req.players
          .filter((p) => req.targetPlayerIds.includes(p.playerId))
          .map((p) => p.habitFactors),
      ]);

/** The rows with everything that the cards and the player details show. */
export function enrichedRowsOf(input: {
  rows: Signal<DraftPlayerRow[]>;
  board: Signal<PreparedBoard>;
  scores: Signal<ReadonlyMap<string, PlayerScore>>;
  cfbdByName: Signal<Map<string, CfbdMetrics>>;
  nflDraftPicks: Signal<Map<string, { round?: number | null }>>;
}): Signal<DraftPlayerRow[]> {
  const schemeFit = computed(() => buildSchemeFitMap(buildSchemeFitInputs(input.rows())));
  const rookieScores = computed(() =>
    buildRookieScoreMap(
      buildRookieScoreInputs(input.rows(), input.nflDraftPicks(), input.cfbdByName()),
    ),
  );
  return computed(() => {
    const { base: baseById, tiers } = input.board();
    const scores = input.scores();
    const cfbdByName = input.cfbdByName();
    return input.rows().map((row) => {
      const base = baseById.get(row.playerId);
      const score = scores.get(row.playerId);
      const cfbd = cfbdByName.get(normalizeCfbdName(row.fullName)) ?? null;
      return {
        ...row,
        baseValue: base?.baseValue ?? null,
        baseValueDivergence: base?.divergence ?? null,
        pAvailAtNext: score?.pAvailAtNext ?? null,
        waitingBonus: score?.waitingBonus ?? null,
        rankingTier: tiers.get(row.playerId) ?? null,
        weightedCompositeScore: score?.score ?? null,
        rookieScore: rookieScores().get(row.playerId) ?? null,
        schemeFit: schemeFit().get(row.playerId) ?? null,
        dominatorRating: cfbd?.dominatorRating ?? null,
        breakoutAge: cfbd?.breakoutAge ?? null,
        ras: cfbd?.ras ?? null,
      };
    });
  });
}
