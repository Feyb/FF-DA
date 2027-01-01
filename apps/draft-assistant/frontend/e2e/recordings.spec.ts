import { addDraft } from "./support/draft";
import { addLeague } from "./support/league";
import { playerNamed, rankedRows } from "./support/players";
import { missingMessage } from "./support/recordings";
import { expect, test } from "./support/test";

test("REQ-E2E-02: a request without a recording is refused and named", async ({
  app,
  data,
  page,
}) => {
  await app.open("/home");
  const fetched = await page.evaluate(() =>
    fetch("https://api.sleeper.app/v1/unknown?page=1").then(
      () => "answered",
      () => "refused",
    ),
  );

  expect(fetched).toBe("refused");
  const missing = data.missing.splice(0);
  expect(missing).toEqual(["api.sleeper.app/v1/unknown?page=1"]);
  expect(missingMessage(missing)).toContain(
    "add e2e/recordings/api.sleeper.app/v1/unknown__page=1.json",
  );
});

test("REQ-E2E-02: a missing synced data file is refused, also when the build has one", async ({
  app,
  data,
  page,
}) => {
  await app.open("/home");
  await page.evaluate(() => fetch("assets/new-source/list.json").catch(() => null));

  expect(data.missing.splice(0)).toEqual(["assets/new-source/list.json"]);
});

test("REQ-E2E-03: a ranking file of the test replaces the recorded one", async ({
  app,
  data,
  page,
}) => {
  const league = addLeague(data);
  data.set(
    "assets/ktc/players-1qb.json",
    rankedRows(data, ["Trey McBride", "Josh Allen"], (rank) => ({
      rank,
      value: 9000 - rank,
      positionalRank: 1,
      overallTier: 1,
      positionalTier: 1,
    })),
  );

  await app.open("/players", { league });
  await page.getByRole("combobox", { name: /^Rank by/ }).selectOption("KTC value");
  await page.getByRole("combobox", { name: /^Sort/ }).selectOption("Value");

  const rows = page.getByRole("main").getByText(/Trey McBride|Josh Allen|Jahmyr Gibbs/);
  await expect(rows.first()).toHaveText("Trey McBride");
  await expect(rows.nth(1)).toHaveText("Josh Allen");
});

test("REQ-E2E-03: a pick made during the test reaches the open draft", async ({
  app,
  data,
  page,
}) => {
  const league = addLeague(data, { superflex: true });
  const draft = addDraft(data, { league, picks: ["Josh Allen"] });
  await app.open("/draft", { league });
  await expect(page.getByLabel("Allen QB")).toBeVisible();

  const pick = draft.pick("Jahmyr Gibbs");

  await expect(page.getByLabel("Gibbs RB")).toBeVisible();
  expect(pick).toMatchObject({ pick_no: 2, round: 1, roster_id: 2, picked_by: "1002" });
});

test("REQ-E2E-03: a league has the chosen players and deals out the others", ({ data }) => {
  const league = addLeague(data, {
    superflex: true,
    teams: 10,
    rosters: { 2: { players: ["Josh Allen", "Trey McBride"], taxi: ["Jeremiyah Love"] } },
  });
  const allen = playerNamed(data, "Josh Allen").player_id;
  const love = playerNamed(data, "Jeremiyah Love").player_id;
  const ids = league.rosters.flatMap((roster) => roster.players!);

  expect(league.rosters[1].players).toHaveLength(3);
  expect(league.rosters[1].starters![0]).toBe(allen);
  expect(league.rosters[1].starters).not.toContain(love);
  expect(league.rosters[0].players).toHaveLength(14);
  expect(new Set(ids).size).toBe(ids.length);
});

test("REQ-E2E-03: a traded pick belongs to its new owner", ({ data }) => {
  const draft = addDraft(data, {
    teams: 2,
    picks: ["Josh Allen", "Jahmyr Gibbs", "Trey McBride"],
    tradedPicks: [{ season: "2026", round: 2, roster_id: 2, previous_owner_id: 2, owner_id: 1 }],
  });

  expect(draft.picks.map((pick) => [pick.draft_slot, pick.roster_id])).toEqual([
    [1, 1],
    [2, 2],
    [2, 1],
  ]);
});

test("REQ-E2E-03: a test can let a source fail and count the requests", async ({
  app,
  data,
  page,
}) => {
  const league = addLeague(data);
  data.fail("assets/ktc/players-1qb.json");

  await app.open("/players", { league });

  await expect(page.getByText("KTC data is unavailable right now")).toBeVisible();
  // One request and the app's two retries.
  expect(data.requestsTo("assets/ktc/players-1qb.json")).toBe(3);
});

test("REQ-E2E-04: the date is fixed, and a reload keeps what the app has stored", async ({
  app,
  page,
}) => {
  await app.open("/home", { storage: { "draftAssistant.darkMode": "true" } });
  const html = page.locator("html");
  await expect(html).toHaveClass(/dark/);
  expect(await page.evaluate(() => new Date().toISOString())).toContain("2027-01-01T12:0");

  await page.evaluate(() => localStorage.setItem("draftAssistant.darkMode", "false"));
  await page.reload();

  await expect(html).not.toHaveClass(/dark/);
});
