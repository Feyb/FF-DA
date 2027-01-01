/// <reference types="jasmine" />

import { adpDeltaTone, gradeTone, injuryBadge, scoreTone } from "./tones";

describe("tones", () => {
  it("colors an ADP delta by threshold", () => {
    expect(adpDeltaTone(null)).toBe("");
    expect(adpDeltaTone(2)).toBe("text-success");
    expect(adpDeltaTone(-2)).toBe("text-danger");
    expect(adpDeltaTone(1)).toBe("text-ink-faint");
    expect(adpDeltaTone(0)).toBe("text-ink-faint");
  });

  it("colors scores and grades", () => {
    expect(scoreTone(90)).toContain("success");
    expect(scoreTone(55)).toContain("caution");
    expect(scoreTone(54)).toContain("ink-faint");
    expect(gradeTone("A+")).toContain("success");
    expect(gradeTone("C")).toBe("");
    expect(gradeTone("D")).toContain("danger");
  });

  it("shortens known injuries and ignores the rest", () => {
    expect(injuryBadge("Questionable")?.label).toBe("Q");
    expect(injuryBadge("IR")?.tone).toContain("danger");
    expect(injuryBadge(null)).toBeNull();
    expect(injuryBadge("Healthy")).toBeNull();
  });
});
