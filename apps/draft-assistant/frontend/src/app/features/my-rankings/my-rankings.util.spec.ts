import { headingTiers } from "../draft/board-tier.util";
import type { DraftPlayerRow } from "../../core/models";
import {
  assignTiers,
  avoidLast,
  blendMyRankBaseValues,
  buildMyRankingContext,
  consensusOrder,
  createBoard,
  mergeNewPlayers,
  moveInView,
  moveRelativeTo,
  moveStep,
  moveToRank,
  MyRankingBoard,
  myRankToValue,
  normalizeTierBreaks,
  parseImport,
  toggleTierBreak,
  updateEntry,
  validateBoard,
} from "./my-rankings.util";

type MiniRow = Pick<DraftPlayerRow, "playerId" | "fullName" | "position" | "team">;

const mini = (id: string, position: DraftPlayerRow["position"] = "WR"): MiniRow => ({
  playerId: id,
  fullName: `Player ${id}`,
  position,
  team: "KC",
});

/** Board with ids in order and tier breaks. */
function board(ids: string[], tierBreaks: number[] = []): MyRankingBoard {
  return {
    ...createBoard(
      { mode: "startup", superflex: false },
      ids.map((id) => mini(id)),
      1,
    ),
    tierBreaks,
  };
}

const ids = (b: MyRankingBoard): string[] => b.entries.map((e) => e.playerId);
/** Render as "A B | C D" for readable assertions. */
const show = (b: MyRankingBoard): string =>
  b.entries.map((e, i) => (b.tierBreaks.includes(i) ? `| ${e.playerId}` : e.playerId)).join(" ");

