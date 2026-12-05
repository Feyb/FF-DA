import { MAIN_NAV_LINKS, NAV_LINKS, TOOLS_NAV_LINKS, navTitleForUrl } from "./nav-links.constant";

describe("nav-links.constant", () => {
  it("lists the core pages in the main sidebar group", () => {
    expect(MAIN_NAV_LINKS.map((l) => l.label)).toEqual([
      "Home",
      "Team",
      "Players",
      "Draft",
      "News",
    ]);
  });

  it("puts every other route into the Tools group", () => {
    expect(TOOLS_NAV_LINKS.map((l) => l.path)).toEqual([
      "/trades",
      "/mock-draft",
      "/waivers",
      "/rankings",
    ]);
    expect(MAIN_NAV_LINKS.length + TOOLS_NAV_LINKS.length).toBe(NAV_LINKS.length);
  });

  it("derives the header title from the URL", () => {
    expect(navTitleForUrl("/players?pos=QB")).toBe("Players");
    expect(navTitleForUrl("/mock-draft")).toBe("Mock");
    expect(navTitleForUrl("/unknown")).toBe("Draft Assistant");
  });
});
