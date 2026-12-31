import { slotEligibility, solveLineup } from "./lineup-solver.util";

interface P {
  id: string;
  position: string;
  value: number;
}
const p = (id: string, position: string, value: number): P => ({ id, position, value });
const best = (slots: string[], players: P[]) =>
  solveLineup(
    slots,
    [...players].sort((a, b) => b.value - a.value),
  );
const total = (lineup: (P | null)[]) => lineup.reduce((sum, x) => sum + (x?.value ?? 0), 0);

describe("lineup solver (REQ-LU-01 to REQ-LU-03)", () => {
  it("does not let overlapping flex slots block a better lineup", () => {
    const lineup = best(
      ["WRRB_FLEX", "REC_FLEX"],
      [p("w", "WR", 100), p("r", "RB", 90), p("t", "TE", 10)],
    );
    expect(lineup.map((x) => x?.id)).toEqual(["r", "w"]);
    expect(total(lineup)).toBe(190);
  });

  it("puts the best players in their own slots and the next best in flex", () => {
    const lineup = best(
      ["FLEX", "QB", "RB", "SUPER_FLEX", "BN"],
      [p("r1", "RB", 80), p("r2", "RB", 70), p("q1", "QB", 60), p("q2", "QB", 50)],
    );
    expect(lineup.map((x) => x?.id)).toEqual(["r2", "q1", "r1", "q2", undefined]);
  });

  it("leaves slots empty that nobody can fill and ignores K and DEF", () => {
    expect(best(["QB", "TE", "K"], [p("q", "QB", 5), p("k", "K", 9)]).map((x) => x?.id)).toEqual([
      "q",
      undefined,
      undefined,
    ]);
  });

  it("matches an exhaustive search on random rosters", () => {
    const shapes = [
      ["QB", "RB", "WR", "TE", "WRRB_FLEX", "REC_FLEX"],
      ["RB", "WR", "WRRB_FLEX", "REC_FLEX", "FLEX"],
      ["QB", "WRRB_FLEX", "REC_FLEX", "REC_FLEX", "SUPER_FLEX"],
    ];
    const brute = (slots: string[], players: P[]): number => {
      if (slots.length === 0) return 0;
      const [slot, ...rest] = slots;
      let max = brute(rest, players);
      for (const x of players) {
        if (!slotEligibility(slot)!.includes(x.position)) continue;
        max = Math.max(
          max,
          x.value +
            brute(
              rest,
              players.filter((y) => y !== x),
            ),
        );
      }
      return max;
    };
    let seed = 7;
    const next = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    for (let i = 0; i < 60; i++) {
      const slots = shapes[i % shapes.length];
      const players = Array.from({ length: 7 }, (_, n) =>
        p(`${n}`, ["QB", "RB", "WR", "TE"][Math.floor(next() * 4)], Math.floor(next() * 100)),
      );
      const lineup = best(slots, players);
      expect(total(lineup)).toBe(brute(slots, players));
      lineup.forEach((x, s) => {
        if (x) expect(slotEligibility(slots[s])).toContain(x.position);
      });
    }
  });
});
