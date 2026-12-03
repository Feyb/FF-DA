/// <reference types="jasmine" />

import { nflSeason, rookieClass } from "./season.util";

describe("season.util", () => {
  const at = (iso: string) => new Date(`${iso}T12:00:00Z`);

  it("nflSeason: Sep–Dec is the current year, Jan–Aug the previous one", () => {
    expect(nflSeason(at("2026-12-03"))).toBe(2026);
    expect(nflSeason(at("2026-09-01"))).toBe(2026);
    expect(nflSeason(at("2027-02-10"))).toBe(2026);
    expect(nflSeason(at("2027-08-31"))).toBe(2026);
  });

  it("rookieClass: Jan–Apr is the current year, May–Dec the next one", () => {
    expect(rookieClass(at("2026-12-03"))).toBe(2027);
    expect(rookieClass(at("2027-04-20"))).toBe(2027);
    expect(rookieClass(at("2027-05-01"))).toBe(2028);
  });
});
