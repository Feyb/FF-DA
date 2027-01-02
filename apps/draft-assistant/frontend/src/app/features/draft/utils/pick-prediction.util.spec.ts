/// <reference types="jasmine" />

import type {
  HistoryDraft,
  HistoryPick,
} from "../../../core/services/draft-history/draft-history.util";
import type { DraftMode } from "../config/mode-weights";
import {
  oddsHabitFactors,
  pickReason,
  predictPicks,
  type PredictionPlayer,
  type PredictionWeights,
} from "./pick-prediction.util";
import { managerHabits, type ManagerHabits } from "./draft-habits.util";

const NOW = Date.UTC(2027, 0, 1);
const CURRENT = { mode: "startup", superflex: false, ownLeagueIds: [], now: NOW } as const;
const SLOTS = { QB: 1, RB: 2, WR: 2, TE: 1, FLEX: 1 };
const DEPTH = ["RB", "WR", "QB", "TE"];

const player = (playerId: string, position: string, mean: number): PredictionPlayer => ({
  playerId,
  position,
  expected: { mean },
});
/** Player "p1" is usually drafted first, "p2" second and so on. */
const board = (count = 40) =>
  Array.from({ length: count }, (_, i) => player(`p${i + 1}`, DEPTH[i % 4], i + 1));

const openPick = (pickNo: number, habits: ManagerHabits | null = null, manager = pickNo) => ({
  pickNo,
  round: Math.ceil(pickNo / 12),
  manager,
  filled: {},
  habits,
});

interface PastPick {
  manager: string;
  playerId: string;
  position?: string;
  round?: number;
}
const pastDraft = (number: number, picks: PastPick[]): HistoryDraft => ({
  draftId: `d${number}`,
  leagueId: null,
  season: 2026,
  startTime: NOW,
  mode: "startup",
  rookiesOnly: false,
  superflex: false,
  receptionPoints: 0.5,
  teams: 12,
  rounds: 15,
  picks: picks.map(
    (p, i): HistoryPick => ({
      pickNo: i + 1,
      round: p.round ?? 1,
      managerId: p.manager,
      playerId: p.playerId,
      position: p.position ?? "WR",
      team: null,
      rookie: false,
    }),
  ),
});
const sum = (chances: Map<string, number>) => [...chances.values()].reduce((a, b) => a + b, 0);
const order = (chances: Map<string, number>) =>
  [...chances].sort((a, b) => b[1] - a[1]).map(([id]) => id);

