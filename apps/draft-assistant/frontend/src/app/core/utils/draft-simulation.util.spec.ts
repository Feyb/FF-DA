import { runSimulation } from "./draft-simulation.util";
import { pickHazards, survivalOdds } from "./survival.util";

describe("draft simulation", () => {
  const range = (from: number, to: number): number[] =>
    Array.from({ length: to - from + 1 }, (_, i) => from + i);
  /** 80 players with ADP 1 to 80, of which those before `from` are already drafted. */
  const field = (from: number) =>
    range(from, 80).map((n) => ({
      playerId: `p${n}`,
      mean: n,
      hazardFactor: 1,
    }));

  it("a player far past his usual pick rarely lasts another round", () => {
    const players = [{ playerId: "faller", mean: 20, hazardFactor: 1 }, ...field(41)];
    const out = runSimulation({
      players,
      pickNumbers: range(41, 51),
      targetPlayerIds: ["faller", "p80"],
      trials: 2000,
    });
    const p = new Map(out.confidence.map((c) => [c.playerId, c.survivalRate]));
    expect(p.get("faller")!).toBeLessThan(0.15);
    expect(p.get("p80")!).toBeGreaterThan(0.95);
  });

  it("REQ-HO-04: habits move the simulation and the formula by the same factors", () => {
    // One player against a crowd that is as likely with every pick, so that both can be compared.
    const crowd = Array.from({ length: 400 }, (_, i) => ({
      playerId: `c${i}`,
      mean: 30,
      hazardFactor: 1,
    }));
    const picks = range(20, 29);
    const habitFactors = picks.map((_, i) => (i < 5 ? 1.5 : 0.67));
    const odds = (factors?: number[]) => {
      const wanted = {
        playerId: "x",
        mean: 24,
        hazardFactor: 1,
        habitFactors: factors,
      };
      const out = runSimulation({
        players: [wanted, ...crowd],
        pickNumbers: picks,
        targetPlayerIds: ["x"],
        trials: 3000,
      });
      return { simulated: out.confidence[0].survivalRate, wanted };
    };
    expect(odds(picks.map(() => 1.5)).simulated).toBeLessThan(odds().simulated);
    expect(pickHazards(odds(habitFactors).wanted, picks, { habitFactors })).toEqual(
      pickHazards(odds().wanted, picks).map((hazard, i) => hazard * habitFactors[i]),
    );
  });

  it("agrees with the formula it replaces on the clock", () => {
    const players = field(10);
    const picks = range(10, 20);
    const out = runSimulation({
      players,
      pickNumbers: picks,
      targetPlayerIds: ["p18", "p30"],
      trials: 4000,
    });
    const p = new Map(out.confidence.map((c) => [c.playerId, c.survivalRate]));
    const formula = survivalOdds(players, picks);
    for (const id of ["p18", "p30"]) {
      const index = players.findIndex((x) => x.playerId === id);
      expect(Math.abs(p.get(id)! - formula[index])).toBeLessThan(0.05);
    }
  });
});
