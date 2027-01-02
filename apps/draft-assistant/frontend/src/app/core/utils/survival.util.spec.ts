import { pickHazard, survivalOdds } from "./survival.util";

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);
/** Players with ADP `from` to 300, so that the first one is the best still available. */
const field = (from: number) => range(from, 300).map((mean) => ({ mean }));

describe("survival model (REQ-WB-02)", () => {
  it("is certain when nobody picks in between", () => {
    expect(survivalOdds([{ mean: 3 }, { mean: 4 }], [])).toEqual([1, 1]);
  });

  it("lets exactly one player go with each pick", () => {
    for (const [from, to] of [
      [2, 23],
      [41, 51],
      [120, 131],
    ]) {
      const gone = survivalOdds(field(from), range(from, to)).reduce((sum, p) => sum + 1 - p, 0);
      expect(gone).toBeCloseTo(to - from + 1, 6);
    }
  });

  it("gives a later ADP better odds", () => {
    const odds = survivalOdds(field(41), range(41, 51));
    for (let i = 1; i < odds.length; i++) expect(odds[i]).toBeGreaterThanOrEqual(odds[i - 1]);
  });

  it("gives a player who has fallen far little chance to fall further", () => {
    const [faller] = survivalOdds([{ mean: 20 }, ...field(41)], range(41, 51));
    expect(faller).toBeLessThan(0.15);
    expect(faller).toBeGreaterThan(0.01);
  });

  it("stays finite far past the ADP", () => {
    const hazard = pickHazard(2000, { mean: 1 });
    expect(Number.isFinite(hazard)).toBeTrue();
    expect(hazard).toBeGreaterThan(0);
    expect(
      survivalOdds([{ mean: 1 }, { mean: 2 }], [2000, 2001]).every(Number.isFinite),
    ).toBeTrue();
  });

  it("a position run lowers the odds", () => {
    const others = field(26);
    const picks = range(25, 30);
    const [calm] = survivalOdds([{ mean: 30 }, ...others], picks);
    const [run] = survivalOdds([{ mean: 30, hazardFactor: 1.5 }, ...others], picks);
    expect(run).toBeLessThan(calm);
  });
});
