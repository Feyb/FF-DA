import { runSimulation } from "./draft-simulation.util";
import { pStillAvailable } from "./survival.util";

describe("draft simulation", () => {
  const range = (from: number, to: number): number[] =>
    Array.from({ length: to - from + 1 }, (_, i) => from + i);
  /** 80 players with ADP 1 to 80, of which those before `from` are already drafted. */
  const field = (from: number) =>
    range(from, 80).map((n) => ({ playerId: `p${n}`, mean: n, std: 6, hazardFactor: 1 }));

  it("a player far past his usual pick rarely lasts another round", () => {
    const players = [{ playerId: "faller", mean: 20, std: 6, hazardFactor: 1 }, ...field(41)];
    const out = runSimulation({
      players,
      pickNumbers: range(41, 51),
      targetPlayerIds: ["faller", "p80"],
      trials: 2000,
    });
    const p = new Map(out.confidence.map((c) => [c.playerId, c.survivalRate]));
    expect(p.get("faller")!).toBeLessThan(0.1);
    expect(p.get("p80")!).toBeGreaterThan(0.95);
  });

  it("roughly agrees with the formula it replaces on the clock", () => {
    const players = field(10);
    const picks = range(10, 20);
    const out = runSimulation({
      players,
      pickNumbers: picks,
      targetPlayerIds: ["p18", "p30"],
      trials: 4000,
    });
    const p = new Map(out.confidence.map((c) => [c.playerId, c.survivalRate]));
    for (const id of ["p18", "p30"]) {
      const formula = pStillAvailable(players.find((x) => x.playerId === id)!, picks);
      expect(Math.abs(p.get(id)! - formula)).toBeLessThan(0.2);
    }
  });
});
