import type { Page } from "@playwright/test";
import type { NflverseExpectedPoints } from "../src/app/core/adapters/nflverse/nflverse.service";
import { Board } from "./support/board";
import { addDraft } from "./support/draft";
import { addLeague, type LeagueOptions, USER } from "./support/league";
import { playerNamed, SLEEPER } from "./support/players";
import type { Recordings } from "./support/recordings";
import { expect, test } from "./support/test";
import { addEmptyWeeklyStats } from "./support/weekly-stats";

const EXPECTED_POINTS = "assets/nflverse/expected-points.json";

// Weeks 14 to 17 of the recording hold 6 unlucky and 11 lucky players in Half-PPR.
const ROSTERS: LeagueOptions["rosters"] = {
  1: ["Jaxon Smith-Njigba", "Harold Fannin Jr.", "James Cook III", "Rico Dowdle", "Josh Allen"],
  2: { players: ["Woody Marks", "Khalil Shakir"], reserve: ["Breece Hall"] },
  3: { players: ["Jaylen Warren"], taxi: ["Christian Watson"] },
  ...Object.fromEntries([4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => [n, []])),
};

const changeExpectedPoints = (
  data: Recordings,
  edit: (players: NflverseExpectedPoints[]) => NflverseExpectedPoints[],
) =>
  data.change<{ players: NflverseExpectedPoints[] }>(EXPECTED_POINTS, (file) => ({
    players: edit(file!.players),
  }));

const openTab = (page: Page) => page.getByRole("button", { name: "Buy low / Sell high" }).click();
const names = (page: Page, list: string) =>
  page.getByRole("region", { name: list }).getByRole("heading", { level: 3 });
const player = (page: Page, name: string) => page.getByRole("listitem", { name });
const cells = (page: Page, name: string, period: string) =>
  player(page, name).getByRole("row", { name: period }).getByRole("cell");

test("REQ-BS-06: other teams' unlucky players and my lucky ones, biggest difference first", async ({
  app,
  data,
  page,
}) => {
  const league = addLeague(data, { rosters: ROSTERS });
  await app.open("/trades", { league });
  await openTab(page);

  // Not mine: Dowdle is unlucky. Not theirs: Shakir is lucky. Free agent: Stevenson is unlucky.
  await expect(names(page, "Buy low")).toHaveText([
    "Breece Hall",
    "Woody Marks",
    "Christian Watson",
    "Jaylen Warren",
  ]);
  await expect(names(page, "Sell high")).toHaveText([
    "Jaxon Smith-Njigba",
    "James Cook III",
    "Harold Fannin Jr.",
  ]);
  await expect(page.getByText("Season 2026, weeks 14 to 17")).toBeVisible();
});

test("REQ-BS-06: a row shows team, points, season average and value trend", async ({
  app,
  data,
  page,
}) => {
  const league = addLeague(data, { rosters: ROSTERS });
  await app.open("/trades", { league });
  await openTab(page);

  // Real: 6 catches, 185 yards, 1 fumble lost = 3 + 18.5 - 2 = 19.5 in 3 games.
  // Expected: 7.99 catches, 240.25 yards, 2.16 touchdowns = 3.995 + 24.025 + 12.96 = 40.98.
  await expect(player(page, "Breece Hall")).toContainText("RB · NYJ · Manager 2");
  await expect(cells(page, "Breece Hall", "Last 4 weeks")).toHaveText(["6.5", "13.7", "-7.2"]);
  await expect(cells(page, "Breece Hall", "Season")).toHaveText(["10.0", "12.8", "-2.8"]);
  await expect(player(page, "Breece Hall")).toContainText("all season");
  await expect(player(page, "Breece Hall")).toContainText("Trade value, last 30 days: -330");
  // +2.9 over the season, but -3.5 in the last weeks.
  await expect(player(page, "Christian Watson")).toContainText("recently");
});

test("REQ-BS-03: tight end premium raises the numbers of a tight end", async ({
  app,
  data,
  page,
}) => {
  const league = addLeague(data, { rosters: ROSTERS });
  await app.open("/trades", { league });
  await openTab(page);
  await expect(cells(page, "Harold Fannin Jr.", "Last 4 weeks")).toHaveText([
    "12.3",
    "8.6",
    "+3.7",
  ]);

  // 18 real and 14.93 expected catches in 3 games, half a point more for each.
  const premium = addLeague(data, { rosters: ROSTERS, scoring: { bonus_rec_te: 0.5 } });
  await app.open("/trades", { league: premium });
  await openTab(page);
  await expect(cells(page, "Harold Fannin Jr.", "Last 4 weeks")).toHaveText([
    "15.3",
    "11.1",
    "+4.2",
  ]);
});