describe("pick prediction (REQ-LP)", () => {
  describe("chance of a pick", () => {
    it("REQ-LP-01: the chances of one pick add up to 100 % over all players", () => {
      const all = predictPicks({
        mode: "startup",
        players: board(),
        starterSlots: SLOTS,
        picks: [openPick(1), openPick(2), openPick(3)],
      });
      expect(all.length).toBe(3);
      for (const chances of all) expect(sum(chances)).toBeCloseTo(1, 9);
    });

    it("REQ-LP-02: counts the picks before it", () => {
      // Worked by hand: a player 2 or 4 times as late as the pick is 2 or 4 times less likely.
      const weights: PredictionWeights = {
        late: 1,
        fallen: 0,
        order: 0,
        need: 0,
        positionHabit: 0,
        playerHabit: 0,
      };
      const [first, second] = predictPicks({
        mode: "startup",
        players: [player("a", "RB", 1), player("b", "RB", 2), player("c", "RB", 4)],
        starterSlots: {},
        picks: [openPick(1), openPick(2)],
        weights,
      });
      expect(first.get("a")).toBeCloseTo(4 / 7, 9);
      expect(first.get("b")).toBeCloseTo(2 / 7, 9);
      expect(first.get("c")).toBeCloseTo(1 / 7, 9);
      expect(Math.abs(second.get("a")! - 11 / 42)).toBeLessThan(0.03);
      expect(Math.abs(second.get("b")! - 19 / 42)).toBeLessThan(0.03);
      expect(Math.abs(second.get("c")! - 12 / 42)).toBeLessThan(0.03);
    });

    it("is the same each time it is asked", () => {
      const input = {
        mode: "startup" as const,
        players: board(),
        starterSlots: SLOTS,
        picks: [openPick(1), openPick(2)],
      };
      expect(predictPicks(input)).toEqual(predictPicks(input));
    });

    it("gives nothing to a board without players", () => {
      expect(
        predictPicks({ mode: "startup", players: [], starterSlots: SLOTS, picks: [openPick(1)] }),
      ).toEqual([new Map()]);
    });
  });

  describe("inputs", () => {
    it("REQ-LP-03: ADP alone gives the order of the ADP", () => {
      const [chances] = predictPicks({
        mode: "startup",
        players: board(),
        starterSlots: {},
        picks: [openPick(5)],
      });
      expect(order(chances).slice(0, 5)).toEqual(["p1", "p2", "p3", "p4", "p5"]);
    });

    it("REQ-LP-03: a filled position is less likely than an open one", () => {
      const chanceOfQb = (filled: Record<string, number>) =>
        predictPicks({
          mode: "startup",
          players: board(),
          starterSlots: SLOTS,
          picks: [{ ...openPick(3), filled }],
        })[0].get("p3")!;
      expect(chanceOfQb({ QB: 1 })).toBeLessThan(chanceOfQb({ RB: 1 }) * 0.6);
    });

    describe("open starting spots", () => {
      /** How much more likely the open quarterback spot makes a quarterback than a filled one. */
      const push = (mode: DraftMode, starterSlots: Record<string, number> = SLOTS) => {
        const qbToWr = (filled: Record<string, number>) => {
          const [chances] = predictPicks({
            mode,
            players: [player("qb", "QB", 3), player("wr", "WR", 3)],
            starterSlots,
            picks: [{ ...openPick(3), filled: { RB: 3, WR: 2, TE: 1, ...filled } }],
          });
          return chances.get("qb")! / chances.get("wr")!;
        };
        return qbToWr({ QB: 0 }) / qbToWr({ QB: 1 });
      };

      it("REQ-LP-11: push a position 1.5 times at most in a rookie draft, 3 times in the others", () => {
        expect(push("rookie")).toBeCloseTo(1.5, 9);
        expect(push("startup")).toBeCloseTo(3.004, 3);
        expect(push("redraft")).toBeCloseTo(3.004, 3);
      });

      it("have no effect without a lineup to compare with", () => {
        expect(push("rookie", {})).toBeCloseTo(1, 9);
      });
    });

    it("REQ-LP-03: a manager who picks twice has his first pick on his roster", () => {
      const players = [player("qb1", "QB", 1), player("qb2", "QB", 2), player("rb", "RB", 2)];
      const secondPick = (manager: number) =>
        predictPicks({
          mode: "startup",
          players,
          starterSlots: { QB: 1, RB: 1 },
          picks: [openPick(1, null, 1), openPick(2, null, manager)],
        })[1];
      expect(secondPick(1).get("rb")!).toBeGreaterThan(secondPick(2).get("rb")! + 0.05);
    });

    it("REQ-LP-04: a player whom the manager takes more often than others becomes more likely", () => {
      const drafts = [1, 2, 3, 4].map((n) =>
        pastDraft(n, [
          { manager: "me", playerId: n < 4 ? "p9" : "p1" },
          { manager: "other", playerId: n < 4 ? "p1" : "p9" },
        ]),
      );
      const habits = managerHabits("me", drafts, CURRENT);
      const chances = (h: ManagerHabits | null) =>
        predictPicks({
          mode: "startup",
          players: board(),
          starterSlots: SLOTS,
          picks: [openPick(6, h)],
        })[0];
      expect(chances(habits).get("p9")!).toBeGreaterThan(chances(null).get("p9")! * 1.3);
    });

    it("REQ-LP-04: a player whom everybody drafts is no habit", () => {
      const everybody = Array.from({ length: 12 }, (_, i) => `m${i}`);
      const drafts = everybody.map((winner, n) =>
        pastDraft(n, [
          { manager: winner, playerId: "p1" },
          { manager: "x", playerId: "p2" },
        ]),
      );
      const habits = managerHabits("m0", drafts, CURRENT)!;
      expect(habits.players.get("p1")).toBeCloseTo(0, 9);
    });

    it("REQ-LP-04: a position habit counts in the same part of the draft only", () => {
      const drafts = [1, 2, 3, 4].map((n) =>
        pastDraft(n, [
          { manager: "me", playerId: `q${n}`, position: "QB", round: 2 },
          { manager: "other", playerId: `r${n}`, position: "RB", round: 2 },
        ]),
      );
      const habits = managerHabits("me", drafts, CURRENT);
      const chanceOfQb = (round: number, h: ManagerHabits | null) =>
        predictPicks({
          mode: "startup",
          players: board(),
          starterSlots: SLOTS,
          picks: [{ ...openPick(3, h), round }],
        })[0].get("p3")!;
      expect(chanceOfQb(3, habits)).toBeGreaterThan(chanceOfQb(3, null) * 1.2);
      expect(chanceOfQb(4, habits)).toBeCloseTo(chanceOfQb(4, null), 9);
    });

    it("a manager without drafts has no habits", () => {
      expect(managerHabits("me", [], CURRENT)).toBeNull();
    });
  });

  describe("habits in the survival odds", () => {
    const WEIGHTS = { positionHabit: 1, playerHabit: 3 };
    /** He always takes "p9", and never "p1", whom the others take. */
    const habitsAfter = (count: number) =>
      managerHabits(
        "me",
        Array.from({ length: count }, (_, n) =>
          pastDraft(n, [
            { manager: "me", playerId: "p9" },
            ...Array.from({ length: 11 }, () => ({ manager: "other", playerId: "p1" })),
          ]),
        ),
        CURRENT,
      );
    const factors = (count: number, weights?: typeof WEIGHTS) =>
      oddsHabitFactors(
        [player("p9", "WR", 9), player("p1", "WR", 1)],
        [openPick(5, habitsAfter(count)), openPick(6)],
        weights,
      );

    it("REQ-HO-03: the effect on one pick stays between 0.67 and 1.5", () => {
      expect(factors(12, WEIGHTS).get("p9")).toEqual([1.5, 1]);
      expect(factors(12, WEIGHTS).get("p1")).toEqual([0.67, 1]);
    });

    it("REQ-HO-03: one draft of a manager has no effect, two have", () => {
      expect(factors(1, WEIGHTS).get("p9")).toEqual([1, 1]);
      expect(factors(2, WEIGHTS).get("p9")![0]).toBeGreaterThan(1);
    });

    it("REQ-HO-03: the same limit holds for the chance of a likely pick", () => {
      const odds = (habits: ManagerHabits | null) => {
        const weights = { late: 0, fallen: 0, order: 0, need: 0, ...WEIGHTS };
        const [chances] = predictPicks({
          mode: "startup",
          players: board(),
          starterSlots: {},
          picks: [openPick(5, habits)],
          weights,
        });
        return chances.get("p9")! / chances.get("p2")!;
      };
      expect(odds(null)).toBeCloseTo(1, 9);
      expect(odds(habitsAfter(1))).toBeCloseTo(1, 9);
      expect(odds(habitsAfter(12))).toBeLessThanOrEqual(1.5 / 0.67 + 1e-9);
      expect(odds(habitsAfter(12))).toBeGreaterThan(1);
    });

    it("REQ-HO-02: habits have no effect with the weights in use", () => {
      expect(factors(12).size).toBe(0);
    });
  });

  describe("reason (REQ-LP-05)", () => {
    const reason = (habits: ManagerHabits | null, filled: Record<string, number> = {}) =>
      pickReason(player("p9", "QB", 9.4), {
        pick: { ...openPick(5, habits), filled },
        starterSlots: SLOTS,
        adpFromRanking: false,
      });

    it("names how often he took the player", () => {
      const drafts = Array.from({ length: 9 }, (_, n) =>
        pastDraft(n, [
          { manager: "me", playerId: n < 4 ? "p9" : "p1", position: "QB" },
          { manager: "other", playerId: "p2", position: "QB" },
        ]),
      );
      expect(reason(managerHabits("me", drafts, CURRENT))).toBe("Took him in 4 of 9 drafts");
    });

    it("names a position he takes more than others in this part of the draft", () => {
      const drafts = [1, 2, 3, 4].map((n) =>
        pastDraft(n, [
          { manager: "me", playerId: `q${n}`, position: n < 4 ? "QB" : "RB" },
          { manager: "other", playerId: `r${n}`, position: "RB" },
        ]),
      );
      expect(reason(managerHabits("me", drafts, CURRENT))).toBe(
        "Likes QBs in rounds 1 to 3 (3 of 4 drafts)",
      );
      expect(reason(managerHabits("me", drafts.slice(0, 2), CURRENT))).toBe(
        "Usually drafted around pick 9",
      );
    });

    it("names an open starting spot when his other positions are filled better", () => {
      expect(reason(null, { RB: 2 })).toBe("Open starting spot at QB");
      expect(reason(null)).toBe("Usually drafted around pick 9");
    });

    it("does not speak of drafts when the ranking stands in for the ADP", () => {
      expect(
        pickReason(player("p9", "QB", 9), {
          pick: openPick(5),
          starterSlots: SLOTS,
          adpFromRanking: true,
        }),
      ).toBe("Number 9 in the ranking");
    });
  });
});
