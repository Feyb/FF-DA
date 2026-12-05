/// <reference types="jasmine" />

import { BoardTierRow, computeBoardTiers } from "./board-tier.util";

const row = (playerId: string, position: string, score: number | null): BoardTierRow => ({
  playerId,
  position,
  score,
});

describe("board-tier.util", () => {
  it("starts at Tier 1 and never goes back up in display order", () => {
    // Rookie-board shape from the bug report: mixed positions, descending WCS.
    const rows = [
      row("a", "WR", 9.4),
      row("b", "RB", 9.1),
      row("c", "WR", 8.2),
      row("d", "QB", 7.1),
      row("e", "TE", 6.3),
      row("f", "RB", 5.2),
      row("g", "TE", 5.1),
      row("h", "WR", 4.2),
      row("i", "WR", 4.0),
    ];
    const tiers = computeBoardTiers(rows);
    const seq = rows.map((r) => tiers.get(r.playerId)!.tier);
    expect(seq[0]).toBe(1);
    for (let i = 1; i < seq.length; i++) expect(seq[i]).toBeGreaterThanOrEqual(seq[i - 1]);
  });

  it("keeps tiers monotonic when the display order is not pure score order", () => {
    const rows = [row("a", "WR", 90), row("b", "RB", 40), row("c", "WR", 88), row("d", "TE", 10)];
    const tiers = computeBoardTiers(rows);
    const seq = rows.map((r) => tiers.get(r.playerId)!.tier);
    for (let i = 1; i < seq.length; i++) expect(seq[i]).toBeGreaterThanOrEqual(seq[i - 1]);
  });

  it("numbers tiers contiguously from 1", () => {
    const rows = Array.from({ length: 40 }, (_, i) =>
      row(`p${i}`, i % 2 ? "WR" : "RB", 100 - i * i * 0.05),
    );
    const labels = [...new Set([...computeBoardTiers(rows).values()].map((t) => t.tier))].sort(
      (a, b) => a - b,
    );
    labels.forEach((t, i) => expect(t).toBe(i + 1));
  });

  it("assigns positional tiers per position and flags the last player of a tier", () => {
    const rows = [
      row("wr1", "WR", 95),
      row("wr2", "WR", 94),
      row("te1", "TE", 80),
      row("wr3", "WR", 50),
      row("te2", "TE", 20),
      row("wr4", "WR", 49),
    ];
    const tiers = computeBoardTiers(rows);
    expect(tiers.get("wr1")!.posTier).toBe(1);
    expect(tiers.get("wr2")!.posTier).toBe(1);
    expect(tiers.get("wr1")!.lastInPosTier).toBeFalse();
    expect(tiers.get("te1")!.posTier).toBe(1);
    expect(tiers.get("te1")!.lastInPosTier).toBeTrue();
    expect(tiers.get("te2")!.posTier).toBe(2);
  });

  it("leaves rows without a score un-tiered", () => {
    const tiers = computeBoardTiers([row("a", "WR", 10), row("b", "RB", null)]);
    expect(tiers.has("a")).toBeTrue();
    expect(tiers.has("b")).toBeFalse();
  });
});
