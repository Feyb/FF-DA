import type { Locator } from "@playwright/test";
import { Board } from "./support/board";
import { addDraft } from "./support/draft";
import { addLeague } from "./support/league";
import { expect, test } from "./support/test";
import { addEmptyWeeklyStats } from "./support/weekly-stats";

/** The expected places are read from recordings/assets/fantasypros/players-superflex.json. */
const FIRST_FIVE = [
  "Josh Allen",
  "Drake Maye",
  "Caleb Williams",
  "Joe Burrow",
  "Jaxon Smith-Njigba",
];

async function expectCredit(place: Locator): Promise<void> {
  const link = place.getByRole("link", { name: "Rankings by FantasyPros" });
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute("href", "https://www.fantasypros.com/");
}

async function expectFirstFive(board: Board): Promise<void> {
  for (const [i, name] of FIRST_FIVE.entries()) {
    await expect(board.rows.nth(i)).toContainText(name);
    await expect(board.rows.nth(i).getByTitle("FP", { exact: true })).toHaveText(`#${i + 1}`);
  }
}

test("REQ-SRC-13: sorting by FP Rank gives the order of FantasyPros", async ({
  app,
  data,
  page,
}) => {
  const league = addLeague(data, { superflex: true });
  addDraft(data, { league });
  await app.open("/draft", { league });
  const board = new Board(page);

  await page.getByRole("combobox", { name: "Sort" }).selectOption("FP Rank");

  await expectFirstFive(board);
  await expectCredit(board.list);
});

test("REQ-SRC-13: a sort saved as FP ADP opens as FP Rank", async ({ app, data, page }) => {
  const league = addLeague(data, { superflex: true });
  addDraft(data, { league });
  await app.open("/draft", {
    league,
    storage: { [`draftAssistant.sortSource.${league.info.league_id}`]: "fpAdpRank" },
  });

  const sort = page.getByRole("combobox", { name: "Sort" });
  await expect(sort.locator("option:checked")).toHaveText("FP Rank");
  await expectFirstFive(new Board(page));
});

test("REQ-SRC-14: the draft's player details show rank, best, worst, spread and date", async ({
  app,
  data,
  page,
}) => {
  const league = addLeague(data, { superflex: true });
  addDraft(data, { league });
  addEmptyWeeklyStats(data, "Caleb Williams");
  await app.open("/draft", { league });
  const board = new Board(page);

  await board.list.getByRole("textbox", { name: "Search players" }).fill("Caleb Williams");
  await board.rows.filter({ hasText: "Caleb Williams" }).click();

  const details = page.getByRole("complementary", { name: "Player details" });
  await expect(details.getByRole("row", { name: "FP Rank #3 Spread 4.3" })).toBeVisible();
  await expect(details.getByRole("row", { name: "Best #1 Worst #14" })).toBeVisible();
  await expect(details.getByRole("row", { name: "Date Dec 25, 2026" })).toBeVisible();
  await expectCredit(details);
});

test("REQ-SRC-14: the team's player details show rank, best, worst, spread and date", async ({
  app,
  data,
  page,
}) => {
  const league = addLeague(data, { superflex: true, rosters: { 1: ["Caleb Williams"] } });
  addEmptyWeeklyStats(data, "Caleb Williams");
  await app.open("/team", { league });

  await page.getByRole("button", { name: "Caleb Williams stats" }).click();

  const details = page.getByRole("complementary", { name: "Player details" });
  for (const text of [
    "FP Rank#3",
    "FP best#1",
    "FP worst#14",
    "FP spread4.3",
    "FP dateDec 25, 2026",
  ]) {
    await expect(details.locator("z-badge").filter({ hasText: text })).toBeVisible();
  }
  await expectCredit(details);
});

test("REQ-SRC-12: the Team page of a redraft league shows the redraft place", async ({
  app,
  data,
  page,
}) => {
  const league = addLeague(data, { type: "redraft", rosters: { 1: ["Jeremiyah Love"] } });
  addEmptyWeeklyStats(data, "Jeremiyah Love");
  await app.open("/team", { league });
  await page.getByRole("button", { name: "Jeremiyah Love stats" }).click();

  // Read from recordings/assets/fantasypros: 116th in redraft, 23rd in the dynasty list.
  const details = page.getByRole("complementary", { name: "Player details" });
  await expect(details.locator("z-badge").filter({ hasText: "FP Rank" })).toHaveText("FP Rank#116");
  await expect(details.locator("z-badge").filter({ hasText: /^\s*KTC\s*#/ })).not.toContainText(
    "—",
  );
});

test("REQ-SRC-12: Compare shows FP Rank and credits FantasyPros", async ({ app, data, page }) => {
  const league = addLeague(data, { superflex: true });
  addDraft(data, { league });
  await app.open("/draft", { league });
  const board = new Board(page);

  for (const name of ["Josh Allen", "Caleb Williams"]) {
    await board.list.getByRole("textbox", { name: "Search players" }).fill(name);
    await board.rows
      .filter({ hasText: name })
      .getByRole("button", { name: /compar/i })
      .click();
  }
  await page.getByRole("button", { name: /^Compare \(2\)/ }).click();

  const compare = page.getByRole("dialog");
  await expect(compare.getByRole("row", { name: /^FP Rank #1 .*#3/ })).toBeVisible();
  await expect(compare.getByText("FP ADP")).toHaveCount(0);
  await expectCredit(compare);
});
