/// <reference types="jasmine" />

import { SleeperDraft } from "../../../core/models";
import { buildDraftGradeInput, draftTeamsCount } from "./draft-report-input.util";

const draft: SleeperDraft = {
  draft_id: "d1",
  league_id: "l1",
  settings: { teams: 2 },
  slot_to_roster_id: { "1": 5, "2": 7 },
};

describe("draft-report-input.util", () => {
  it("reads the team count from settings, falling back to slot_to_roster_id", () => {
    expect(draftTeamsCount(draft)).toBe(2);
    expect(draftTeamsCount({ ...draft, settings: {} })).toBe(2);
    expect(draftTeamsCount(null)).toBe(0);
  });

  it("builds teams, picks and pool-relative consensus ranks", () => {
    const input = buildDraftGradeInput({
      draft,
      picks: [
        { player_id: "a", roster_id: 5, round: 1, pick_no: 1 },
        { player_id: "k1", roster_id: 7, round: 1, pick_no: 2 },
        { player_id: "", roster_id: 7, round: 2, pick_no: 3 },
      ],
      rows: [
        { playerId: "a", fullName: "A", position: "RB", rookie: true },
        { playerId: "b", fullName: "B", position: "WR", rookie: false },
        { playerId: "c", fullName: "C", position: "WR", rookie: true },
      ],
      valueByPlayer: new Map([
        ["a", 50],
        ["b", 99],
        ["c", 70],
      ]),
      rosterDisplayNames: { "5": "Five" },
      rosterPositions: ["QB"],
      userRosterId: 7,
      rookiePool: true,
    });

    expect(input.teams).toEqual([
      { key: "r5", name: "Five", isUser: false },
      { key: "r7", name: "Roster 7", isUser: true },
    ]);
    expect(input.picks.length).toBe(2);
    // Rookie pool: b (veteran) is not ranked; c outranks a.
    expect(input.players.get("c")?.consensusRank).toBe(1);
    expect(input.players.get("a")?.consensusRank).toBe(2);
    expect(input.players.get("b")?.consensusRank).toBeNull();
    expect(input.teamsCount).toBe(2);
  });

  it("falls back to draft slots when roster ids are missing", () => {
    const input = buildDraftGradeInput({
      draft: { draft_id: "d2", league_id: "", settings: { teams: 2 } },
      picks: [{ player_id: "a", draft_slot: 2, round: 1, pick_no: 1 }],
      rows: [],
      valueByPlayer: new Map(),
      rosterDisplayNames: {},
      rosterPositions: [],
      userRosterId: null,
      rookiePool: false,
    });
    expect(input.teams).toEqual([{ key: "s2", name: "Slot 2", isUser: false }]);
  });
});
