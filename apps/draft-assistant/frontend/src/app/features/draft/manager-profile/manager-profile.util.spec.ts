/// <reference types="jasmine" />

import type {
  CurrentDraft,
  HistoryDraft,
  HistoryPick,
} from "../../../core/services/draft-history/draft-history.util";
import { managerHabits } from "../utils/draft-habits.util";
import { pickReason } from "../utils/pick-prediction.util";
import { boardNote, buildManagerProfile } from "./manager-profile.util";

const NOW = Date.UTC(2027, 0, 1);
const TWO_YEARS = 2 * 365.25 * 86_400_000;
const CURRENT: CurrentDraft = { mode: "startup", superflex: true, ownLeagueIds: [], now: NOW };

type Taken = Partial<HistoryPick> & { position: string };
let nextId = 0;
const many = (count: number, pick: Taken): Taken[] => Array.from({ length: count }, () => pick);
const QB = { position: "QB" };
const RB = { position: "RB" };
const WR = { position: "WR" };

/** One pick per round and manager. "m" is the manager in question. */
function draft(byManager: Record<string, Taken[]>, more: Partial<HistoryDraft> = {}): HistoryDraft {
  const managers = Object.keys(byManager);
  const id = `d${++nextId}`;
  const picks = managers.flatMap((managerId, m) =>
    byManager[managerId].map((taken, i): HistoryPick => {
      const pickNo = i * managers.length + m + 1;
      return {
        pickNo,
        round: i + 1,
        managerId,
        playerId: `${id}-${pickNo}`,
        team: null,
        rookie: false,
        ...taken,
      };
    }),
  );
  return {
    draftId: id,
    leagueId: null,
    season: 2026,
    startTime: NOW,
    mode: "startup",
    rookiesOnly: false,
    superflex: true,
    receptionPoints: 0.5,
    teams: managers.length,
    rounds: 16,
    picks,
    ...more,
  };
}

const profile = (
  drafts: HistoryDraft[],
  adpByDraft?: ReadonlyMap<string, ReadonlyMap<string, number>>,
) => buildManagerProfile("m", drafts, CURRENT, adpByDraft);
const habits = (...args: Parameters<typeof profile>) =>
  profile(...args).habits.map((h) => `${h.label}: ${h.shownIn} of ${h.drafts}`);

