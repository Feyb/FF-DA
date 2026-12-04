import { BOTTOM_NAV_MORE_LINKS, BOTTOM_NAV_PRIMARY_LINKS, NAV_LINKS } from "./nav-links.constant";

describe("nav-links.constant", () => {
  it("keeps the mobile bottom nav at 5 items (4 primary + More)", () => {
    expect(BOTTOM_NAV_PRIMARY_LINKS.map((l) => l.label)).toEqual([
      "Home",
      "Team",
      "Players",
      "Draft",
    ]);
    expect(BOTTOM_NAV_PRIMARY_LINKS.length + 1).toBeLessThanOrEqual(5);
  });

  it("puts every other route into the More menu", () => {
    expect(BOTTOM_NAV_MORE_LINKS.map((l) => l.path)).toEqual([
      "/trades",
      "/mock-draft",
      "/waivers",
    ]);
    expect(BOTTOM_NAV_PRIMARY_LINKS.length + BOTTOM_NAV_MORE_LINKS.length).toBe(NAV_LINKS.length);
  });
});
