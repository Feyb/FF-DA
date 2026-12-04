import { TeamViewPlayer } from "../models";
import { LineupSuggestionService } from "./lineup-suggestion.service";
import { SleeperWeeklyProjection } from "../adapters/sleeper/sleeper-projections.util";

const tvp = (playerId: string, position: string, team: string | null = "KC"): TeamViewPlayer =>
  ({ playerId, fullName: `P${playerId}`, position, team, injuryStatus: null }) as TeamViewPlayer;

const proj = (playerId: string, team: string, stats: Record<string, number>) =>
  [playerId, { playerId, team, opponent: "OPP", stats }] as [string, SleeperWeeklyProjection];

describe("LineupSuggestionService.buildStartSitPlan", () => {
  const service = new LineupSuggestionService();
  const base = {
    rosterPositions: ["QB", "BN"],
    starterIds: ["a"],
    players: [tvp("a", "QB"), tvp("b", "QB", "BUF")],
    matchups: new Map(),
    consensusValues: new Map<string, number>(),
  };

  it("uses projections and infers byes from teams without a game", () => {
    const projections = new Map([proj("a", "KC", { pass_td: 2 }), proj("x", "DAL", {})]);
    const teams = new Set(["KC", "OPP", "DAL"]);
    const { plan, source } = service.buildStartSitPlan({
      ...base,
      projections,
      teamsWithGames: teams,
      players: [tvp("a", "QB"), tvp("b", "QB", "BUF")],
    });
    expect(source).toBe("projections");
    expect(plan.current[0].player?.score).toBe(12);
    expect(plan.swaps).toEqual([]);
  });

  it("flags a starter on bye and starts the backup", () => {
    const projections = new Map([
      proj("a", "KC", { pass_td: 3 }),
      proj("b", "BUF", { pass_td: 1 }),
    ]);
    const { plan } = service.buildStartSitPlan({
      ...base,
      projections,
      teamsWithGames: new Set(["BUF", "OPP"]),
    });
    expect(plan.flaggedStarters[0]?.zeroReason).toBe("bye");
    expect(plan.optimal[0].player?.playerId).toBe("b");
  });

  it("falls back to consensus values when projections are empty", () => {
    const { plan, source } = service.buildStartSitPlan({
      ...base,
      projections: new Map(),
      teamsWithGames: null,
      consensusValues: new Map([
        ["a", 3000],
        ["b", 5000],
      ]),
    });
    expect(source).toBe("consensus");
    expect(plan.swaps[0].start.playerId).toBe("b");
    expect(plan.swaps[0].gain).toBe(2000);
  });
});
