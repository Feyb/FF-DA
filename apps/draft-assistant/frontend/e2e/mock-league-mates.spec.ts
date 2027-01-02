import type { Page } from "@playwright/test";
import { addDraft, type DraftFixture } from "./support/draft";
import { addLeague } from "./support/league";
import { MockDraft, type MockChoices } from "./support/mock";
import { SLEEPER } from "./support/players";
import type { Recordings } from "./support/recordings";
import { expect, test } from "./support/test";

/** The user picks last, so Manager 2 has the first pick, Manager 3 the second and so on. */
const CHOICES: MockChoices = { mode: "Startup / Dynasty", slot: 12, rounds: 1 };
/** Each manager takes the same player in every draft, Manager 1 the first. */
const FAVOURITES = [
  "Jahmyr Gibbs",
  "Bijan Robinson",
  "Ja'Marr Chase",
  "Puka Nacua",
  "Jaxon Smith-Njigba",
  "Ashton Jeanty",
  "Amon-Ra St. Brown",
  "Justin Jefferson",
  "Josh Allen",
  "Malik Nabers",
  "Jeremiyah Love",
  "CeeDee Lamb",
];
const mateSwitch = (page: Page) => page.getByRole("switch", { name: "Draft like my league mates" });

const addHistory = (data: Recordings): DraftFixture[] =>
  ["2026", "2025", "2024", "2023", "2022"].map((season) =>
    addDraft(data, { season, status: "complete", picks: FAVOURITES }),
  );

/** How many of 110 opponents take the player of their history, always with the same 10 seeds. */
async function favouritesTaken(page: Page): Promise<number> {
  const { teamPicker } = new MockDraft(page);
  const board = page.locator("app-mock-board-grid");
  let count = 0;
  for (let n = 0; n < 10; n++) {
    // The seed of a mock draft is the time of its start.
    await page.clock.setFixedTime(`2027-01-01T13:${10 + n}:00Z`);
    await page.getByRole("button", { name: "Start mock draft" }).click();
    await expect(page.getByText(/you're on the clock/)).toBeVisible();
    await expect(board.locator("[data-pos], li").first()).toBeVisible();
    for (const [i, name] of FAVOURITES.slice(1).entries()) {
      if (await teamPicker.isVisible()) await teamPicker.selectOption({ index: i });
      const pick = board.locator("[data-pos]").filter({ hasText: new RegExp(`· ${i + 1}\\s*$`) });
      await expect(pick).toHaveCount(1);
      // The board shows first and last name on two lines, or the full name of one team.
      const text = (await pick.innerText()).replace(/\s+/g, " ");
      if (text.includes(name)) count++;
    }
    await page.getByRole("button", { name: "Restart" }).click();
  }
  return count;
}

test("REQ-LM-02, REQ-LM-04: habits make a league mate take his players more often, but only up to the limit", async ({
  app,
  data,
  page,
}) => {
  const league = addLeague(data);
  addHistory(data);
  await app.open("/mock-draft", { league });
  await new MockDraft(page).choose(CHOICES);
  await expect(page.getByText("Draft history: 5 finished drafts")).toBeVisible();

  await expect(mateSwitch(page)).toBeChecked();
  const withHabits = await favouritesTaken(page);
  await mateSwitch(page).click();
  await expect(mateSwitch(page)).not.toBeChecked();
  const withoutHabits = await favouritesTaken(page);

  expect(withHabits).toBeGreaterThan(withoutHabits + 3);
  expect(withHabits).toBeLessThan(2 * withoutHabits);
});

test("REQ-LM-01, REQ-LM-02: the switch fits the screen, and the teams have the names of the league mates", async ({
  app,
  data,
  page,
}) => {
  const league = addLeague(data);
  addHistory(data);
  await app.open("/mock-draft", { league });
  await new MockDraft(page).choose(CHOICES);
  await expect(page.getByText("Draft history: 5 finished drafts")).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);

  await page.getByRole("button", { name: "Start mock draft" }).click();
  const board = page.locator("app-mock-board-grid");
  await expect(
    board
      .getByTitle("Manager 7", { exact: true })
      .or(board.getByLabel("Team", { exact: true }).getByRole("option", { name: "6. Manager 7" })),
  ).toBeAttached();
});

test("REQ-LM-01: the switch is absent without a league", async ({ app, page }) => {
  await app.open("/mock-draft");
  await expect(page.getByRole("button", { name: "Start mock draft" })).toBeVisible();
  await expect(mateSwitch(page)).toHaveCount(0);
});

test("REQ-LM-05: the mock draft starts when the league mates cannot be loaded", async ({
  app,
  data,
  page,
}) => {
  const league = addLeague(data);
  data.fail(`${SLEEPER}/league/${league.info.league_id}/rosters`);
  await app.open("/mock-draft", { league });
  await new MockDraft(page).choose(CHOICES);
  await expect(page.getByText("Your league mates could not be loaded.")).toBeVisible();
  await page.getByRole("button", { name: "Start mock draft" }).click();
  await expect(page.getByText(/you're on the clock/)).toBeVisible();
});

test("REQ-LM-05: the mock draft starts when the draft history cannot be loaded", async ({
  app,
  data,
  page,
}) => {
  const league = addLeague(data);
  for (const { info } of addHistory(data)) data.fail(`${SLEEPER}/draft/${info.draft_id}/picks`);
  await app.open("/mock-draft", { league });
  await new MockDraft(page).choose(CHOICES);
  await expect(page.getByText("Draft history could not be loaded.")).toBeVisible();
  await page.getByRole("button", { name: "Start mock draft" }).click();
  await expect(page.getByText(/you're on the clock/)).toBeVisible();
});