test("REQ-BS-04: quarterbacks and free agents are not listed", async ({ app, data, page }) => {
  // The quarterback gets the numbers of an unlucky running back.
  const hall = playerNamed(data, "Breece Hall").player_id;
  const mahomes = playerNamed(data, "Patrick Mahomes").player_id;
  changeExpectedPoints(data, (players) => [
    ...players.filter((p) => p.player_id !== mahomes),
    { ...players.find((p) => p.player_id === hall)!, player_id: mahomes },
  ]);
  const league = addLeague(data, { rosters: { ...ROSTERS, 4: ["Patrick Mahomes"] } });
  await app.open("/trades", { league });
  await openTab(page);

  await expect(player(page, "Breece Hall")).toBeVisible();
  await expect(player(page, "Patrick Mahomes")).toHaveCount(0);
  await expect(player(page, "Rhamondre Stevenson")).toHaveCount(0);
});

test("REQ-BS-07: the position filter reduces the lists", async ({ app, data, page }) => {
  const league = addLeague(data, { rosters: ROSTERS });
  await app.open("/trades", { league });
  await openTab(page);
  await expect(names(page, "Buy low")).toHaveCount(4);

  await page.getByRole("button", { name: "RB", exact: true }).click();
  await expect(names(page, "Buy low")).toHaveText(["Christian Watson"]);
  await expect(names(page, "Sell high")).toHaveText(["Jaxon Smith-Njigba", "Harold Fannin Jr."]);

  await page.getByRole("button", { name: "WR", exact: true }).click();
  await expect(page.getByText("No player of another team fits right now.")).toBeVisible();
  await expect(names(page, "Sell high")).toHaveText(["Harold Fannin Jr."]);
});

test.describe("in the offseason", () => {
  test.use({ now: "2027-03-01T12:00:00Z" });

  test("REQ-BS-08: the label names the last season", async ({ app, data, page }) => {
    data.set(`${SLEEPER}/state/nfl`, { week: 0, season: "2027", season_type: "off" });
    data.set(`${SLEEPER}/user/${USER.user_id}/leagues/nfl/2027`, []);
    const league = addLeague(data, { rosters: ROSTERS, status: "complete" });
    await app.open("/trades", { league });
    await openTab(page);

    await expect(page.getByText("End of season 2026")).toBeVisible();
    await expect(player(page, "Breece Hall")).toBeVisible();
  });
});

