import { addDraft } from "./support/draft";
import { addLeague } from "./support/league";
import { expect, test } from "./support/test";

/** Where a page loads data, the text is only there once the recordings have arrived. */
const PAGES = [
  { name: "Home", path: "/home", shows: /Watching your roster/ },
  { name: "Team", path: "/team", shows: "Jahmyr Gibbs" },
  { name: "Players", path: "/players", shows: "Jahmyr Gibbs" },
  { name: "Trades", path: "/trades", shows: /^Fair · / },
  { name: "Draft", path: "/draft", shows: "Jahmyr Gibbs" },
  { name: "Mock", path: "/mock-draft", shows: "Start mock draft" },
  { name: "Rankings", path: "/rankings", shows: "Start from consensus" },
  { name: "Waivers", path: "/waivers", shows: /Score\s+\d+/ },
  { name: "News", path: "/news", shows: "Sample article about Saquon Barkley" },
];

for (const { name, path, shows } of PAGES) {
  test(`REQ-E2E-01: ${name} opens without a console error`, async ({ app, data, page }) => {
    const league = addLeague(data);
    addDraft(data, { league });

    await app.open(path, { league });

    await expect(page.getByRole("main").getByText(shows).first()).toBeVisible();
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("alert")).toHaveCount(0);
    expect(app.consoleErrors).toEqual([]);
  });
}
