/// <reference types="jasmine" />

import type { SleeperTradedPick } from "../../core/models";
import { pickOwners } from "../draft/utils/pick-order.util";
import { describeMockDraft, type DraftSituation } from "./mock-draft-description.util";

const SETTINGS = { teams: 4, rounds: 4, mode: "startup" } as const;
const trade = (round: number, from: number, to: number): SleeperTradedPick => ({
  season: "2027",
  round,
  roster_id: from,
  previous_owner_id: from,
  owner_id: to,
});

/** The roster that owns each pick, in the order of the picks. */
const ownersOf = ({ draft, tradedPicks }: ReturnType<typeof describeMockDraft>) =>
  [...pickOwners(draft, tradedPicks)].sort(([a], [b]) => a - b).map(([, o]) => o.rosterId);

describe("describeMockDraft", () => {
  const order = { "1": 30, "2": 10, "3": 40, "4": 20 };

  it("REQ-MD-04: startup and redraft are snake, rookie drafts linear", () => {
    const snake = [1, 2, 3, 4, 4, 3, 2, 1, 1, 2, 3, 4, 4, 3, 2, 1];
    const linear = [1, 2, 3, 4, 1, 2, 3, 4, 1, 2, 3, 4, 1, 2, 3, 4];
    expect(ownersOf(describeMockDraft(SETTINGS, null))).toEqual(snake);
    expect(ownersOf(describeMockDraft({ ...SETTINGS, mode: "redraft" }, null))).toEqual(snake);
    expect(ownersOf(describeMockDraft({ ...SETTINGS, mode: "rookie" }, null))).toEqual(linear);
  });

  it("REQ-MD-23: takes order, type and reversal round from the situation", () => {
    const reversal: DraftSituation = {
      draft: { type: "snake", settings: { reversal_round: 3 }, slot_to_roster_id: order },
    };
    expect(ownersOf(describeMockDraft({ ...SETTINGS, mode: "rookie" }, reversal))).toEqual([
      30, 10, 40, 20, 20, 40, 10, 30, 20, 40, 10, 30, 30, 10, 40, 20,
    ]);
    const onlyOrder: DraftSituation = { draft: { slot_to_roster_id: order } };
    const rookie = describeMockDraft({ ...SETTINGS, mode: "rookie", rounds: 1 }, onlyOrder);
    expect(rookie.draft.type).toBe("linear");
    expect(ownersOf(rookie)).toEqual([30, 10, 40, 20]);
  });

  it("REQ-MD-23: a traded pick belongs to its new owner", () => {
    const description = describeMockDraft(
      { ...SETTINGS, rounds: 2 },
      { draft: { slot_to_roster_id: order }, tradedPicks: [trade(2, 20, 30)] },
    );
    expect(ownersOf(description)).toEqual([30, 10, 40, 20, 30, 40, 10, 30]);
  });

  it("REQ-MD-23: of the picks already made only the keepers count", () => {
    const { keepers } = describeMockDraft(SETTINGS, {
      draft: { slot_to_roster_id: order },
      tradedPicks: [trade(2, 20, 30)],
      keepers: [
        { player_id: "kept", pick_no: 3, round: 1, roster_id: 40, is_keeper: true },
        { player_id: "no roster", pick_no: 5, round: 2, is_keeper: true },
        { player_id: "picked", pick_no: 1, round: 1, roster_id: 30 },
      ],
    });
    expect(keepers.map((k) => [k.player_id, k.pick_no, k.roster_id])).toEqual([
      ["kept", 3, 40],
      ["no roster", 5, 30],
    ]);
  });

  it("REQ-MD-23: the seat of the user follows their roster", () => {
    const draft = { slot_to_roster_id: order };
    expect(describeMockDraft(SETTINGS, { draft, userRosterId: 40 }).userSlot).toBe(3);
    expect(describeMockDraft(SETTINGS, { draft }).userSlot).toBeNull();
  });

  it("REQ-MD-23: a situation for another number of teams does not count", () => {
    const situation: DraftSituation = {
      draft: { type: "linear", slot_to_roster_id: order },
      tradedPicks: [trade(1, 20, 30)],
      keepers: [{ player_id: "kept", pick_no: 3, round: 1, roster_id: 40, is_keeper: true }],
      userRosterId: 40,
    };
    const settings = { ...SETTINGS, teams: 5 };
    expect(describeMockDraft(settings, situation)).toEqual(describeMockDraft(settings, null));
  });
});
