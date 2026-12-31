import { League, SleeperDraft } from "../../../core/models";
import { isSuperflexDraft, resolveDraftMode, receptionPoints } from "./draft-format.util";

const league = (type: number, over: Partial<League> = {}) =>
  ({ league_id: "l", season: "2026", settings: { type }, ...over }) as League;
const draft = (over: Partial<SleeperDraft> = {}): SleeperDraft => ({
  draft_id: "d",
  league_id: "l",
  type: "snake",
  settings: { player_type: 0 },
  ...over,
});

describe("resolveDraftMode", () => {
  it("uses rookie mode for a rookie draft in any league", () => {
    expect(resolveDraftMode(draft({ settings: { player_type: 1 } }), league(2))).toBe("rookie");
  });

  it("uses the league type for other drafts", () => {
    expect(resolveDraftMode(draft(), league(2))).toBe("startup");
    expect(resolveDraftMode(draft(), league(0))).toBe("redraft");
  });

  it("reads the scoring type when the league is unknown", () => {
    const withScoring = (scoring_type: string) =>
      draft({ league_id: "", metadata: { scoring_type } });
    expect(resolveDraftMode(withScoring("dynasty_ppr"), null)).toBe("startup");
    expect(resolveDraftMode(withScoring("half_ppr"), null)).toBe("redraft");
    expect(resolveDraftMode(draft(), null)).toBe("startup");
  });

  it("falls back to the league without a draft", () => {
    expect(resolveDraftMode(null, league(0))).toBe("redraft");
    expect(resolveDraftMode(null, null)).toBe("startup");
  });
});

describe("league format", () => {
  it("detects superflex from the league or the draft", () => {
    expect(isSuperflexDraft(draft(), league(0, { roster_positions: ["QB", "SUPER_FLEX"] }))).toBe(
      true,
    );
    expect(isSuperflexDraft(draft(), league(0, { roster_positions: ["QB"] }))).toBe(false);
    expect(isSuperflexDraft(draft({ settings: { slots_super_flex: 1 } }), null)).toBe(true);
    expect(isSuperflexDraft(draft({ metadata: { scoring_type: "dynasty_2qb" } }), null)).toBe(true);
  });

  it("reads the points per reception", () => {
    expect(receptionPoints(draft(), league(0, { scoring_settings: { rec: 1 } }))).toBe(1);
    expect(receptionPoints(draft(), league(0, { scoring_settings: { pass_td: 6 } }))).toBe(0);
    expect(receptionPoints(draft({ metadata: { scoring_type: "ppr" } }), null)).toBe(1);
    expect(receptionPoints(draft({ metadata: { scoring_type: "std" } }), null)).toBe(0);
    expect(receptionPoints(draft(), null)).toBe(0.5);
  });
});
