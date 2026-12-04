/// <reference types="jasmine" />

import { TestBed } from "@angular/core/testing";
import {
  ConsensusAggregatorService,
  ConsensusInput,
  RANK_DECAY_BY_SOURCE,
  rankToValue,
} from "./consensus-aggregator.service";

describe("ConsensusAggregatorService", () => {
  let service: ConsensusAggregatorService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ConsensusAggregatorService);
  });

  it("returns null baseValue when no source observed the player", () => {
    const out = service.aggregate([{ playerId: "ghost", position: "WR", sources: [] }], {
      weights: { ktc: 1 },
    });
    expect(out.get("ghost")?.baseValue).toBeNull();
    expect(out.get("ghost")?.contributingSources).toBe(0);
  });

  it("ranks the consensus #1 player at baseValue 100 and keeps value ratios", () => {
    const inputs: ConsensusInput[] = [
      {
        playerId: "a",
        position: "WR",
        sources: [
          { source: "ktc", rank: 1 },
          { source: "fp", rank: 1 },
        ],
      },
      {
        playerId: "b",
        position: "WR",
        sources: [
          { source: "ktc", rank: 2 },
          { source: "fp", rank: 2 },
        ],
      },
      {
        playerId: "c",
        position: "WR",
        sources: [
          { source: "ktc", rank: 3 },
          { source: "fp", rank: 3 },
        ],
      },
    ];
    const out = service.aggregate(inputs, { weights: { ktc: 0.5, fp: 0.5 } });
    expect(out.get("a")?.baseValue).toBeCloseTo(100, 5);
    expect(out.get("b")?.baseValue).toBeCloseTo(100 * rankToValue(2), 5);
    expect(out.get("c")?.baseValue).toBeCloseTo(100 * rankToValue(3), 5);
  });

  it("treats value-scale sources (higher = better) and rank-scale sources symmetrically", () => {
    const inputs: ConsensusInput[] = [
      {
        playerId: "a",
        position: "WR",
        sources: [
          { source: "ktc", value: 9000 },
          { source: "fp", rank: 1 },
        ],
      },
      {
        playerId: "b",
        position: "WR",
        sources: [
          { source: "ktc", value: 7000 },
          { source: "fp", rank: 2 },
        ],
      },
      {
        playerId: "c",
        position: "WR",
        sources: [
          { source: "ktc", value: 5000 },
          { source: "fp", rank: 3 },
        ],
      },
    ];
    const out = service.aggregate(inputs, { weights: { ktc: 0.5, fp: 0.5 } });
    expect(out.get("a")?.baseValue).toBeCloseTo(100, 5);
    expect(out.get("b")?.baseValue).toBeLessThan(out.get("a")?.baseValue ?? 0);
    expect(out.get("c")?.baseValue).toBeLessThan(out.get("b")?.baseValue ?? 0);
  });

  it("uses one cross-positional scale: overall rank decides, not positional rank", () => {
    // Elite RB at overall #2 vs. the TE1 at #15 and a mid TE at #110.
    const inputs: ConsensusInput[] = [
      {
        playerId: "rb1",
        position: "RB",
        sources: [{ source: "ktc", rank: 2 }],
      },
      {
        playerId: "rb2",
        position: "RB",
        sources: [{ source: "ktc", rank: 30 }],
      },
      {
        playerId: "te1",
        position: "TE",
        sources: [{ source: "ktc", rank: 15 }],
      },
      {
        playerId: "te9",
        position: "TE",
        sources: [{ source: "ktc", rank: 110 }],
      },
    ];
    const out = service.aggregate(inputs, { weights: { ktc: 1 } });
    const rb1 = out.get("rb1")?.baseValue ?? 0;
    expect(rb1).toBeCloseTo(100, 5);
    expect(out.get("te1")?.baseValue).toBeLessThan(rb1);
    // A mid TE is worth well under half of an elite RB.
    expect(out.get("te9")?.baseValue).toBeLessThan(rb1 * 0.4);
  });

  it("decays rookie-only ranks faster than overall ranks", () => {
    expect(rankToValue(12, RANK_DECAY_BY_SOURCE["flockRookie"])).toBeLessThan(rankToValue(12));
  });

  it("trims the single min and single max source value when at least 4 sources observed", () => {
    // 4 sources rank player A consistently top, but one outlier source ranks them last.
    // With trimming, the outlier is dropped and A's baseValue should still be high.
    const inputs: ConsensusInput[] = [
      {
        playerId: "a",
        position: "WR",
        sources: [
          { source: "s1", rank: 1 },
          { source: "s2", rank: 1 },
          { source: "s3", rank: 1 },
          { source: "s4", rank: 5 }, // outlier (will be trimmed as max-rank, i.e. min-z)
        ],
      },
      {
        playerId: "b",
        position: "WR",
        sources: [
          { source: "s1", rank: 2 },
          { source: "s2", rank: 2 },
          { source: "s3", rank: 2 },
          { source: "s4", rank: 2 },
        ],
      },
      {
        playerId: "c",
        position: "WR",
        sources: [
          { source: "s1", rank: 3 },
          { source: "s2", rank: 3 },
          { source: "s3", rank: 3 },
          { source: "s4", rank: 3 },
        ],
      },
      {
        playerId: "d",
        position: "WR",
        sources: [
          { source: "s1", rank: 4 },
          { source: "s2", rank: 4 },
          { source: "s3", rank: 4 },
          { source: "s4", rank: 4 },
        ],
      },
      {
        playerId: "e",
        position: "WR",
        sources: [
          { source: "s1", rank: 5 },
          { source: "s2", rank: 5 },
          { source: "s3", rank: 5 },
          { source: "s4", rank: 1 }, // counter-outlier so trimming is symmetric
        ],
      },
    ];
    const weights = { s1: 0.25, s2: 0.25, s3: 0.25, s4: 0.25 };
    const out = service.aggregate(inputs, { weights });
    // Player A should still be among the top.
    expect(out.get("a")?.baseValue).toBeGreaterThan(out.get("c")?.baseValue ?? 0);
    // Trimming reported only the surviving sources for A (4 - 2 = 2).
    expect(out.get("a")?.contributingSources).toBe(2);
  });

  it("renormalizes weights when a source is missing for a player", () => {
    // Two sources, equal weight. Player A only has one source; that source's
    // signal should drive A's baseValue without zero-padding.
    const inputs: ConsensusInput[] = [
      {
        playerId: "a",
        position: "WR",
        sources: [{ source: "ktc", rank: 1 }],
      },
      {
        playerId: "b",
        position: "WR",
        sources: [
          { source: "ktc", rank: 2 },
          { source: "fp", rank: 1 },
        ],
      },
      {
        playerId: "c",
        position: "WR",
        sources: [
          { source: "ktc", rank: 3 },
          { source: "fp", rank: 2 },
        ],
      },
    ];
    const out = service.aggregate(inputs, { weights: { ktc: 0.5, fp: 0.5 } });
    expect(out.get("a")?.contributingSources).toBe(1);
    expect(out.get("a")?.baseValue).toBeCloseTo(100, 5); // best rank in single source
  });

  it("reports divergence as the sd of per-source z-scores before trim", () => {
    const inputs: ConsensusInput[] = [
      {
        playerId: "split",
        position: "WR",
        sources: [
          { source: "ktc", rank: 1 },
          { source: "fp", rank: 5 },
        ],
      },
      {
        playerId: "agreed",
        position: "WR",
        sources: [
          { source: "ktc", rank: 2 },
          { source: "fp", rank: 2 },
        ],
      },
      {
        playerId: "consistent",
        position: "WR",
        sources: [
          { source: "ktc", rank: 3 },
          { source: "fp", rank: 3 },
        ],
      },
      {
        playerId: "filler",
        position: "WR",
        sources: [
          { source: "ktc", rank: 4 },
          { source: "fp", rank: 4 },
        ],
      },
      {
        playerId: "tail",
        position: "WR",
        sources: [
          { source: "ktc", rank: 5 },
          { source: "fp", rank: 1 },
        ],
      },
    ];
    const out = service.aggregate(inputs, { weights: { ktc: 0.5, fp: 0.5 } });
    expect(out.get("split")?.divergence).toBeGreaterThan(out.get("agreed")?.divergence ?? 0);
  });
});
