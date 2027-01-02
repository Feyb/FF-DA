/// <reference types="jasmine" />

import {
  bestIndices,
  buildCompareRows,
  COMPARE_EMPTY,
  ComparePlayerSnapshot,
  fmtNum,
  mergeSnapshot,
  sanitizeSelection,
  toCompareSnapshot,
  toggleSelection,
} from "./compare.util";

function snap(id: string, overrides: Partial<ComparePlayerSnapshot> = {}): ComparePlayerSnapshot {
  return { playerId: id, fullName: `Player ${id}`, position: "WR", ...overrides };
}

describe("compare.util", () => {
  describe("toggleSelection", () => {
    it("adds a new player at the end", () => {
      const r = toggleSelection([snap("a")], snap("b"));
      expect(r.next.map((p) => p.playerId)).toEqual(["a", "b"]);
      expect(r.dropped).toBeNull();
    });

    it("removes an already-selected player", () => {
      const r = toggleSelection([snap("a"), snap("b")], snap("a"));
      expect(r.next.map((p) => p.playerId)).toEqual(["b"]);
      expect(r.dropped).toBeNull();
    });

    it("drops the oldest selection when exceeding the max", () => {
      const current = ["a", "b", "c", "d"].map((id) => snap(id));
      const r = toggleSelection(current, snap("e"), 4);
      expect(r.next.map((p) => p.playerId)).toEqual(["b", "c", "d", "e"]);
      expect(r.dropped?.playerId).toBe("a");
    });
  });

  describe("sanitizeSelection", () => {
    it("returns [] for non-arrays", () => {
      expect(sanitizeSelection(null)).toEqual([]);
      expect(sanitizeSelection({ a: 1 })).toEqual([]);
    });

    it("drops malformed and duplicate entries and caps at max (keeping newest)", () => {
      const raw = [
        snap("a"),
        { playerId: 1 },
        null,
        snap("a"),
        snap("b"),
        snap("c"),
        snap("d"),
        snap("e"),
      ];
      expect(sanitizeSelection(raw, 4).map((p) => p.playerId)).toEqual(["b", "c", "d", "e"]);
    });
  });

  describe("toCompareSnapshot / mergeSnapshot", () => {
    it("copies only compare-relevant fields and the effScore extra", () => {
      const row = {
        playerId: "a",
        fullName: "A",
        position: "RB" as const,
        ktcValue: 5000,
        pAvailAtNext: 0.4,
      };
      const s = toCompareSnapshot(row, { effScore: 1.2 });
      expect(s).toEqual({
        playerId: "a",
        fullName: "A",
        position: "RB",
        ktcValue: 5000,
        effScore: 1.2,
      });
    });

    it("keeps existing values when incoming ones are null", () => {
      const merged = mergeSnapshot(
        snap("a", { ktcValue: 1000, effScore: 0.5 }),
        snap("a", { ktcValue: 1200, effScore: null }),
      );
      expect(merged.ktcValue).toBe(1200);
      expect(merged.effScore).toBe(0.5);
    });
  });

  describe("bestIndices", () => {
    it("picks the highest when better=higher", () => {
      expect([...bestIndices([1, 3, 2], "higher")]).toEqual([1]);
    });

    it("picks the lowest when better=lower and includes ties", () => {
      expect([...bestIndices([2, 1, 1, null], "lower")]).toEqual([1, 2]);
    });

    it("returns empty for no direction, < 2 values or all equal", () => {
      expect(bestIndices([1, 2], null).size).toBe(0);
      expect(bestIndices([1, null], "higher").size).toBe(0);
      expect(bestIndices([5, 5], "higher").size).toBe(0);
    });
  });

  describe("buildCompareRows", () => {
    it("REQ-SRC-12: shows the FantasyPros place as FP Rank among the ranks", () => {
      const rows = buildCompareRows([snap("a", { fpAdpRank: 3 }), snap("b", { fpAdpRank: 12 })]);
      const row = rows.find((r) => r.label === "FP Rank");
      expect(row?.group).toBe("Values & ranks");
      expect(row?.cells).toEqual([
        { display: "#3", best: true },
        { display: "#12", best: false },
      ]);
    });

    const players = [
      snap("a", { team: "KC", age: 24, ktcValue: 7000, ktcRank: 5, injuryStatus: "Questionable" }),
      snap("b", { team: null, age: 27, ktcValue: 8000, ktcRank: 3 }),
    ];

    it("always shows profile rows and hides rows with no data", () => {
      const keys = buildCompareRows(players).map((r) => r.key);
      expect(keys).toContain("bye");
      expect(keys).toContain("ktcValue");
      expect(keys).not.toContain("fcValue");
      expect(keys).not.toContain("trendingAdds");
    });

    it("formats values and highlights the best per row", () => {
      const rows = buildCompareRows(players);
      const byKey = new Map(rows.map((r) => [r.key, r]));
      expect(byKey.get("team")!.cells.map((c) => c.display)).toEqual(["KC", "FA"]);
      expect(byKey.get("injury")!.cells.map((c) => c.display)).toEqual(["Questionable", "Healthy"]);
      expect(byKey.get("bye")!.cells.map((c) => c.display)).toEqual([COMPARE_EMPTY, COMPARE_EMPTY]);
      expect(byKey.get("ktcValue")!.cells.map((c) => [c.display, c.best])).toEqual([
        ["7,000", false],
        ["8,000", true],
      ]);
      expect(byKey.get("ktcRank")!.cells.map((c) => [c.display, c.best])).toEqual([
        ["#5", false],
        ["#3", true],
      ]);
      expect(byKey.get("age")!.cells.map((c) => c.best)).toEqual([true, false]);
    });

    it("uses trending adds from context", () => {
      const rows = buildCompareRows(players, { trendingAdds: new Map([["a", 1500]]) });
      const trending = rows.find((r) => r.key === "trendingAdds")!;
      expect(trending.cells.map((c) => c.display)).toEqual(["1,500", COMPARE_EMPTY]);
      expect(trending.cells.some((c) => c.best)).toBeFalse();
    });

    it("renders efficiency as grade + score", () => {
      const rows = buildCompareRows([snap("a", { effScore: 1.6 }), snap("b", { effScore: -1 })]);
      const eff = rows.find((r) => r.key === "eff")!;
      expect(eff.cells.map((c) => c.display)).toEqual(["A+ (1.6)", "D (-1)"]);
      expect(eff.cells[0].best).toBeTrue();
    });
  });

  it("fmtNum rounds to one decimal with separators", () => {
    expect(fmtNum(1234.56)).toBe("1,234.6");
    expect(fmtNum("x")).toBe("x");
  });
});