describe("manager profile (REQ-MP)", () => {
  describe("REQ-MP-02: a habit is 1.5 times as frequent as among the others, or two thirds", () => {
    /** How many QB he and each of the others take in rounds 1 to 3. */
    const withQbs = (mine: number, others = 2) => {
      const picks = (count: number) => [...many(count, QB), ...many(4 - count, WR)];
      return draft({ m: picks(mine), a: picks(others), b: picks(others) });
    };

    it("shows a habit from 1.5 times on", () => {
      expect(habits([withQbs(3), withQbs(3), withQbs(3)])).toContain("QB early: 3 of 3");
      // 11 of 12 early picks instead of 8 of 12 is 1.375 times as many.
      expect(habits([withQbs(3), withQbs(3), withQbs(3), withQbs(2)]).join()).not.toContain("QB");
    });

    it("shows a position that a manager leaves to the others as late", () => {
      expect(habits([withQbs(1), withQbs(1), withQbs(0)])).toContain("QB late: 3 of 3");
    });

    it("needs 3 drafts that show it", () => {
      expect(habits([withQbs(3, 1), withQbs(3, 1)])).toEqual([]);
      expect(habits([withQbs(3, 1), withQbs(3, 1), withQbs(1, 1)])).toEqual([]);
      expect(habits([withQbs(3, 1), withQbs(3, 1), withQbs(3, 1), withQbs(0, 1)])).toContain(
        "QB early: 3 of 4",
      );
    });

    it("is no habit to skip what the others hardly ever do", () => {
      const d = draft({ m: many(4, WR), a: [QB, WR, WR, WR], b: many(4, WR), c: many(4, WR) });
      expect(habits([d, d, d])).toEqual([]);
    });

    it("says how often he and the others do it", () => {
      const [qb] = profile([withQbs(2, 1), withQbs(2, 1), withQbs(2, 1)]).habits;
      expect(qb.share).toBeCloseTo(2 / 3, 9);
      expect(qb.othersShare).toBeCloseTo(1 / 3, 9);
    });

    it("REQ-MP-04: counts only rounds 1 to 3 for a position, however long the draft is", () => {
      const late = draft({
        m: [...many(3, WR), ...many(5, QB)],
        a: [...many(3, WR), ...many(5, RB)],
      });
      expect(habits([late, late, late])).toEqual([]);
    });
  });

  it("REQ-MP-03: compares with the others in the same draft, so the format is no habit", () => {
    const superflex = draft({ m: [QB, QB, WR, WR], a: [QB, QB, WR, WR] });
    const strangers = draft({ a: many(4, WR), b: many(4, WR) });
    expect(habits([superflex, superflex, superflex, strangers])).toEqual([]);
  });

  it("REQ-MP-02: the reason of a likely pick tells the same habit with the same numbers", () => {
    const qbInRound2 = (others: Taken) => draft({ m: [WR, QB, RB], a: [WR, others, RB] });
    const drafts = [RB, RB, RB, QB].map(qbInRound2);
    const reason = pickReason(
      { playerId: "x", position: "QB", expected: { mean: 20, std: 5 } },
      {
        pick: {
          pickNo: 20,
          round: 2,
          manager: 1,
          filled: {},
          habits: managerHabits("m", drafts, CURRENT),
        },
        starterSlots: { QB: 1 },
        adpFromRanking: false,
      },
    );
    expect(reason).toBe("Likes QBs in rounds 1 to 3 (3 of 4 drafts)");
    expect(habits(drafts)).toContain("QB early: 3 of 4");
    expect(boardNote(profile(drafts)).habits).toContain("QB early (3 of 4)");
  });

  it("REQ-MP-03: old drafts count less", () => {
    const early = (startTime: number) =>
      draft({ m: [QB, QB, QB, WR], a: [QB, WR, WR, WR], b: [QB, WR, WR, WR] }, { startTime });
    const never = (startTime: number) =>
      draft({ m: many(4, WR), a: [QB, WR, WR, WR], b: [QB, WR, WR, WR] }, { startTime });
    const old = NOW - 4 * TWO_YEARS;

    expect(habits([early(NOW), early(NOW), early(NOW), ...many4(() => never(old))])).toContain(
      "QB early: 3 of 7",
    );
    expect(habits([early(old), early(old), early(old), ...many4(() => never(NOW))])).toContain(
      "QB late: 4 of 7",
    );
  });

  it("REQ-MP-04: knows rookies and veterans, but not from rookie drafts", () => {
    const rookie = { ...WR, rookie: true };
    const mixed = (mine: Taken[], mode: HistoryDraft["mode"] = "startup") =>
      draft({ m: mine, a: [rookie, WR, WR, WR], b: [rookie, WR, WR, WR] }, { mode });
    const likes = mixed([rookie, rookie, WR, WR]);
    const avoids = mixed(many(4, WR));
    expect(habits([likes, likes, likes])).toEqual(["Likes rookies: 3 of 3"]);
    expect(habits([avoids, avoids, avoids])).toEqual(["Prefers veterans: 3 of 3"]);
    const rookieDraft = mixed(many(4, rookie), "rookie");
    expect(habits([rookieDraft, rookieDraft, rookieDraft])).toEqual([]);
  });

  it("REQ-MP-04: knows who pairs a quarterback with his own receivers", () => {
    const stack = [{ ...QB, team: "BUF" }, { ...WR, team: "BUF" }, WR, WR];
    const none = [{ ...QB, team: "BUF" }, { ...WR, team: "KC" }, WR, WR];
    const stacked = draft({ m: stack, a: none, b: stack, c: none });
    expect(habits([stacked, stacked, stacked])).toEqual(["Stacks QBs: 3 of 3"]);
  });

  it("REQ-MP-04: names the favourite teams", () => {
    const bills = { ...WR, team: "BUF" };
    const chiefs = { ...WR, team: "KC" };
    const d = draft({ m: [bills, bills, WR, WR], a: [bills, chiefs, WR, WR], b: many(4, WR) });
    expect(profile([d, d, d]).teams.map((t) => [t.label, t.shownIn, t.drafts])).toEqual([
      ["BUF", 3, 3],
    ]);
  });

  describe("REQ-MP-05: reaches and value against the ADP of the season", () => {
    const withAdp = (mine: number, others: number) => {
      const d = draft({ m: many(8, WR), a: many(8, WR), b: many(8, WR) });
      const adp = new Map(
        d.picks.map((p) => [p.playerId, p.pickNo * (p.managerId === "m" ? mine : others)]),
      );
      return [d, adp] as const;
    };
    const judge = (mine: number, others: number) => {
      const all = [withAdp(mine, others), withAdp(mine, others), withAdp(mine, others)];
      return habits(
        all.map(([d]) => d),
        new Map(all.map(([d, adp]) => [d.draftId, adp])),
      );
    };

    it("tells a reach from value", () => {
      expect(judge(1, 1)).toEqual([]);
      expect(judge(1.5, 1)).toEqual(["Reaches for players: 3 of 3"]);
      expect(judge(0.5, 1)).toEqual(["Waits for value: 3 of 3"]);
    });

    it("is no habit when the others do the same", () => {
      expect(judge(1.5, 1.5)).toEqual([]);
    });

    it("shows nothing without the ADP of the season", () => {
      expect(habits([1, 2, 3].map(() => withAdp(1.5, 1)[0]))).toEqual([]);
    });
  });

  it("REQ-MP-06: lists the players he took in at least 2 drafts, most drafted first", () => {
    const d = (...ids: string[]) =>
      draft({ m: ids.map((playerId) => ({ ...WR, playerId })), a: [WR] });
    expect(profile([d("x", "y"), d("x", "z"), d("z", "x")]).players).toEqual([
      { playerId: "x", drafts: 3 },
      { playerId: "z", drafts: 2 },
    ]);
  });

  describe("REQ-MP-07: positions by round", () => {
    it("counts the drafts of the same kind as the opened draft", () => {
      const startup = draft({ m: [QB, RB], a: [WR, WR] });
      const other = draft({ m: [QB, { position: "K" }], a: [WR, WR] });
      const rookie = draft({ m: [WR], a: [WR] }, { mode: "rookie" });
      expect(profile([startup, other, rookie]).rounds).toEqual({
        mode: "startup",
        drafts: 2,
        rows: [
          { round: 1, QB: 2, RB: 0, WR: 0, TE: 0, other: 0 },
          { round: 2, QB: 0, RB: 1, WR: 0, TE: 0, other: 1 },
        ],
      });
    });

    it("uses his most frequent kind when he never did one like this", () => {
      const redraft = draft({ m: [RB], a: [WR] }, { mode: "redraft" });
      const rookie = draft({ m: [WR], a: [WR] }, { mode: "rookie" });
      expect(profile([rookie, redraft, redraft]).rounds).toEqual(
        jasmine.objectContaining({ mode: "redraft", drafts: 2 }),
      );
    });
  });

  it("is empty for a manager without drafts", () => {
    expect(profile([])).toEqual({
      drafts: 0,
      habits: [],
      teams: [],
      players: [],
      rounds: null,
    });
  });

  describe("REQ-MP-01: the line on the board", () => {
    it("names the 2 clearest habits with the drafts behind them", () => {
      const TE = { position: "TE" };
      const d = draft({ m: [QB, QB, RB, WR], a: [QB, TE, RB, WR], b: [QB, TE, RB, WR] });
      expect(boardNote(profile([d, d, d]))).toEqual({
        habits: ["QB early (3 of 3)", "TE late (3 of 3)"],
        drafts: "3 drafts",
      });
    });

    it("says when there is no clear habit or no history", () => {
      expect(boardNote(profile([draft({ m: [QB], a: [QB] })]))).toEqual({
        habits: [],
        drafts: "1 draft",
      });
      expect(boardNote(profile([]))).toEqual({ habits: [], drafts: "No draft history" });
    });
  });
});

function many4(make: () => HistoryDraft): HistoryDraft[] {
  return Array.from({ length: 4 }, make);
}
