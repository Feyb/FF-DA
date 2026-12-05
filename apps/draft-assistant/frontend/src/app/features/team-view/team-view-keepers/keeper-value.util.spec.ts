/// <reference types="jasmine" />

import { LeagueRoster, SleeperDraft, SleeperDraftPick } from "../../../core/models";
import {
  buildPickValueCurve,
  DEFAULT_KEEPER_RULES,
  draftedRoundsByPlayer,
  evaluateKeepers,
  isKeeperLeague,
  KeeperCandidate,
  KeeperRules,
  midRoundPickNumber,
  pickValueAt,
  resolveDraftRounds,
  resolveKeeperCost,
  resolveMaxKeepers,
  rosterPlayerIds,
  sanitizeKeeperRules,
  selectBestKeepers,
  selectCompletedDraft,
  totalRecommendedSurplus,
} from "./keeper-value.util";

const rules = (overrides: Partial<KeeperRules> = {}): KeeperRules => ({
  ...DEFAULT_KEEPER_RULES,
  overrides: {},
  ...overrides,
});

const pick = (player_id: string, round: number): SleeperDraftPick => ({
  player_id,
  round,
  pick_no: round,
});

const cand = (playerId: string, value: number, position = "RB"): KeeperCandidate => ({
  playerId,
  fullName: playerId,
  position,
  team: "KC",
  value,
});

