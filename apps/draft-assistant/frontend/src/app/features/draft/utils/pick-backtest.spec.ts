/// <reference types="jasmine" />

import type {
  CurrentDraft,
  HistoryDraft,
  HistoryPick,
} from "../../../core/services/draft-history/draft-history.util";
import { createRng } from "../../../core/utils/random.util";
import type { DraftMode } from "../config/mode-weights";
import recorded from "./pick-backtest.fixture.json";
import {
  type HabitWeights,
  ODDS_HABIT_WEIGHTS,
  predictPicks,
  PREDICTION_WEIGHTS,
  type PredictionWeights,
} from "./pick-prediction.util";
import { managerHabits } from "./draft-habits.util";
import { countByPosition } from "./starter-needs.util";

/** The variant that was best on the drafts of 2025, with the weight learned up to 2024. */
const CANDIDATE: HabitWeights = { positionHabit: 0, playerHabit: 0.5 };
const RESAMPLES = 2000;

/** Picks are "player@manager"; only managers with a recorded history have a number. */
const parsePick = (text: string) => {
  const [playerId, managerId = null] = text.split("@");
  return { playerId, managerId };
};
const positionById = new Map(
  Object.entries(recorded.positions).flatMap(([position, ids]) =>
    ids.split(" ").map((id) => [id, position] as const),
  ),
);
// The recording knows the season only, so a draft counts as history from the next season on.
const startOf = (season: number) => Date.UTC(season, 7, 1);

const history = recorded.history.map(
  (draft, i): HistoryDraft => ({
    draftId: `h${i}`,
    leagueId: null,
    season: draft.season,
    startTime: startOf(draft.season),
    mode: draft.mode as DraftMode,
    rookiesOnly: false,
    superflex: draft.superflex,
    receptionPoints: 0.5,
    teams: draft.teams,
    rounds: draft.rounds.length,
    picks: draft.rounds.flatMap((round, r) =>
      round.split(" ").map((text, n): HistoryPick => {
        const pick = parsePick(text);
        return {
          ...pick,
          pickNo: r * draft.teams + n + 1,
          round: r + 1,
          position: positionById.get(pick.playerId) ?? "",
          team: null,
          rookie: false,
        };
      }),
    ),
  }),
);

interface DraftGain {
  /** How much better the second weights predicted, as a sum of logs over the picks. */
  gain: number;
  picks: number;
}

function compare(before: PredictionWeights, after: PredictionWeights): DraftGain[] {
  return recorded.holdout.map((draft) => {
    const list = recorded.adp[draft.adp as keyof typeof recorded.adp];
    let open = list.split(" ").map((entry) => {
      const [playerId, adp] = entry.split(":");
      const mean = Number(adp);
      const position = positionById.get(playerId)!;
      return { playerId, position, expected: { mean } };
    });
    const current: CurrentDraft = {
      mode: draft.mode as DraftMode,
      superflex: draft.superflex,
      ownLeagueIds: [],
      now: startOf(draft.season),
    };
    const starterSlots = draft.starters;
    const rosters = new Map<string, string[]>();
    const habitsOf = new Map<string, ReturnType<typeof managerHabits>>();
    let gain = 0;
    let picks = 0;
    draft.picks.split(" ").forEach((text, i) => {
      const { playerId, managerId } = parsePick(text);
      if (managerId !== null) {
        const roster = rosters.get(managerId) ?? [];
        rosters.set(managerId, [...roster, playerId]);
        if (!habitsOf.has(managerId)) {
          const own = history.filter((d) => d.picks.some((p) => p.managerId === managerId));
          habitsOf.set(managerId, managerHabits(managerId, own, current));
        }
        const habits = habitsOf.get(managerId)!;
        if (habits && habits.draftCount >= 2 && open.some((p) => p.playerId === playerId)) {
          const pick = {
            pickNo: i + 1,
            round: Math.ceil((i + 1) / draft.teams),
            manager: 1,
            filled: countByPosition(roster, positionById),
            habits,
          };
          const chance = (weights: PredictionWeights) =>
            predictPicks({
              mode: current.mode,
              players: open,
              starterSlots,
              picks: [pick],
              weights,
            })[0].get(playerId)!;
          gain += Math.log(chance(after) / chance(before));
          picks++;
        }
      }
      open = open.filter((p) => p.playerId !== playerId);
    });
    return { gain, picks };
  });
}

/** Lower end of the 95 % range. Whole drafts are resampled, as their picks belong together. */
function lowestGainPerPick(drafts: DraftGain[]): number {
  const meanOf = (sample: DraftGain[]) =>
    sample.reduce((sum, d) => sum + d.gain, 0) / sample.reduce((sum, d) => sum + d.picks, 0);
  const random = createRng(1);
  const means = Array.from({ length: RESAMPLES }, () =>
    meanOf(drafts.map(() => drafts[Math.floor(random() * drafts.length)])),
  ).sort((a, b) => a - b);
  return means[Math.floor(RESAMPLES * 0.025)];
}

/** Why: docs/adr/0012-habits-must-prove-themselves.md */
describe("backtest on recorded drafts of 2026", () => {
  const adpAndNeed = { ...PREDICTION_WEIGHTS, positionHabit: 0, playerHabit: 0 };

  it("REQ-HO-01, REQ-HO-02: habits stay out of the odds while their gain is within noise", () => {
    const drafts = compare(adpAndNeed, { ...adpAndNeed, ...CANDIDATE });
    expect(drafts.reduce((sum, d) => sum + d.picks, 0)).toBeGreaterThan(300);
    const proven = lowestGainPerPick(drafts) > 0;
    expect(ODDS_HABIT_WEIGHTS).toEqual(proven ? CANDIDATE : { positionHabit: 0, playerHabit: 0 });
  });
});