describe("my-rankings.util", () => {
  describe("tiers", () => {
    it("assigns tiers from breaks", () => {
      expect(assignTiers(5, [2, 4])).toEqual([1, 1, 2, 2, 3]);
      expect(assignTiers(3, [])).toEqual([1, 1, 1]);
      expect(assignTiers(0, [1])).toEqual([]);
    });

    it("normalizes breaks (sorted, unique, inside 1..n-1)", () => {
      expect(normalizeTierBreaks([3, 0, 1, 3, 9, 1.5, -1], 5)).toEqual([1, 3]);
    });

    it("toggles a tier break above an index", () => {
      const b = board(["A", "B", "C", "D"]);
      const withBreak = toggleTierBreak(b, 2);
      expect(show(withBreak)).toBe("A B | C D");
      expect(show(toggleTierBreak(withBreak, 2))).toBe("A B C D");
      expect(toggleTierBreak(b, 0)).toBe(b);
      expect(toggleTierBreak(b, 4)).toBe(b);
    });
  });

  describe("reorder", () => {
    it("moving down places the player after the target, joining its tier", () => {
      const b = board(["A", "B", "C", "D"], [2]);
      expect(show(moveRelativeTo(b, "A", "C"))).toBe("B | C A D");
    });

    it("moving up places the player before the target, joining its tier", () => {
      const b = board(["A", "B", "C", "D"], [2]);
      expect(show(moveRelativeTo(b, "D", "A"))).toBe("D A B | C");
    });

    it("never changes other players' tiers; an emptied tier disappears", () => {
      const b = board(["A", "B", "C", "D"], [1, 2]); // A | B | C D
      expect(show(moveRelativeTo(b, "B", "D"))).toBe("A | C D B");
    });

    it("is a no-op for unknown ids or same target", () => {
      const b = board(["A", "B"]);
      expect(moveRelativeTo(b, "A", "A")).toBe(b);
      expect(moveRelativeTo(b, "X", "A")).toBe(b);
    });

    it("moves to rank N (clamped)", () => {
      const b = board(["A", "B", "C", "D"]);
      expect(ids(moveToRank(b, "D", 1))).toEqual(["D", "A", "B", "C"]);
      expect(ids(moveToRank(b, "A", 99))).toEqual(["B", "C", "D", "A"]);
      expect(ids(moveToRank(b, "C", 0))).toEqual(["C", "A", "B", "D"]);
    });

    it("moves relative to visible neighbours in a filtered view", () => {
      // Visible (e.g. WRs only): A, C, E; hidden: B, D.
      const b = board(["A", "B", "C", "D", "E"]);
      const visible = ["A", "C", "E"];
      expect(ids(moveStep(b, "E", -1, visible))).toEqual(["A", "B", "E", "C", "D"]);
      expect(ids(moveStep(b, "A", 1, visible))).toEqual(["B", "C", "A", "D", "E"]);
      expect(moveStep(b, "A", -1, visible)).toBe(b);
      expect(ids(moveInView(b, visible, 2, 0))).toEqual(["E", "A", "B", "C", "D"]);
    });
  });

  describe("entries", () => {
    it("sets/clears notes and avoid flags", () => {
      let b = board(["A", "B"]);
      b = updateEntry(b, "A", { note: "  target R3  ", avoid: true });
      expect(b.entries[0].note).toBe("target R3");
      expect(b.entries[0].avoid).toBeTrue();
      b = updateEntry(b, "A", { note: "", avoid: false });
      expect("note" in b.entries[0]).toBeFalse();
      expect("avoid" in b.entries[0]).toBeFalse();
    });
  });

  describe("consensus seed + merge", () => {
    it("orders by BaseValue desc, QB/RB/WR/TE only, rookies only on rookie boards", () => {
      const row = (
        id: string,
        pos: DraftPlayerRow["position"],
        rookie: boolean,
        sleeperRank: number,
      ) => ({ ...mini(id, pos), rookie, sleeperRank }) as DraftPlayerRow;
      const rows = [
        row("a", "WR", false, 3),
        row("b", "RB", true, 2),
        row("k", "K" as DraftPlayerRow["position"], false, 1),
        row("c", "QB", true, 1),
        row("n", "TE", false, 9),
      ];
      const consensus = new Map([
        ["a", { baseValue: 90 }],
        ["b", { baseValue: 95 }],
        ["k", { baseValue: 99 }],
        ["c", { baseValue: 90 }],
        ["n", { baseValue: null }],
      ]);
      expect(consensusOrder(rows, consensus, "startup").map((r) => r.playerId)).toEqual([
        "b",
        "c",
        "a",
      ]);
      expect(consensusOrder(rows, consensus, "rookie").map((r) => r.playerId)).toEqual(["b", "c"]);
    });

    it("inserts new players after their consensus predecessor, keeping tiers and edits", () => {
      let b = board(["A", "B", "C"], [2]); // A B | C
      b = updateEntry(b, "C", { note: "sleeper" });
      const consensus = ["N0", "A", "B", "N1", "C", "N2"].map((id) => mini(id));
      const { board: merged, added } = mergeNewPlayers(b, consensus);
      expect(added).toBe(3);
      expect(show(merged)).toBe("N0 A B N1 | C N2");
      expect(merged.entries.find((e) => e.playerId === "C")?.note).toBe("sleeper");
    });

    it("keeps the user's order (not consensus) and players missing from consensus", () => {
      const b = board(["B", "A", "X"]);
      const { board: merged, added } = mergeNewPlayers(b, [mini("A"), mini("B"), mini("N")]);
      expect(added).toBe(1);
      // N follows B, its consensus predecessor.
      expect(ids(merged)).toEqual(["B", "N", "A", "X"]);
    });

    it("refreshes name/team snapshots", () => {
      const b = board(["A"]);
      const { board: merged, added } = mergeNewPlayers(b, [
        { ...mini("A"), fullName: "New Name", team: "BUF" },
      ]);
      expect(added).toBe(0);
      expect(merged.entries[0].name).toBe("New Name");
      expect(merged.entries[0].team).toBe("BUF");
    });
  });

  describe("import validation", () => {
    it("round-trips an exported board", () => {
      const b = updateEntry(board(["A", "B", "C"], [1]), "B", { avoid: true });
      const result = parseImport(JSON.stringify(b));
      expect(result).toEqual({ ok: true, board: b });
    });

    it("rejects invalid files", () => {
      expect(parseImport("{nope").ok).toBeFalse();
      expect(validateBoard(null).ok).toBeFalse();
      expect(validateBoard({ ...board(["A"]), version: 2 }).ok).toBeFalse();
      expect(validateBoard({ ...board(["A"]), mode: "dynasty" }).ok).toBeFalse();
      expect(validateBoard({ ...board(["A"]), superflex: "yes" }).ok).toBeFalse();
      expect(validateBoard({ ...board(["A"]), entries: [{ name: "x" }] }).ok).toBeFalse();
    });

    it("drops duplicate ids and out-of-range tier breaks", () => {
      const raw = {
        ...board(["A", "B"]),
        entries: [mini("A"), mini("B"), mini("A")].map((r) => ({ playerId: r.playerId })),
        tierBreaks: [1, 5, "2"],
      };
      const result = validateBoard(raw);
      if (!result.ok) fail(result.error);
      else {
        expect(ids(result.board)).toEqual(["A", "B"]);
        expect(result.board.tierBreaks).toEqual([1]);
        expect(result.board.entries[0].name).toBe("A");
      }
    });
  });

  describe("draft integration", () => {
    it("maps my rank to the BaseValue scale (rookie boards decay faster)", () => {
      expect(myRankToValue(1, "startup")).toBe(100);
      expect(myRankToValue(101, "startup")).toBeCloseTo(100 * Math.exp(-1), 6);
      expect(myRankToValue(26, "rookie")).toBeCloseTo(100 * Math.exp(-1), 6);
    });

    it("builds rank/tier/avoid lookups", () => {
      const b = updateEntry(board(["A", "B", "C"], [2]), "C", { avoid: true });
      const ctx = buildMyRankingContext(b, 150);
      expect(ctx.weight).toBe(1);
      expect(ctx.rankById.get("C")).toBe(3);
      expect(ctx.tierById.get("B")).toBe(1);
      expect(ctx.tierById.get("C")).toBe(2);
      expect([...ctx.avoidIds]).toEqual(["C"]);
    });

    it("blends My Rank into BaseValue; missing players keep consensus", () => {
      const consensus = new Map([
        ["A", { baseValue: 100, divergence: 0.1 }],
        ["B", { baseValue: 50, divergence: null }],
        ["Z", { baseValue: 40, divergence: null }],
      ]);
      const ctx = buildMyRankingContext(board(["B", "A"]), 50);
      const out = blendMyRankBaseValues(consensus, ctx);
      const rawA = 0.5 * 100 + 0.5 * myRankToValue(2, "startup");
      const rawB = 0.5 * 50 + 0.5 * 100;
      const max = Math.max(rawA, rawB, 40);
      expect(out.get("A")!.baseValue).toBeCloseTo((rawA / max) * 100, 6);
      expect(out.get("B")!.baseValue).toBeCloseTo((rawB / max) * 100, 6);
      expect(out.get("Z")!.baseValue).toBeCloseTo((40 / max) * 100, 6);
      expect(out.get("A")!.divergence).toBe(0.1);
    });

    it("weight 0 leaves BaseValue unchanged", () => {
      const consensus = new Map([["A", { baseValue: 80 }]]);
      const out = blendMyRankBaseValues(consensus, buildMyRankingContext(board(["A"]), 0));
      expect(out.get("A")!.baseValue).toBe(80);
    });

    it("derives monotonic board tiers from my tiers in display order", () => {
      const tiers = new Map([
        ["A", 1],
        ["B", 2],
        ["C", 1],
        ["D", 3],
      ]);
      const display = [
        { playerId: "A", position: "WR" },
        { playerId: "B", position: "RB" },
        { playerId: "C", position: "WR" }, // my tier 1 shown after a tier-2 row → stays 2
        { playerId: "X", position: "WR" }, // not on my board → inherits running tier
        { playerId: "D", position: "RB" },
      ];
      const out = headingTiers(display, tiers);
      expect(display.map((r) => out.get(r.playerId)!.tier)).toEqual([1, 2, 2, 2, 3]);
      expect(out.get("D")!.posTier).toBe(2);
      expect(out.get("A")!.lastInPosTier).toBeTrue();
      expect(out.get("C")!.lastInPosTier).toBeFalse();
    });

    it("renumbers so the first visible row is Tier 1", () => {
      const out = headingTiers(
        [
          { playerId: "C", position: "QB" },
          { playerId: "D", position: "QB" },
        ],
        new Map([
          ["C", 3],
          ["D", 5],
        ]),
      );
      expect(out.get("C")!.tier).toBe(1);
      expect(out.get("D")!.tier).toBe(2);
    });

    it("puts avoided items last, stable", () => {
      expect(avoidLast([1, 2, 3, 4], (n) => n % 2 === 1)).toEqual([2, 4, 1, 3]);
    });
  });
});