describe("keeper-value.util", () => {
  describe("isKeeperLeague", () => {
    it("is true only for settings.type 1", () => {
      expect(isKeeperLeague({ type: 1 })).toBeTrue();
      expect(isKeeperLeague({ type: "1" })).toBeTrue();
      expect(isKeeperLeague({ type: 0 })).toBeFalse();
      expect(isKeeperLeague({ type: 2 })).toBeFalse();
      expect(isKeeperLeague(undefined)).toBeFalse();
    });
  });

  describe("resolveMaxKeepers", () => {
    it("prefers the user override, then max_keepers, then 3", () => {
      expect(resolveMaxKeepers({ max_keepers: 2 }, 5)).toBe(5);
      expect(resolveMaxKeepers({ max_keepers: 2 }, null)).toBe(2);
      expect(resolveMaxKeepers({ max_keepers: 0 }, null)).toBe(3);
      expect(resolveMaxKeepers({}, undefined)).toBe(3);
    });

    it("clamps to 1…20", () => {
      expect(resolveMaxKeepers({}, 0)).toBe(1);
      expect(resolveMaxKeepers({ max_keepers: 99 }, null)).toBe(20);
    });
  });

  describe("selectCompletedDraft", () => {
    it("returns the latest completed draft", () => {
      const drafts: SleeperDraft[] = [
        { draft_id: "a", league_id: "l", status: "complete", start_time: 1 },
        { draft_id: "b", league_id: "l", status: "complete", start_time: 5 },
        { draft_id: "c", league_id: "l", status: "pre_draft", start_time: 9 },
      ];
      expect(selectCompletedDraft(drafts)?.draft_id).toBe("b");
    });

    it("returns null without a completed draft", () => {
      expect(selectCompletedDraft([{ draft_id: "c", league_id: "l", status: "drafting" }])).toBe(
        null,
      );
      expect(selectCompletedDraft([])).toBeNull();
    });
  });

  describe("resolveDraftRounds", () => {
    it("uses draft settings.rounds, then roster slots, then 15", () => {
      const draft: SleeperDraft = { draft_id: "d", league_id: "l", settings: { rounds: 16 } };
      expect(resolveDraftRounds(draft, ["QB"])).toBe(16);
      expect(resolveDraftRounds(null, ["QB", "RB", "BN", "IR", "TAXI"])).toBe(3);
      expect(resolveDraftRounds(null, [])).toBe(15);
    });
  });

  describe("draftedRoundsByPlayer", () => {
    it("maps player → earliest round and skips empty picks", () => {
      const map = draftedRoundsByPlayer([pick("a", 3), pick("a", 2), pick("", 1), pick("b", 7)]);
      expect(map.get("a")).toBe(2);
      expect(map.get("b")).toBe(7);
      expect(map.size).toBe(2);
    });
  });

  describe("resolveKeeperCost", () => {
    const drafted = new Map([
      ["early", 1],
      ["mid", 5],
    ]);

    it("keeps drafted players in their drafted round by default", () => {
      expect(resolveKeeperCost("mid", drafted, rules(), 15)).toEqual({
        round: 5,
        source: "drafted",
        draftedRound: 5,
      });
    });

    it("applies rounds earlier, never before round 1", () => {
      expect(resolveKeeperCost("mid", drafted, rules({ roundsEarlier: 2 }), 15).round).toBe(3);
      expect(resolveKeeperCost("early", drafted, rules({ roundsEarlier: 2 }), 15).round).toBe(1);
    });

    it("charges undrafted players the last round, or the configured round", () => {
      expect(resolveKeeperCost("fa", drafted, rules(), 15)).toEqual({
        round: 15,
        source: "undrafted",
        draftedRound: null,
      });
      expect(resolveKeeperCost("fa", drafted, rules({ undraftedRound: 10 }), 15).round).toBe(10);
      expect(resolveKeeperCost("fa", drafted, rules({ undraftedRound: 40 }), 15).round).toBe(15);
    });

    it("uses a manual override first (clamped)", () => {
      const r = rules({ overrides: { mid: 2, fa: 99 } });
      expect(resolveKeeperCost("mid", drafted, r, 15)).toEqual({
        round: 2,
        source: "override",
        draftedRound: 5,
      });
      expect(resolveKeeperCost("fa", drafted, r, 15).round).toBe(15);
    });
  });

  describe("pick value curve", () => {
    it("computes the mid-round overall pick", () => {
      expect(midRoundPickNumber(1, 12)).toBe(6);
      expect(midRoundPickNumber(3, 12)).toBe(30);
      expect(midRoundPickNumber(2, 10)).toBe(15);
      expect(midRoundPickNumber(1, 1)).toBe(1);
    });

    it("sorts values desc and drops zero / invalid values", () => {
      expect(buildPickValueCurve([10, 0, 90, Number.NaN, 50])).toEqual([90, 50, 10]);
    });

    it("reads the value at a pick, clamping to the end of the pool", () => {
      const curve = [90, 50, 10];
      expect(pickValueAt(curve, 1)).toBe(90);
      expect(pickValueAt(curve, 2)).toBe(50);
      expect(pickValueAt(curve, 50)).toBe(10);
      expect(pickValueAt(curve, 0)).toBe(90);
      expect(pickValueAt([], 3)).toBe(0);
    });
  });

  describe("selectBestKeepers", () => {
    it("takes the best N with positive surplus", () => {
      const best = selectBestKeepers(
        [
          { playerId: "a", surplus: 5 },
          { playerId: "b", surplus: 20 },
          { playerId: "c", surplus: -1 },
          { playerId: "d", surplus: 0 },
          { playerId: "e", surplus: 10 },
        ],
        2,
      );
      expect(best.map((b) => b.playerId)).toEqual(["b", "e"]);
    });

    it("returns fewer than N when not enough positive surplus", () => {
      expect(selectBestKeepers([{ playerId: "a", surplus: -3 }], 3)).toEqual([]);
      expect(selectBestKeepers([{ playerId: "a", surplus: 3 }], 0)).toEqual([]);
    });
  });

  describe("evaluateKeepers", () => {
    // 2 teams → mid slot 1: round r → pick 2r − 1.
    const curve = [100, 90, 80, 70, 60, 50, 40, 30, 20, 10];
    const ctx = {
      draftedRounds: new Map([
        ["star", 1], // pick 1 → 100
        ["steal", 5], // pick 9 → 20
        ["meh", 3], // pick 5 → 60
      ]),
      rules: rules(),
      totalRounds: 5,
      teams: 2,
      curve,
      maxKeepers: 2,
    };

    it("computes surplus = value − pick value, sorted desc, and flags the best N", () => {
      const rows = evaluateKeepers(
        [cand("star", 95), cand("steal", 70), cand("meh", 55), cand("waiver", 45)],
        ctx,
      );
      expect(rows.map((r) => [r.playerId, r.pickNo, r.pickValue, r.surplus])).toEqual([
        ["steal", 9, 20, 50],
        ["waiver", 9, 20, 25],
        ["star", 1, 100, -5],
        ["meh", 5, 60, -5],
      ]);
      expect(rows.filter((r) => r.recommended).map((r) => r.playerId)).toEqual(["steal", "waiver"]);
      expect(totalRecommendedSurplus(rows)).toBe(75);
    });

    it("breaks surplus ties by value", () => {
      const rows = evaluateKeepers([cand("meh", 55), cand("star", 95)], ctx);
      expect(rows.map((r) => r.playerId)).toEqual(["star", "meh"]);
    });
  });

  describe("rosterPlayerIds", () => {
    it("merges players, reserve and taxi without duplicates", () => {
      const roster = {
        roster_id: 1,
        owner_id: "u",
        players: ["a", "b"],
        starters: [],
        reserve: ["b", "c"],
        taxi: ["d"],
        picks: null,
        settings: {},
      } as LeagueRoster;
      expect(rosterPlayerIds(roster)).toEqual(["a", "b", "c", "d"]);
    });
  });

  describe("sanitizeKeeperRules", () => {
    it("falls back to defaults for junk", () => {
      expect(sanitizeKeeperRules(null)).toEqual(rules());
      expect(sanitizeKeeperRules("x")).toEqual(rules());
    });

    it("keeps valid fields and drops invalid overrides", () => {
      expect(
        sanitizeKeeperRules({
          maxKeepers: 4,
          roundsEarlier: -2,
          undraftedRound: 0,
          overrides: { a: 3, b: "x", c: 0 },
        }),
      ).toEqual({ maxKeepers: 4, roundsEarlier: 0, undraftedRound: null, overrides: { a: 3 } });
    });
  });
});
