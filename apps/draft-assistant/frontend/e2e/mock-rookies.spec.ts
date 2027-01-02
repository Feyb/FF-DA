import { addMockLeague, MockDraft } from "./support/mock";
import { playerNamed, SLEEPER } from "./support/players";
import { expect, test } from "./support/test";

test("REQ-MD-21: a rookie mock has the next class, and last year's after a change", async ({
  app,
  data,
  page,
}) => {
  await app.open("/mock-draft", { league: addMockLeague(data) });
  const mock = new MockDraft(page);
  await expect(mock.rookieClass.locator("option:checked")).toHaveText("2027");
  await mock.choose({ slot: 1 });
  await mock.start();
  await expect(mock.players.first()).toContainText("Jeremiah Smith");
  await expect(mock.players).toHaveCount(61);

  await page.getByRole("button", { name: "Restart" }).click();
  await mock.rookieClass.selectOption({ label: "2026" });
  await mock.start();
  await expect(mock.players.filter({ hasText: "Fernando Mendoza" })).toHaveCount(1);
  await expect(mock.players.filter({ hasText: "Jeremiah Smith" })).toHaveCount(0);
});

test("REQ-MD-21: the mock says when no ranked rookie is left", async ({ app, data, page }) => {
  await app.open("/mock-draft", { league: addMockLeague(data, { teams: 16 }) });
  const mock = new MockDraft(page);
  await mock.choose({ slot: 1 });
  await mock.start();
  await mock.draftToTheEnd(4);
  await expect(page.getByText("No ranked players were left after pick 61.")).toBeVisible();
});

test("REQ-MD-21: a prospect whom Sleeper lists shows once", async ({ app, data, page }) => {
  data.change<Record<string, object>>(`${SLEEPER}/players/nfl`, (players) => ({
    ...players,
    "99001": {
      ...playerNamed(data, "Fernando Mendoza"),
      player_id: "99001",
      first_name: "Jeremiah",
      last_name: "Smith",
      full_name: "Jeremiah Smith",
      position: "WR",
      team: "CHI",
      metadata: { rookie_year: "2027" },
    },
  }));
  await app.open("/mock-draft", { league: addMockLeague(data) });
  const mock = new MockDraft(page);
  await mock.choose({ slot: 1 });
  await mock.start();
  await expect(mock.players.filter({ hasText: "Jeremiah Smith" })).toHaveCount(1);
  await expect(mock.players).toHaveCount(61);

  await page.getByRole("button", { name: "Restart" }).click();
  await mock.choose({ mode: "Startup / Dynasty", slot: 1 });
  await mock.prospects.click();
  await mock.start();
  await expect(mock.players.first()).not.toContainText("Jeremiah Smith");
  await expect(mock.players.filter({ hasText: "Jeremiah Smith" })).toContainText("2027 · est.");
});

test("REQ-MD-22: a startup mock has the next rookies only with the switch on", async ({
  app,
  data,
  page,
}) => {
  await app.open("/mock-draft", { league: addMockLeague(data) });
  const mock = new MockDraft(page);
  await expect(mock.prospects).toHaveCount(0);
  await mock.choose({ mode: "Startup / Dynasty", slot: 1 });
  const search = page.getByPlaceholder("Search players");

  await expect(mock.prospects).not.toBeChecked();
  await mock.start();
  await search.fill("Jeremiah Smith");
  await expect(page.getByText("No players match.")).toBeVisible();
  await page.getByRole("button", { name: "Restart" }).click();

  await mock.prospects.click();
  await expect(page.getByText(/worth an early 2027 1st/)).toBeVisible();
  await mock.start();
  const names = async () => (await mock.players.allTextContents()).map((text) => text.trim());
  await expect(mock.players.first()).toBeVisible();
  const place = (await names()).findIndex((text) => text.includes("Jeremiah Smith"));
  // An early 1st is worth 5112, which 21 veterans in the recorded values beat.
  expect(place).toBeGreaterThanOrEqual(12);
  expect(place).toBeLessThanOrEqual(36);
  await search.fill("Jeremiah Smith");
  await expect(mock.players.first()).toContainText("2027 · est.");
});

test("REQ-MD-22: a redraft mock has no prospects", async ({ app, data, page }) => {
  await app.open("/mock-draft", { league: addMockLeague(data, { type: "redraft" }) });
  await expect(page.getByRole("button", { name: "Start mock draft" })).toBeVisible();
  const mock = new MockDraft(page);
  await expect(mock.prospects).toHaveCount(0);
  await expect(mock.rookieClass).toHaveCount(0);
});

test.describe("in June", () => {
  test.use({ now: "2026-06-15T12:00:00Z" });

  test("REQ-MD-21, REQ-MD-22: the current class is the default, without an estimate", async ({
    app,
    data,
    page,
  }) => {
    await app.open("/mock-draft", { league: addMockLeague(data, { status: "pre_draft" }) });
    const mock = new MockDraft(page);
    await expect(mock.rookieClass.locator("option:checked")).toHaveText("2026");
    await expect(mock.rookieClass.getByRole("option")).toHaveText(["2027", "2026"]);
    await mock.mode.selectOption({ label: "Startup / Dynasty" });
    await expect(mock.prospects).toHaveCount(0);
  });
});
