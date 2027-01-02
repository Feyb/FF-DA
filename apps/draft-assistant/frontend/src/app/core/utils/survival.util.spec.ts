import { estimateSigma, pickHazard, pStillAvailable } from "./survival.util";

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

describe("survival model", () => {
  it("starts from the fact that the player is available now", () => {
    // ADP 30, sd 5. From pick 25 to pick 31: (1 - Phi(0.1)) / (1 - Phi(-1.1)) = 0.46017 / 0.86433.
    expect(pStillAvailable({ mean: 30, std: 5 }, range(25, 30))).toBeCloseTo(0.5324, 3);
  });

  it("is certain when nobody picks in between", () => {
    expect(pStillAvailable({ mean: 3, std: 1 }, [])).toBe(1);
  });

  it("gives a player who has fallen far little chance to fall further", () => {
    // ADP 20, still there at pick 41, next pick 52.
    expect(pStillAvailable({ mean: 20, std: estimateSigma(20) }, range(41, 51))).toBeLessThan(0.01);
    expect(pStillAvailable({ mean: 20, std: 8 }, range(41, 51))).toBeLessThan(0.1);
  });

  it("stays finite far past the ADP", () => {
    const hazard = pickHazard(200, { mean: 5, std: 1.5 });
    expect(Number.isFinite(hazard)).toBeTrue();
    expect(hazard).toBeGreaterThan(1);
  });

  it("a position run lowers the odds", () => {
    const adp = { mean: 30, std: 5 };
    expect(pStillAvailable(adp, range(25, 30), { hazardFactor: 1.5 })).toBeLessThan(
      pStillAvailable(adp, range(25, 30)),
    );
  });
});
