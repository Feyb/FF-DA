/// <reference types="jasmine" />

import { ExplanationSignals, generateExplanation } from "./score-explanation.util";

function buildSignals(overrides: Partial<ExplanationSignals> = {}): ExplanationSignals {
  return {
    baseValue: 70,
    baseValueDivergence: 0.3,
    pAvailAtNext: 0.5,
    waitingBonus: 0,
    valueIfWaiting: null,
    tier: null,
    lastInTier: false,
    expectedPick: null,
    currentPickNumber: 24,
    age: null,
    position: "WR",
    positionRunCount: 0,
    positionRunWindow: 6,
    ...overrides,
  };
}

describe("score-explanation.util", () => {
  it("returns empty string when no signals fire", () => {
    expect(generateExplanation(buildSignals())).toBe("");
  });

  it("flags a player who is still there after the usual pick", () => {
    const out = generateExplanation(buildSignals({ expectedPick: 18, currentPickNumber: 24 }));
    expect(out).toContain("Falling");
    expect(out).toContain("around pick 18, now pick 24");
  });

  it("does not flag a player who is due later", () => {
    const out = generateExplanation(buildSignals({ expectedPick: 30, currentPickNumber: 24 }));
    expect(out).not.toContain("Falling");
  });

  it("names the cost of waiting and how much weaker the position gets", () => {
    const out = generateExplanation(
      buildSignals({ position: "RB", baseValue: 60, waitingBonus: 0.083, valueIfWaiting: 50 }),
    );
    expect(out).toContain("best RB at your next pick is about 17% weaker");
  });

  it("warns about the last player of the position in a tier", () => {
    expect(generateExplanation(buildSignals({ tier: 2, lastInTier: true }))).toContain(
      "Last WR in Tier 2",
    );
  });

  it("lists facts that do not change the score after Info", () => {
    const out = generateExplanation(
      buildSignals({ position: "RB", age: 30, nflRound: 1, needMultiplier: 1.15 }),
    );
    const [reasons, info] = out.split("Info: ");
    expect(reasons).toContain("Fills a needed RB slot");
    expect(reasons).not.toContain("Age risk");
    expect(info).toContain("Elite NFL draft capital");
    expect(info).toContain("Age risk");
  });

  it("flags a position run when 3+ in the last 6 picks", () => {
    const out = generateExplanation(
      buildSignals({ position: "RB", positionRunCount: 4, positionRunWindow: 6 }),
    );
    expect(out).toContain("RB run");
    expect(out).toContain("4 of last 6");
  });

  it("flags young rising-side age for an RB age 22", () => {
    const out = generateExplanation(buildSignals({ position: "RB", age: 22 }));
    expect(out).toContain("Young (22)");
  });

  it("flags age risk for a 30-year-old RB", () => {
    const out = generateExplanation(buildSignals({ position: "RB", age: 30 }));
    expect(out).toContain("Age risk");
  });

  it("respects maxClauses cap", () => {
    const out = generateExplanation(
      buildSignals({
        expectedPick: 18,
        waitingBonus: 0.15,
        valueIfWaiting: 40,
        tier: 1,
        lastInTier: true,
        position: "RB",
        positionRunCount: 4,
        positionRunWindow: 6,
        age: 22,
      }),
      { maxClauses: 2 },
    );
    expect(out.split(" \u2022 ").length).toBe(2);
  });

  it("mentions disagreeing rankings", () => {
    expect(generateExplanation(buildSignals({ baseValueDivergence: 1.0 }))).toContain(
      "Rankings disagree",
    );
  });

  describe("template #12 — QB stack synergy", () => {
    it("fires for a WR whose team QB is on the user roster", () => {
      const out = generateExplanation(
        buildSignals({ position: "WR", stackSynergyQbName: "P. Mahomes" }),
      );
      expect(out).toContain("QB stack with P. Mahomes");
    });

    it("does not fire for a QB (self-stack guard)", () => {
      const out = generateExplanation(
        buildSignals({ position: "QB", stackSynergyQbName: "P. Mahomes" }),
      );
      expect(out).not.toContain("QB stack");
    });

    it("does not fire when stackSynergyQbName is null", () => {
      const out = generateExplanation(buildSignals({ stackSynergyQbName: null }));
      expect(out).not.toContain("QB stack");
    });
  });

  describe("template #17 — Sleeper trending adds", () => {
    it("fires when trendingAdds is non-null", () => {
      const out = generateExplanation(buildSignals({ trendingAdds: 4500 }));
      expect(out).toContain("Trending");
      expect(out).toContain("4,500");
    });

    it("does not fire when trendingAdds is null", () => {
      const out = generateExplanation(buildSignals({ trendingAdds: null }));
      expect(out).not.toContain("Trending");
    });
  });

  describe("template #14 — bye-week cluster", () => {
    it("fires when byeWeekCluster is true", () => {
      const out = generateExplanation(buildSignals({ byeWeekCluster: true }));
      expect(out).toContain("Bye-week cluster: 3+ of your picks already share this bye");
    });

    it("does not fire when byeWeekCluster is false", () => {
      const out = generateExplanation(buildSignals({ byeWeekCluster: false }));
      expect(out).not.toContain("Bye-week cluster");
    });

    it("does not fire when byeWeekCluster is undefined", () => {
      const out = generateExplanation(buildSignals({}));
      expect(out).not.toContain("Bye-week cluster");
    });
  });

  describe("template #21 — injury designation", () => {
    it("shows Out status", () => {
      const out = generateExplanation(buildSignals({ injuryStatus: "Out" }));
      expect(out).toContain("🏥 Out");
    });

    it("shows IR status", () => {
      const out = generateExplanation(buildSignals({ injuryStatus: "IR" }));
      expect(out).toContain("🏥 IR");
    });

    it("shows Doubtful status", () => {
      const out = generateExplanation(buildSignals({ injuryStatus: "Doubtful" }));
      expect(out).toContain("🏥 Doubtful");
    });

    it("shows Questionable status", () => {
      const out = generateExplanation(buildSignals({ injuryStatus: "Questionable" }));
      expect(out).toContain("🏥 Questionable");
    });

    it("does not fire when injuryStatus is null", () => {
      const out = generateExplanation(buildSignals({ injuryStatus: null }));
      expect(out).not.toContain("🏥");
    });

    it("an injury is shown even when only one clause fits", () => {
      const out = generateExplanation(
        buildSignals({
          injuryStatus: "Out",
          position: "RB",
          age: 22,
          positionRunCount: 4,
          positionRunWindow: 6,
        }),
        { maxClauses: 1 },
      );
      expect(out).toContain("🏥 Out");
    });
  });
});
