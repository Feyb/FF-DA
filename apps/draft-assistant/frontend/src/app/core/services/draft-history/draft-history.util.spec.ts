/// <reference types="jasmine" />

import type { SleeperDraft, SleeperDraftPick } from "../../models";
import { draftWeight, HistoryDraft, isHistoryDraft, toHistoryDraft } from "./draft-history.util";

const NOW = Date.UTC(2027, 0, 1);
const YEAR = 365.25 * 86_400_000;

function sleeperDraft(overrides: Partial<SleeperDraft> = {}): SleeperDraft {
  return {
    draft_id: "d1",
    league_id: "l1",
    season: "2025",
    status: "complete",
    type: "snake",
    start_time: NOW - YEAR,
    metadata: { scoring_type: "dynasty_2qb" },
    settings: { teams: 2, rounds: 20, player_type: 0 },
    ...overrides,
  };
}

function sleeperPick(pickNo: number, overrides: Partial<SleeperDraftPick> = {}): SleeperDraftPick {
  return {
    pick_no: pickNo,
    round: Math.ceil(pickNo / 2),
    player_id: `p${pickNo}`,
    picked_by: "m1",
    metadata: { position: "WR", team: "BUF", years_exp: "3" },
    ...overrides,
  };
}

const modeOf = (overrides: Partial<SleeperDraft>) => toHistoryDraft(sleeperDraft(overrides), []);

describe("draft history (REQ-HIST)", () => {
  it("REQ-HIST-01: counts finished drafts only, and no auctions", () => {
    expect(isHistoryDraft(sleeperDraft())).toBeTrue();
    expect(isHistoryDraft(sleeperDraft({ type: "linear" }))).toBeTrue();
    expect(isHistoryDraft(sleeperDraft({ type: "auction" }))).toBeFalse();
    expect(isHistoryDraft(sleeperDraft({ status: "drafting" }))).toBeFalse();
  });

  it("REQ-HIST-01: leaves out kept players", () => {
    const { picks } = toHistoryDraft(sleeperDraft(), [
      sleeperPick(1, { is_keeper: true }),
      sleeperPick(2, { is_keeper: null as unknown as undefined }),
    ]);
    expect(picks.map((p) => p.playerId)).toEqual(["p2"]);
  });

  it("keeps what the player was at the time of the draft", () => {
    const { picks } = toHistoryDraft(sleeperDraft(), [
      sleeperPick(3, { metadata: { position: "QB", team: "KC", years_exp: "0" } }),
      sleeperPick(4, { picked_by: "", metadata: { position: "RB", team: "" } }),
    ]);
    expect(picks).toEqual([
      {
        pickNo: 3,
        round: 2,
        managerId: "m1",
        playerId: "p3",
        position: "QB",
        team: "KC",
        rookie: true,
      },
      {
        pickNo: 4,
        round: 2,
        managerId: null,
        playerId: "p4",
        position: "RB",
        team: null,
        rookie: false,
      },
    ]);
  });

  it("REQ-HIST-02: knows the kind and the format of a draft", () => {
    expect(modeOf({})).toEqual(jasmine.objectContaining({ mode: "startup", superflex: true }));
    expect(modeOf({ metadata: { scoring_type: "half_ppr" } })).toEqual(
      jasmine.objectContaining({ mode: "redraft", superflex: false, receptionPoints: 0.5 }),
    );
    expect(modeOf({ settings: { teams: 12, rounds: 4, player_type: 1 } }).mode).toBe("rookie");
  });

  it("REQ-HIST-02: a short dynasty draft is a rookie draft even when veterans were allowed", () => {
    expect(modeOf({ settings: { teams: 12, rounds: 4, player_type: 0 } }).mode).toBe("rookie");
  });

  describe("weight of a draft (REQ-HIST-03)", () => {
    const current = {
      mode: "startup",
      superflex: true,
      ownLeagueIds: ["mine", "mine-last-year"],
      now: NOW,
    } as const;
    const weight = (overrides: Partial<HistoryDraft>) =>
      draftWeight(
        {
          ...toHistoryDraft(sleeperDraft(), []),
          mode: "redraft",
          superflex: false,
          startTime: NOW,
          ...overrides,
        },
        current,
      );

    it("is 1 for a draft of today that has nothing in common", () => {
      expect(weight({})).toBe(1);
    });

    it("is halved for every 2 years of age", () => {
      expect(weight({ startTime: NOW - 2 * YEAR })).toBeCloseTo(0.5, 6);
      expect(weight({ startTime: NOW - 4 * YEAR })).toBeCloseTo(0.25, 6);
    });

    it("is doubled for the same kind, the same quarterback format and the own league", () => {
      expect(weight({ mode: "startup" })).toBe(2);
      expect(weight({ superflex: true })).toBe(2);
      expect(weight({ leagueId: "mine" })).toBe(2);
      expect(weight({ leagueId: "mine-last-year" })).toBe(2);
      expect(weight({ mode: "startup", superflex: true, leagueId: "mine" })).toBe(8);
    });

    it("does not grow for a draft with a start time in the future", () => {
      expect(weight({ startTime: NOW + YEAR })).toBe(1);
    });
  });
});
