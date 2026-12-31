import {
  runHazardFactors,
  countRecentPositionPicks,
  EXPECTED_RUN_RATE,
  POSITION_RUN_WINDOW,
} from "./board-state.util";

function makePicks(
  positions: string[],
  playerIdToPos: Map<string, string>,
): Array<{ player_id: string; pick_no: number }> {
  return positions.map((pos, i) => {
    const id = `${pos}_${i}`;
    playerIdToPos.set(id, pos);
    return { player_id: id, pick_no: i + 1 };
  });
}

describe("runHazardFactors", () => {
  const factors = (positions: string[]): Record<string, number> => {
    const posMap = new Map<string, string>();
    return runHazardFactors(makePicks(positions, posMap), posMap);
  };

  it("is 1 for every position without picks or with the usual mix", () => {
    expect(factors([])).toEqual({ QB: 1, RB: 1, WR: 1, TE: 1 });
    expect(factors(["WR", "WR", "RB", "RB"])["WR"]).toBe(1);
  });

  it("raises only the position on a run, by at most half", () => {
    const run = factors(["QB", "QB", "QB", "WR", "RB", "QB"]);
    // 4 QBs, usual 0.84 of 6 picks: 1 + 3.16 x 0.15.
    expect(run["QB"]).toBeCloseTo(1.474, 3);
    expect(run["RB"]).toBe(1);
    expect(factors(["TE", "TE", "TE", "TE", "TE", "TE"])["TE"]).toBe(1.5);
  });

  it("looks only at the latest picks", () => {
    expect(factors(["QB", "QB", "QB", "WR", "WR", "WR", "RB", "RB", "RB"])["QB"]).toBe(1);
  });
});

describe("countRecentPositionPicks", () => {
  it("counts picks correctly within the window", () => {
    const posMap = new Map([
      ["p1", "WR"],
      ["p2", "WR"],
      ["p3", "RB"],
      ["p4", "WR"],
    ]);
    const picks = [
      { player_id: "p1", pick_no: 1 },
      { player_id: "p2", pick_no: 2 },
      { player_id: "p3", pick_no: 3 },
      { player_id: "p4", pick_no: 4 },
    ];
    const counts = countRecentPositionPicks(picks, posMap, 6);
    expect(counts["WR"]).toBe(3);
    expect(counts["RB"]).toBe(1);
    expect(counts["QB"]).toBe(0);
    expect(counts["TE"]).toBe(0);
  });
});

describe("POSITION_RUN_WINDOW", () => {
  it("is 6", () => expect(POSITION_RUN_WINDOW).toBe(6));
});

describe("EXPECTED_RUN_RATE", () => {
  it("sums to ≤ 1.0", () => {
    const total = Object.values(EXPECTED_RUN_RATE).reduce((a, b) => a + b, 0);
    expect(total).toBeLessThanOrEqual(1.0);
  });
});
