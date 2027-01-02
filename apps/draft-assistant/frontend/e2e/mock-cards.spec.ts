import type { Page } from "@playwright/test";
import { addDraft } from "./support/draft";
import { addLeague } from "./support/league";
import { addMockLeague, MockDraft } from "./support/mock";
import { allPlayers, SLEEPER } from "./support/players";
import { expect, test } from "./support/test";

const isPhone = (page: Page) => page.viewportSize()!.width < 768;
const likelyPicks = (page: Page) => page.getByRole("region", { name: "Likely picks" });
/** Of the manager whose entry is open. */
const likelyPlayers = (page: Page) =>
  likelyPicks(page)
    .getByRole("list", { name: /^Likely picks of/ })
    .getByRole("listitem");
const managers = (page: Page) => likelyPicks(page).getByRole("button", { name: /^\d+\.\d+ / });
const panel = (page: Page, name: string) => page.getByRole("complementary", { name });

test("REQ-MD-30: the likely picks follow every pick and every undo", async ({
  app,
  data,
  page,
}) => {
  await app.open("/mock-draft", { league: addMockLeague(data) });
  const mock = new MockDraft(page);
  await mock.choose({ mode: "Startup / Dynasty", slot: 5, rounds: 4 });
  await mock.start();

  // Pick 5 is the user's own, the next one is number 20.
  await expect(managers(page).first()).toHaveAccessibleName(/^1\.06 Manager \d+/);
  await expect(managers(page).first()).toContainText("No draft history");
  await likelyPicks(page).getByRole("button", { name: "Show all 14 picks" }).click();
  await expect(managers(page)).toHaveCount(14);
  await managers(page).first().click();
  const players = likelyPlayers(page);
  await expect(players).toHaveCount(5);
  expect(await mock.overflow()).toBeLessThanOrEqual(0);
  const before = await likelyPicks(page).innerText();
  const shown = await players.first().innerText();
  const name = allPlayers(data).find((player) => shown.includes(player.full_name))!.full_name;

  await mock.players
    .filter({ hasText: name })
    .last()
    .getByRole("button", { name: "Draft", exact: true })
    .click();
  await expect(managers(page).first()).toHaveAccessibleName(/^2\.09 Manager \d+/);
  await expect(likelyPicks(page)).not.toContainText(name);

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(managers(page).first()).toHaveAccessibleName(/^1\.06 Manager \d+/);
  expect(await likelyPicks(page).innerText()).toBe(before);
});

test("REQ-MD-32: a manager of the mock league opens with their habits", async ({
  app,
  data,
  page,
}) => {
  const league = addLeague(data);
  for (const season of ["2025", "2024", "2023"]) {
    addDraft(data, { season, status: "complete", picks: ["Jahmyr Gibbs", "Josh Allen"] });
    data.set(`${SLEEPER}/projections/nfl/regular/${season}`, {});
    data.set(`assets/sleeper-stats/adp-${season}.json`, {});
  }
  await app.open("/mock-draft", { league });
  const mock = new MockDraft(page);
  await mock.choose({ mode: "Startup / Dynasty", slot: 1, rounds: 2 });
  await expect(page.getByText("Draft history: 3 finished drafts")).toBeVisible();
  await mock.start();

  if (isPhone(page)) await mock.teamPicker.selectOption({ label: "2. Manager 2" });
  await page.getByRole("button", { name: "Draft habits of Manager 2:" }).click();
  const profile = panel(page, "Manager profile");
  await expect(profile.getByRole("heading", { name: "Manager 2" })).toBeVisible();
  await expect(profile.getByText("3 finished drafts")).toBeVisible();

  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Restart" }).click();
  await expect(page.getByRole("button", { name: "Start mock draft" })).toBeVisible();
});

