import type { Page } from "@playwright/test";
import { addDraft, type DraftFixture } from "./support/draft";
import { addLeague } from "./support/league";
import { MockDraft, type MockChoices } from "./support/mock";
import { SLEEPER } from "./support/players";
import type { Recordings } from "./support/recordings";
import { expect, test } from "./support/test";

/** The user picks last, so the 11 opponents pick at once. Manager 7 has the sixth pick. */
const CHOICES: MockChoices = { mode: "Startup / Dynasty", slot: 12, rounds: 3 };
const mateSwitch = (page: Page) => page.getByRole("switch", { name: "Draft like my league mates" });

/** Manager 7 takes the quarterback in round 1 of every draft. Nobody else takes one. */
function addHistory(data: Recordings): DraftFixture[] {
  return ["2026", "2025", "2024", "2023", "2022"].map((season) => {
    const picks = [
      "Jahmyr Gibbs",
      "Bijan Robinson",
      "Ja'Marr Chase",
      "Puka Nacua",
      "Jaxon Smith-Njigba",
      "Ashton Jeanty",
      "Josh Allen",
      "Amon-Ra St. Brown",
    ];
    return addDraft(data, { season, status: "complete", picks });
  });
}

/** How often the sixth pick is a quarterback in 10 mock drafts, always with the same 10 seeds. */
async function quarterbacksAtPick6(page: Page): Promise<number> {
  let count = 0;
  for (let n = 0; n < 10; n++) {
    // The seed of a mock draft is the time of its start.
    await page.clock.setFixedTime(`2027-01-01T13:${10 + n}:00Z`);
    await page.getByRole("button", { name: "Start mock draft" }).click();
    await expect(page.getByText(/you're on the clock/)).toBeVisible();
    const { teamPicker } = new MockDraft(page);
    // The board is empty until it has measured its width.
    const userColumn = page.locator("app-mock-board-grid").getByTitle("You", { exact: true });
    await expect(teamPicker.or(userColumn)).toBeVisible();
    if (await teamPicker.isVisible()) {
      await teamPicker.selectOption({ index: 5 });
      await expect(page.locator("app-mock-board-grid li").first()).toContainText("· 6");
    }
    count += await page.getByText("QB · 6", { exact: true }).count();
    await page.getByRole("button", { name: "Restart" }).click();
  }
  return count;
}

test("REQ-LM-02, REQ-LM-04: an opponent takes his quarterback early only when the switch is on", async ({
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
  const withHabits = await quarterbacksAtPick6(page);
  await mateSwitch(page).click();
  await expect(mateSwitch(page)).not.toBeChecked();
  const withoutHabits = await quarterbacksAtPick6(page);

  expect(withHabits).toBeGreaterThanOrEqual(6);
  expect(withoutHabits).toBeLessThanOrEqual(3);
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
