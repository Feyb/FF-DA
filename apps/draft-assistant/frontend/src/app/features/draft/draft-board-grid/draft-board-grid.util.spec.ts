import {
  buildGridHeaders,
  buildGridRows,
  formatPickLabel,
  mapRosterAvatarIds,
  pickInRoundFromPickNo,
} from "./draft-board-grid.util";
import { pickOwners } from "../utils/pick-order.util";
import {
  LeagueRoster,
  LeagueUser,
  SleeperDraft,
  SleeperDraftPick,
  SleeperTradedPick,
} from "../../../core/models";

describe("draft-board-grid.util", () => {
  // ------------------------------------------------------------------ //
  // pickInRoundFromPickNo
  // ------------------------------------------------------------------ //
  describe("pickInRoundFromPickNo", () => {
    it("pick 1 in a 10-team draft → position 1", () => {
      expect(pickInRoundFromPickNo(1, 10)).toBe(1);
    });

    it("pick 10 in a 10-team draft → position 10", () => {
      expect(pickInRoundFromPickNo(10, 10)).toBe(10);
    });

    it("pick 11 in a 10-team draft → position 1 (start of round 2)", () => {
      expect(pickInRoundFromPickNo(11, 10)).toBe(1);
    });

    it("pick 20 in a 10-team draft → position 10 (end of round 2)", () => {
      expect(pickInRoundFromPickNo(20, 10)).toBe(10);
    });
  });

  // ------------------------------------------------------------------ //
  // formatPickLabel
  // ------------------------------------------------------------------ //
  describe("formatPickLabel", () => {
    it('formats "1.01" for round 1, pick 1 in a 10-team draft', () => {
      expect(formatPickLabel(1, 1, 10)).toBe("1.01");
    });

    it('formats "2.01" for the first pick of round 2 (pick 11)', () => {
      // In snake round 2, slot 10 has pickNo=11 → within-round position = 1
      expect(formatPickLabel(2, 11, 10)).toBe("2.01");
    });

    it('formats "4.3" style for single-digit teams', () => {
      // 4-team draft, round 1, pick 3 → "1.3"
      expect(formatPickLabel(1, 3, 4)).toBe("1.3");
    });
  });

  // ------------------------------------------------------------------ //
  // buildGridHeaders
  // ------------------------------------------------------------------ //
  describe("buildGridHeaders", () => {
    const baseDraft = {
      draft_id: "d1",
      league_id: "l1",
      settings: { teams: 2 },
      slot_to_roster_id: { "1": 10, "2": 20 },
      draft_order: { userA: 1, userB: 2 },
    };

    it("returns one header per team slot", () => {
      const headers = buildGridHeaders(baseDraft, {}, {}, null);
      expect(headers.length).toBe(2);
    });

    it("uses display name from rosterDisplayNames", () => {
      const headers = buildGridHeaders(baseDraft, { "10": "Alice", "20": "Bob" }, {}, null);
      expect(headers[0].displayName).toBe("Alice");
      expect(headers[1].displayName).toBe("Bob");
    });

    it('falls back to "Slot N" when display name is missing', () => {
      const headers = buildGridHeaders(baseDraft, {}, {}, null);
      expect(headers[0].displayName).toBe("Slot 1");
    });

    it("marks the correct header as isMyTeam when currentUserId matches", () => {
      const headers = buildGridHeaders(baseDraft, {}, {}, "userA");
      expect(headers[0].isMyTeam).toBeTrue();
      expect(headers[1].isMyTeam).toBeFalse();
    });

    it("includes avatarId from rosterAvatarIds", () => {
      const headers = buildGridHeaders(baseDraft, {}, { "10": "abc123" }, null);
      expect(headers[0].avatarId).toBe("abc123");
      expect(headers[1].avatarId).toBeNull();
    });

    it("returns empty array when settings.teams is 0", () => {
      const draft = { ...baseDraft, settings: { teams: 0 } };
      expect(buildGridHeaders(draft, {}, {}, null)).toEqual([]);
    });
  });

  // ------------------------------------------------------------------ //
  // buildGridRows
  // ------------------------------------------------------------------ //
  describe("buildGridRows", () => {
    it("shows the same owner as the shared pick order, with third-round reversal and trades", () => {
      const draft: SleeperDraft = {
        draft_id: "d",
        league_id: "l",
        type: "snake",
        settings: { teams: 2, rounds: 3, reversal_round: 3 },
        slot_to_roster_id: { "1": 11, "2": 12 },
      };
      const traded: SleeperTradedPick[] = [
        { season: "2026", round: 2, roster_id: 11, previous_owner_id: 11, owner_id: 12 },
      ];
      const rows = buildGridRows(draft, [], {}, new Map(), null, traded);
      // Round 3 repeats the direction of round 2: slot 2 picks first again.
      expect(rows[2].cells.map((c) => c.pickNo)).toEqual([6, 5]);
      expect(rows[1].cells.map((c) => c.rosterId)).toEqual([12, 12]);
      const owners = pickOwners(draft, traded);
      for (const cell of rows.flatMap((r) => r.cells)) {
        expect(cell.rosterId).toBe(owners.get(cell.pickNo)!.rosterId);
      }
    });

    it("marks the first open pick as current when keepers are pre-filled", () => {
      const draft: SleeperDraft = {
        draft_id: "d",
        league_id: "l",
        type: "snake",
        settings: { teams: 2, rounds: 2 },
      };
      const picks = [{ pick_no: 3, round: 2, player_id: "k" }];
      const cells = buildGridRows(draft, picks, {}, new Map(), null).flatMap((r) => r.cells);
      expect(cells.filter((c) => c.isCurrentPick).map((c) => c.pickNo)).toEqual([1]);
    });

    const baseDraft = {
      draft_id: "d1",
      league_id: "l1",
      type: "snake",
      settings: { teams: 2, rounds: 2 },
      slot_to_roster_id: { "1": 10, "2": 20 },
      draft_order: { userA: 1, userB: 20 },
    };

    it("returns 2 rows for a 2-round draft", () => {
      const rows = buildGridRows(baseDraft, [], {}, new Map(), null);
      expect(rows.length).toBe(2);
    });

    it("each row has a cell per team", () => {
      const rows = buildGridRows(baseDraft, [], {}, new Map(), null);
      expect(rows[0].cells.length).toBe(2);
      expect(rows[1].cells.length).toBe(2);
    });

    it("round 1 flows right, round 2 flows left for snake", () => {
      const rows = buildGridRows(baseDraft, [], {}, new Map(), null);
      expect(rows[0].flowRight).toBeTrue();
      expect(rows[1].flowRight).toBeFalse();
    });

    it("all rounds flow right for linear drafts", () => {
      const linearDraft = { ...baseDraft, type: "linear" };
      const rows = buildGridRows(linearDraft, [], {}, new Map(), null);
      expect(rows[0].flowRight).toBeTrue();
      expect(rows[1].flowRight).toBeTrue();
    });

    it("assigns correct pick numbers to cells", () => {
      const rows = buildGridRows(baseDraft, [], {}, new Map(), null);
      // Round 1: slot 1 → pick 1, slot 2 → pick 2
      expect(rows[0].cells[0].pickNo).toBe(1);
      expect(rows[0].cells[1].pickNo).toBe(2);
      // Round 2 snake: slot 1 → pick 4 (last), slot 2 → pick 3 (first)
      expect(rows[1].cells[0].pickNo).toBe(4);
      expect(rows[1].cells[1].pickNo).toBe(3);
    });

    it("populates pick cell from picks array", () => {
      const pick: SleeperDraftPick = {
        pick_no: 1,
        round: 1,
        player_id: "p123",
        roster_id: 10,
        metadata: { position: "QB", last_name: "Mahomes" },
      };
      const rows = buildGridRows(baseDraft, [pick], {}, new Map(), null);
      const cell = rows[0].cells[0];
      expect(cell.pick).toEqual(pick);
      expect(cell.position).toBe("QB");
      expect(cell.playerLastName).toBe("Mahomes");
    });

    it("falls back to playerNameMap for last name when metadata is absent", () => {
      const pick: SleeperDraftPick = {
        pick_no: 1,
        round: 1,
        player_id: "p123",
        roster_id: 10,
      };
      const rows = buildGridRows(baseDraft, [pick], { p123: "Patrick Mahomes" }, new Map(), null);
      expect(rows[0].cells[0].playerLastName).toBe("Mahomes");
    });

    it("marks the current pick cell", () => {
      // No picks yet, so pick #1 is the current pick
      const rows = buildGridRows(baseDraft, [], {}, new Map(), null);
      expect(rows[0].cells[0].isCurrentPick).toBeTrue();
      expect(rows[0].cells[1].isCurrentPick).toBeFalse();
    });

    it("marks my-team cells when currentUserId is provided", () => {
      const rows = buildGridRows(baseDraft, [], {}, new Map(), "userA");
      // userA → slot 1 → rosterId 10; column 0 (slot 1) is my team
      expect(rows[0].cells[0].isMyTeam).toBeTrue();
      expect(rows[0].cells[1].isMyTeam).toBeFalse();
    });

    it("returns empty when teams or rounds are 0", () => {
      const emptyDraft = { ...baseDraft, settings: { teams: 0, rounds: 0 } };
      expect(buildGridRows(emptyDraft, [], {}, new Map(), null)).toEqual([]);
    });

    // ---- isTraded ---- //

    it("flags a cell as isTraded when the traded_picks endpoint includes its round + original roster", () => {
      const tradedPick: SleeperTradedPick = {
        season: "2024",
        round: 1,
        roster_id: 10, // original owner of slot 1
        previous_owner_id: 10,
        owner_id: 20, // now owned by team 2
      };
      const rows = buildGridRows(baseDraft, [], {}, new Map(), null, [tradedPick]);
      // Slot 1 (rosterId 10) round 1 should be traded
      expect(rows[0].cells[0].isTraded).toBeTrue();
      // Slot 2 (rosterId 20) round 1 should not be traded
      expect(rows[0].cells[1].isTraded).toBeFalse();
    });

    it("flags a drafted pick as isTraded when its roster_id differs from the original slot owner", () => {
      // Slot 1 originally belongs to roster 10, but the pick was drafted by roster 20
      const pick: SleeperDraftPick = {
        pick_no: 1,
        round: 1,
        player_id: "p1",
        roster_id: 20, // traded — now held by roster 20
        draft_slot: 1,
      };
      const rows = buildGridRows(baseDraft, [pick], {}, new Map(), null, []);
      expect(rows[0].cells[0].isTraded).toBeTrue();
    });

    it("does not flag a drafted pick as isTraded when roster_id matches the original slot owner", () => {
      const pick: SleeperDraftPick = {
        pick_no: 1,
        round: 1,
        player_id: "p1",
        roster_id: 10, // same as slot 1 original owner — not traded
        draft_slot: 1,
      };
      const rows = buildGridRows(baseDraft, [pick], {}, new Map(), null, []);
      expect(rows[0].cells[0].isTraded).toBeFalse();
    });

    it("returns isTraded false for all cells when tradedPicks is empty", () => {
      const rows = buildGridRows(baseDraft, [], {}, new Map(), null, []);
      for (const row of rows) {
        for (const cell of row.cells) {
          expect(cell.isTraded).toBeFalse();
        }
      }
    });

    it("resolves effective roster_id from traded_picks owner_id before the pick is made", () => {
      const tradedPick: SleeperTradedPick = {
        season: "2024",
        round: 1,
        roster_id: 10,
        previous_owner_id: 10,
        owner_id: 20,
      };
      const rows = buildGridRows(baseDraft, [], {}, new Map(), null, [tradedPick]);
      expect(rows[0].cells[0].rosterId).toBe(20);
      expect(rows[0].cells[0].tradedToDisplayName).toBe("Roster 20");
    });

    it("sets tradedToDisplayName to the new owner's team name for traded picks", () => {
      const tradedPick: SleeperTradedPick = {
        season: "2024",
        round: 1,
        roster_id: 10,
        previous_owner_id: 10,
        owner_id: 20,
      };
      const rows = buildGridRows(baseDraft, [], {}, new Map(), null, [tradedPick], {
        "10": "Alice",
        "20": "Bob",
      });
      expect(rows[0].cells[0].tradedToDisplayName).toBe("Bob");
      expect(rows[0].cells[1].tradedToDisplayName).toBeNull();
    });

    it("keeps drafted picks under their drafter after a third-round reversal, marking only real trades", () => {
      // Real order for slots 1-2-3: 1-2-3, 3-2-1, 3-2-1, 1-2-3. Slot 2 traded its 4th to slot 3.
      const draft: SleeperDraft = {
        ...baseDraft,
        settings: { teams: 3, rounds: 4, reversal_round: 3 },
        slot_to_roster_id: { "1": 10, "2": 20, "3": 30 },
      };
      const slotOrder = [1, 2, 3, 3, 2, 1, 3, 2, 1, 1, 2, 3];
      const picks = slotOrder.map((slot, i): SleeperDraftPick => {
        const round = Math.floor(i / 3) + 1;
        const rosterId = round === 4 && slot === 2 ? 30 : slot * 10;
        return {
          pick_no: i + 1,
          round,
          player_id: `p${i + 1}`,
          draft_slot: slot,
          roster_id: rosterId,
        };
      });

      const cells = buildGridRows(draft, picks, {}, new Map(), null).flatMap((r) => r.cells);

      for (const cell of cells) expect(cell.pick?.draft_slot).toBe(cell.slot);
      expect(cells.filter((c) => c.isTraded).map((c) => c.pickLabel)).toEqual(["4.2"]);
    });
  });

  // ------------------------------------------------------------------ //
  // mapRosterAvatarIds
  // ------------------------------------------------------------------ //
  describe("mapRosterAvatarIds", () => {
    const rosters: LeagueRoster[] = [
      {
        roster_id: 1,
        owner_id: "u1",
        players: [],
        starters: [],
        reserve: null,
        picks: null,
        settings: {},
      },
      {
        roster_id: 2,
        owner_id: null,
        players: [],
        starters: [],
        reserve: null,
        picks: null,
        settings: {},
      },
    ];

    const users: LeagueUser[] = [{ user_id: "u1", display_name: "Alice", avatar: "avt1" }];

    it("maps roster_id to avatar when user has avatar", () => {
      const result = mapRosterAvatarIds(rosters, users);
      expect(result["1"]).toBe("avt1");
    });

    it("maps null when roster has no owner", () => {
      const result = mapRosterAvatarIds(rosters, users);
      expect(result["2"]).toBeNull();
    });

    it("maps null when user has no avatar", () => {
      const usersNoAvatar: LeagueUser[] = [
        { user_id: "u1", display_name: "Alice", avatar: undefined },
      ];
      const result = mapRosterAvatarIds(rosters, usersNoAvatar);
      expect(result["1"]).toBeNull();
    });
  });
});