test("REQ-MD-30: without league mates there are likely picks, but no profiles", async ({
  app,
  page,
}) => {
  await app.open("/mock-draft");
  const mock = new MockDraft(page);
  await mock.choose({ slot: 5, rounds: 3 });
  await mock.start();
  await expect(managers(page).first()).toHaveAccessibleName(/^1\.06 CPU 6\b/);
  await managers(page).first().click();
  await expect(likelyPlayers(page)).toHaveCount(5);
  await expect(likelyPicks(page)).not.toContainText("No draft history");
  await expect(page.getByRole("button", { name: /^Draft habits of/ })).toHaveCount(0);
});

const details = (page: Page) => panel(page, "Player details");
/** The panel keeps its last content off the page. */
const expectClosed = (page: Page) =>
  expect(panel(page, "Player details").locator("h2")).not.toBeInViewport();
const oddsIn = (page: Page) =>
  details(page)
    .getByRole("cell", { name: "Still there" })
    .locator("xpath=following-sibling::td[1]");

test("REQ-MD-33: suggestions, player list and board open the player details", async ({
  app,
  data,
  page,
}) => {
  for (const { player_id } of allPlayers(data)) {
    data.set(`https://api.sleeper.com/stats/nfl/player/${player_id}`, {});
  }
  await app.open("/mock-draft", { league: addMockLeague(data) });
  const mock = new MockDraft(page);
  await mock.choose({ mode: "Startup / Dynasty", slot: 5, rounds: 4 });
  await mock.start();

  const suggestion = page.locator("ol > li").filter({ hasText: "ADP" }).first();
  const name = await suggestion.getByRole("button").first().innerText();
  await suggestion.click({ position: { x: 5, y: 5 } });
  await expect(details(page).getByRole("heading", { name })).toBeVisible();
  await expect(oddsIn(page)).toHaveText(/^\s*\d+%/);
  await expect(details(page).getByRole("cell", { name: "Simulated" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expectClosed(page);

  await page.getByPlaceholder("Search players").fill("Trey McBride");
  await mock.players.last().getByRole("button", { name: "Trey McBride" }).click();
  await expect(details(page).getByRole("heading", { name: "Trey McBride" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByPlaceholder("Search players")).toHaveValue("Trey McBride");
  await expect(mock.players.last()).toContainText("Trey McBride");

  // The button still drafts and opens nothing.
  await mock.players.last().getByRole("button", { name: "Draft", exact: true }).click();
  await expect(page.getByText("Pick 20 ·")).toBeVisible();
  await expectClosed(page);

  const board = page.locator("app-mock-board-grid");
  await board.getByRole("button", { name: "Trey McBride" }).click();
  await expect(details(page).getByRole("heading", { name: "Trey McBride" })).toBeVisible();
  await expect(oddsIn(page)).toHaveText("—");
  expect(await mock.overflow()).toBeLessThanOrEqual(0);
  await details(page).getByRole("button", { name: "Close" }).click();
  await expectClosed(page);
  await expect(page.getByText("Pick 20 ·")).toBeVisible();
});

test("REQ-MD-34: a prospect opens without a request for his games", async ({ app, data, page }) => {
  await app.open("/mock-draft", { league: addMockLeague(data) });
  const mock = new MockDraft(page);
  await mock.choose({ slot: 1 });
  await mock.start();
  await mock.players.last().waitFor();
  await page.getByPlaceholder("Search players").fill("Jeremiah Smith");
  await mock.players.last().getByRole("button", { name: "Jeremiah Smith" }).click();

  await expect(details(page).getByRole("heading", { name: "Jeremiah Smith" })).toBeVisible();
  await expect(details(page).getByText("Prospect")).toBeVisible();
  await expect(details(page).getByText(/No NFL regular-season games/)).toBeVisible();
  await expect(oddsIn(page)).toHaveText(/^\s*(\d+|<1)%/);
  await expect(details(page).getByRole("cell", { name: "×1.00" })).toBeVisible();
  // The recordings answer every unknown address with an error.
  expect(app.consoleErrors).toEqual([]);
});
