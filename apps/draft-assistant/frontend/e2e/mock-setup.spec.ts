import { addDraft } from "./support/draft";
import { addMockLeague, MockDraft } from "./support/mock";
import { SLEEPER } from "./support/players";
import { expect, test } from "./support/test";

const SAVED = {
  "draftAssistant.mockDraft.settings": {
    teams: 9,
    rounds: 33,
    format: "1qb",
    mode: "redraft",
    speed: "instant",
  },
};

const LEAGUES = [
  { type: "dynasty", mode: "Rookie Draft", rounds: "4" },
  { type: "keeper", mode: "Startup / Dynasty", rounds: "15" },
  { type: "redraft", mode: "Redraft / Win-now", rounds: "15" },
] as const;

for (const { type, mode, rounds } of LEAGUES) {
  test(`REQ-MD-03, REQ-MD-05: a ${type} league gives its settings, not the saved ones`, async ({
    app,
    data,
    page,
  }) => {
    const league = addMockLeague(data, { type, teams: 10, superflex: true });
    await app.open("/mock-draft", { league, storage: SAVED });
    const mock = new MockDraft(page);
    await expect(mock.league.locator("option:checked")).toHaveText("Test League");
    await expect(mock.mode.locator("option:checked")).toHaveText(mode);
    await expect(mock.teams.locator("option:checked")).toHaveText("10");
    await expect(mock.rounds).toHaveValue(rounds);
    await expect(mock.option("Superflex")).toHaveAttribute("aria-checked", "true");
    await expect(mock.option("Instant")).toHaveAttribute("aria-checked", "true");
    await expect(page.getByText("Half-PPR")).toBeVisible();
    expect(await mock.overflow()).toBeLessThanOrEqual(0);
  });
}

test("REQ-MD-20: the picker changes the league of the mock only", async ({ app, data, page }) => {
  const league = addMockLeague(data);
  addMockLeague(data, {
    name: "Other League",
    type: "redraft",
    teams: 6,
    scoring: { rec: 1 },
  });
  await app.open("/mock-draft", { league });
  const mock = new MockDraft(page);
  await mock.league.selectOption({ label: "Other League" });
  await expect(mock.mode.locator("option:checked")).toHaveText("Redraft / Win-now");
  await expect(mock.teams.locator("option:checked")).toHaveText("6");
  await expect(page.getByText(/84 picks · PPR/)).toBeVisible();

  const selected = await page.evaluate(() => localStorage.getItem("draftAssistant.selectedLeague"));
  expect(JSON.parse(selected!).name).toBe("Test League");

  await mock.league.selectOption({ label: "No league" });
  await expect(mock.mode.locator("option:checked")).toHaveText("Startup / Dynasty");
  await expect(mock.teams.locator("option:checked")).toHaveText("12");
  await expect(mock.rounds).toHaveValue("15");
  await expect(page.getByRole("switch", { name: "Draft like my league mates" })).toHaveCount(0);
});

test("REQ-MD-05: changes by hand last for one visit, the speed stays", async ({
  app,
  data,
  page,
}) => {
  const league = addMockLeague(data);
  await app.open("/mock-draft", { league });
  const mock = new MockDraft(page);
  await mock.choose({ mode: "Startup / Dynasty", teams: 8 });
  await expect(mock.rounds).toHaveValue("14");
  await page.reload();
  await expect(mock.mode.locator("option:checked")).toHaveText("Rookie Draft");
  await expect(mock.teams.locator("option:checked")).toHaveText("12");
  await expect(mock.option("Instant")).toHaveAttribute("aria-checked", "true");
});

for (const { teams, shown } of [
  { teams: 4, shown: "4" },
  { teams: 16, shown: "16" },
  { teams: 20, shown: "16" },
]) {
  test(`REQ-MD-02: a league of ${teams} teams drafts with ${shown}`, async ({
    app,
    data,
    page,
  }) => {
    const league = addMockLeague(data, { teams });
    await app.open("/mock-draft", { league });
    const mock = new MockDraft(page);
    await expect(mock.teams.locator("option:checked")).toHaveText(shown);
    await expect(page.getByText("This league has 20 teams.")).toHaveCount(teams > 16 ? 1 : 0);
  });
}

test("REQ-MD-20: the selected league works when the others cannot be loaded", async ({
  app,
  data,
  page,
}) => {
  const league = addMockLeague(data);
  data.fail(`${SLEEPER}/user/1001/leagues/nfl/2026`);
  await app.open("/mock-draft", { league });
  const mock = new MockDraft(page);
  await expect(page.getByText("Your other leagues could not be loaded.")).toBeVisible();
  await expect(mock.league.locator("option:checked")).toHaveText("Test League");
  await expect(mock.mode.locator("option:checked")).toHaveText("Rookie Draft");
});

test("REQ-MD-22: the Draft page has no prospects", async ({ app, data, page }) => {
  const league = addMockLeague(data);
  addDraft(data, { league, kind: "rookie" });
  await app.open("/draft", { league });
  const list = page.getByRole("region", { name: "All players" });
  await list.getByRole("textbox", { name: "Search players" }).fill("Fernando Mendoza");
  await expect(list.getByText("Fernando Mendoza")).toBeVisible();
  await list.getByRole("textbox", { name: "Search players" }).fill("Jeremiah Smith");
  await expect(list.locator(".player-cols:not(.player-cols-head)")).toHaveCount(0);
});