test("REQ-BS-08: with too few games a message replaces the lists", async ({ app, data, page }) => {
  changeExpectedPoints(data, (players) =>
    players.map((p) => ({ ...p, weeks: p.weeks.filter((w) => w.week <= 2) })),
  );
  const league = addLeague(data, { rosters: ROSTERS });
  await app.open("/trades", { league });
  await openTab(page);

  await expect(page.getByText("Not enough games yet")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Buy low" })).toHaveCount(0);
});

test("REQ-BS-08: without the data a message says so", async ({ app, data, page }) => {
  data.fail(EXPECTED_POINTS);
  const league = addLeague(data, { rosters: ROSTERS });
  await app.open("/trades", { league });
  await openTab(page);

  await expect(page.getByText("Expected points are not available right now")).toBeVisible();
});

test("REQ-BS-09: nothing scrolls sideways", async ({ app, data, page }) => {
  const league = addLeague(data, { rosters: ROSTERS });
  await app.open("/trades", { league });
  await openTab(page);
  await expect(player(page, "Breece Hall")).toBeVisible();

  const tooWide = await page.evaluate(() =>
    Array.from(document.querySelectorAll("html, main, main *"))
      .filter((e) => e.getBoundingClientRect().right > window.innerWidth + 0.5)
      .map((e) => e.outerHTML.slice(0, 120)),
  );
  expect(tooWide).toEqual([]);
});

test("REQ-BS-10: suggestions stay the same, and the data loads only with the tab", async ({
  app,
  data,
  page,
}) => {
  const league = addLeague(data, { teams: 4 });
  await app.open("/trades", { league });
  const trades = page.getByRole("article", { name: /^Trade with/ });
  await expect(trades.first()).toBeVisible();
  const before = await trades.allInnerTexts();
  expect(data.requestsTo(EXPECTED_POINTS)).toBe(0);

  await openTab(page);
  await expect(page.getByRole("heading", { name: "Buy low" })).toBeVisible();
  expect(data.requestsTo(EXPECTED_POINTS)).toBe(1);
  await page.getByRole("button", { name: "Suggestions" }).click();

  await expect(trades.first()).toBeVisible();
  expect(await trades.allInnerTexts()).toEqual(before);
});

const details = (page: Page) => page.getByRole("complementary", { name: "Player details" });
const calculatorSide = (page: Page, name: string) =>
  page.getByRole("region", { name }).getByRole("listitem");
const partner = (page: Page) =>
  page.getByRole("combobox", { name: "Trade partner" }).locator("option:checked");

// On a phone the open details cover the list.
const closeDetails = (page: Page) =>
  details(page).getByRole("button", { name: "Close player details" }).click();

async function openOnTeamPage(page: Page, name: string, manager?: string): Promise<void> {
  if (manager) await page.getByRole("combobox", { name: "Roster" }).selectOption(manager);
  await page.getByRole("button", { name: `${name} stats` }).click();
  await expect(details(page).getByRole("heading", { name })).toBeVisible();
}

test("REQ-BS-13: a listed player opens in the calculator on his side", async ({
  app,
  data,
  page,
}) => {
  const league = addLeague(data, { rosters: ROSTERS });
  await app.open("/trades", { league });
  await openTab(page);

  await player(page, "Christian Watson")
    .getByRole("button", { name: "Open in calculator" })
    .click();
  await expect(partner(page)).toHaveText("Manager 3");
  await expect(calculatorSide(page, "Manager 3 gives")).toContainText(["Christian Watson"]);
  await expect(calculatorSide(page, "You give")).toHaveText(["No assets yet."]);

  await openTab(page);
  await player(page, "James Cook III").getByRole("button", { name: "Open in calculator" }).click();
  await expect(calculatorSide(page, "You give")).toContainText(["James Cook III"]);
  await expect(calculatorSide(page, "Manager 10 gives")).toHaveText(["No assets yet."]);
});

test("REQ-BS-11: the team's player details show the badge only for a player with a hint", async ({
  app,
  data,
  page,
}) => {
  for (const name of ["James Cook III", "Josh Allen", "Breece Hall"])
    addEmptyWeeklyStats(data, name);
  const league = addLeague(data, { rosters: ROSTERS });
  await app.open("/team", { league });

  await openOnTeamPage(page, "James Cook III");
  await expect(details(page).getByText("Sell high")).toBeVisible();
  await closeDetails(page);

  await openOnTeamPage(page, "Josh Allen");
  await expect(details(page).getByText(/Sell high|Buy low/)).toHaveCount(0);
  await expect(details(page).getByRole("button", { name: "Open in calculator" })).toHaveCount(0);
  await closeDetails(page);

  await openOnTeamPage(page, "Breece Hall", "Manager 2");
  await expect(details(page).getByText("Buy low")).toBeVisible();
  await expect(
    details(page).getByText("-7.2 points per game against expected, last 4 weeks"),
  ).toBeVisible();
});

test("REQ-BS-13: the player details open him in the calculator on his side", async ({
  app,
  data,
  page,
}) => {
  for (const name of ["James Cook III", "Breece Hall"]) addEmptyWeeklyStats(data, name);
  const league = addLeague(data, { rosters: ROSTERS });
  await app.open("/team", { league });

  await openOnTeamPage(page, "Breece Hall", "Manager 2");
  await details(page).getByRole("button", { name: "Open in calculator" }).click();
  await expect(partner(page)).toHaveText("Manager 2");
  await expect(calculatorSide(page, "Manager 2 gives")).toContainText(["Breece Hall"]);

  await page.goBack();
  await openOnTeamPage(page, "James Cook III");
  await details(page).getByRole("button", { name: "Open in calculator" }).click();
  await expect(calculatorSide(page, "You give")).toContainText(["James Cook III"]);
});

test("REQ-BS-11: the draft's player details follow the lists: no badge for a free agent", async ({
  app,
  data,
  page,
}) => {
  const names = ["Breece Hall", "Rhamondre Stevenson", "Rico Dowdle", "Khalil Shakir"];
  for (const name of names) addEmptyWeeklyStats(data, name);
  const league = addLeague(data, { rosters: ROSTERS });
  addDraft(data, { league });
  await app.open("/draft", { league });
  const board = new Board(page);
  const open = async (name: string) => {
    await board.list.getByRole("textbox", { name: "Search players" }).fill(name);
    await board.rows.filter({ hasText: name }).click();
    await expect(details(page).getByRole("heading", { name })).toBeVisible();
  };

  await open("Breece Hall");
  await expect(details(page).getByText("Buy low")).toBeVisible();
  await expect(details(page).getByRole("button", { name: "Open in calculator" })).toBeVisible();
  await closeDetails(page);

  // A free agent, my own unlucky player and a lucky one of another team.
  for (const name of names.slice(1)) {
    const rosters = page.waitForResponse(/\/league\/\d+\/rosters/);
    await open(name);
    await rosters;
    await expect(details(page).getByText(/Sell high|Buy low/)).toHaveCount(0);
    await expect(details(page).getByRole("button", { name: "Open in calculator" })).toHaveCount(0);
    await closeDetails(page);
  }
});

test.describe("player details in the offseason", () => {
  test.use({ now: "2027-03-01T12:00:00Z" });

  test("REQ-BS-12: the badge names the last season", async ({ app, data, page }) => {
    addEmptyWeeklyStats(data, "James Cook III");
    data.set(`${SLEEPER}/state/nfl`, { week: 0, season: "2027", season_type: "off" });
    data.set(`${SLEEPER}/user/${USER.user_id}/leagues/nfl/2027`, []);
    const league = addLeague(data, { rosters: ROSTERS, status: "complete" });
    await app.open("/team", { league });

    await openOnTeamPage(page, "James Cook III");
    await expect(details(page).getByText("end of season 2026")).toBeVisible();
  });
});
