import type { Page } from "@playwright/test";
import type { SleeperTradedPick } from "../src/app/core/models";
import { addDraft, type DraftFixture, type DraftOptions } from "./support/draft";
import { addLeague, type LeagueFixture, managerId } from "./support/league";
import { MockDraft } from "./support/mock";
import { SLEEPER } from "./support/players";
import type { Recordings } from "./support/recordings";
import { expect, test } from "./support/test";

/** The roster in each slot. The user owns roster 1 and drafts third. */
const SEATS = [4, 2, 1, 3];
const FROM_SLEEPER = "Order, trades and keepers come from the league's draft in Sleeper.";

const trade = (round: number, from: number, to: number, season = "2026"): SleeperTradedPick => ({
  season,
  round,
  roster_id: from,
  previous_owner_id: from,
  owner_id: to,
});

/** A startup draft of four teams over three rounds in the order of SEATS. */
function addLeagueDraft(
  data: Recordings,
  options: DraftOptions = {},
): { league: LeagueFixture; draft: DraftFixture; url: string } {
  const league = addLeague(data, { type: "keeper", teams: 4 });
  const draft = addDraft(data, { league, status: "pre_draft", rounds: 3, ...options });
  draft.info.slot_to_roster_id = Object.fromEntries(SEATS.map((id, i) => [i + 1, id]));
  draft.info.draft_order = Object.fromEntries(SEATS.map((id, i) => [managerId(id), i + 1]));
  return { league, draft, url: `${SLEEPER}/draft/${draft.info.draft_id}` };
}

const leagueSwitch = (page: Page) => page.getByRole("switch", { name: "Use the league's draft" });
const grid = (page: Page) => page.locator("app-mock-board-grid");

/** The names of the teams in the order of their slots, on both screen sizes. */
async function teamNames(page: Page): Promise<string[]> {
  const { teamPicker } = new MockDraft(page);
  await expect(
    grid(page)
      .getByText(/^\s*R\d\s*$/)
      .first(),
  ).toBeVisible();
  if (await teamPicker.isVisible()) {
    const names = await teamPicker.locator("option").allInnerTexts();
    return names.map((name) => name.replace(/^\d+\.\s*/, "").trim());
  }
  const titles = await grid(page)
    .locator("[title]")
    .evaluateAll((cells) => cells.map((cell) => cell.getAttribute("title")!));
  return titles.slice(0, SEATS.length);
}

/** On a phone the board shows one team at a time. */
async function showTeam(page: Page, name: RegExp): Promise<void> {
  const { teamPicker } = new MockDraft(page);
  if (!(await teamPicker.isVisible())) return;
  const label = (await teamPicker.locator("option").allInnerTexts()).find((t) => name.test(t));
  await teamPicker.selectOption({ label: label!.trim() });
}

test("REQ-MD-25, REQ-LM-02: the board has Sleeper's order with the league mates in their seats", async ({
  app,
  data,
  page,
}) => {
  const { league } = addLeagueDraft(data);
  await app.open("/mock-draft", { league });
  const mock = new MockDraft(page);
  await expect(page.getByText(FROM_SLEEPER)).toBeVisible();
  await expect(leagueSwitch(page)).toBeChecked();
  await expect(mock.rounds).toHaveValue("3");
  await expect(mock.teams).toBeDisabled();
  await expect(page.getByLabel("Your draft slot").locator("option:checked")).toHaveText("3");
  await expect(page.getByLabel("Your draft slot")).toBeDisabled();
  expect(await mock.overflow()).toBeLessThanOrEqual(0);

  await mock.choose({});
  await mock.start();
  await expect(page.getByText(/Pick 3 .*you're on the clock/)).toBeVisible();
  await expect.poll(() => teamNames(page)).toEqual(["Manager 4", "Manager 2", "You", "Manager 3"]);
});

test("REQ-MD-26: a traded pick gives two turns in one round, or none", async ({
  app,
  data,
  page,
}) => {
  const { league } = addLeagueDraft(data, {
    tradedPicks: [trade(1, 4, 1), trade(2, 1, 2), trade(3, 1, 2, "2027")],
  });
  await app.open("/mock-draft", { league });
  const mock = new MockDraft(page);
  await expect(page.getByText(FROM_SLEEPER)).toBeVisible();
  await mock.choose({});
  await mock.start();
  const draft = page.getByRole("button", { name: "Draft", exact: true }).first();
  await expect(page.getByText(/Pick 1 .*you're on the clock/)).toBeVisible();
  await draft.click();
  await expect(page.getByText(/Pick 3 .*you're on the clock/)).toBeVisible();
  await draft.click();
  await expect(page.getByText(/Pick 11 .*you're on the clock/)).toBeVisible();
  await draft.click();
  await expect(page.getByText("Draft complete")).toBeVisible();

  const numbers = /· (\d+)\s*$/;
  if (await mock.teamPicker.isVisible()) {
    const rows = await grid(page).getByRole("listitem").allInnerTexts();
    expect(rows.map((row) => row.match(numbers)?.[1])).toEqual(["1", "3", "11"]);
    await showTeam(page, /Manager 2/);
    await expect(grid(page).getByRole("listitem")).toHaveCount(4);
  } else {
    await expect(grid(page).locator("[title='Now owned by You']")).toHaveCount(1);
    await expect(grid(page).locator("[title='Now owned by Manager 2']")).toHaveCount(1);
  }
});

test("REQ-MD-27: a running draft gives its keepers, but not its other picks", async ({
  app,
  data,
  page,
}) => {
  const { league, draft } = addLeagueDraft(data, { status: "drafting" });
  const keep = (name: string, roster_id: number, pick_no: number, round: number) =>
    Object.assign(draft.pick(name), { roster_id, pick_no, round, is_keeper: true });
  Object.assign(draft.pick("Bijan Robinson"), { roster_id: 4, pick_no: 1, round: 1 });
  keep("Jahmyr Gibbs", 1, 3, 1);
  // No ranking has a defence.
  Object.assign(keep("Ja'Marr Chase", 1, 6, 2), {
    player_id: "PHI",
    metadata: { first_name: "Philadelphia", last_name: "Eagles", position: "DEF", team: "PHI" },
  });
  await app.open("/mock-draft", { league });
  const mock = new MockDraft(page);
  await expect(page.getByText(FROM_SLEEPER)).toBeVisible();
  // The user's first two picks are spent, so the first turn is in round 3.
  await mock.choose({ speed: "Normal" });
  await mock.start();
  await expect(page.getByText(/^Pick 1 /)).toBeVisible();
  await expect(mock.players.filter({ hasText: "Jahmyr Gibbs" })).toHaveCount(0);
  await expect(mock.players.filter({ hasText: "Bijan Robinson" })).toHaveCount(1);
  await page.getByRole("button", { name: "Instant" }).click();
  await expect(page.getByText(/Pick 11 .*you're on the clock/)).toBeVisible();
  await showTeam(page, /You/);
  await expect(grid(page).getByText("Gibbs")).toBeVisible();
  await expect(grid(page).getByText("Eagles")).toBeVisible();
});

test("REQ-MD-28: the switch gives a free mock", async ({ app, data, page }) => {
  const { league, draft } = addLeagueDraft(data, { tradedPicks: [trade(1, 1, 2)] });
  Object.assign(draft.pick("Jahmyr Gibbs"), { roster_id: 4, is_keeper: true });
  await app.open("/mock-draft", { league });
  const mock = new MockDraft(page);
  await leagueSwitch(page).click();
  await expect(page.getByText(/^\s*Free mock/)).toBeVisible();
  await expect(mock.teams).toBeEnabled();
  await mock.choose({ slot: 1 });
  await mock.start();
  await expect(page.getByText(/Pick 1 .*you're on the clock/)).toBeVisible();
  await expect(mock.players.filter({ hasText: "Jahmyr Gibbs" })).toHaveCount(1);
  await expect.poll(() => teamNames(page)).toEqual(["You", "Manager 2", "Manager 3", "Manager 4"]);

  await page.getByRole("button", { name: "Restart" }).click();
  await leagueSwitch(page).click();
  await mock.start();
  await expect.poll(() => teamNames(page)).toEqual(["Manager 4", "Manager 2", "You", "Manager 3"]);
});

test("REQ-MD-25: only an unfinished draft of the chosen type with an order counts", async ({
  app,
  data,
  page,
}) => {
  const { league } = addLeagueDraft(data, { kind: "rookie" });
  addDraft(data, { league, status: "complete", rounds: 5 });
  await app.open("/mock-draft", { league });
  const mock = new MockDraft(page);
  await expect(page.getByText(/no open draft of this type/)).toBeVisible();
  await expect(leagueSwitch(page)).toHaveCount(0);
  await expect(mock.rounds).toHaveValue("14");
  await mock.choose({ mode: "Rookie Draft" });
  await expect(page.getByText(FROM_SLEEPER)).toBeVisible();
  await expect(mock.rounds).toHaveValue("3");
});

test("REQ-MD-29: without traded picks and keepers the mock starts with the order and a note", async ({
  app,
  data,
  page,
}) => {
  const { league, url } = addLeagueDraft(data, { tradedPicks: [trade(1, 4, 1)] });
  data.fail(`${url}/traded_picks`);
  data.fail(`${url}/picks`);
  await app.open("/mock-draft", { league });
  const mock = new MockDraft(page);
  const note = page.getByText(/Traded picks and keepers could not be loaded/);
  await expect(note).toBeVisible();
  await mock.choose({});
  await mock.start();
  await expect(page.getByText(/Pick 3 .*you're on the clock/)).toBeVisible();
  await expect(note).toBeVisible();
  expect(await mock.overflow()).toBeLessThanOrEqual(0);
});

test("REQ-MD-29: without the draft the mock starts as a free mock and says so", async ({
  app,
  data,
  page,
}) => {
  const { league, url } = addLeagueDraft(data);
  data.fail(url);
  await app.open("/mock-draft", { league });
  const mock = new MockDraft(page);
  const note = page.getByText(/The league's draft could not be loaded, so this is a free mock/);
  await expect(note).toBeVisible();
  await mock.choose({ slot: 1 });
  await mock.start();
  await expect(page.getByText(/Pick 1 .*you're on the clock/)).toBeVisible();
  await expect(note).toBeVisible();
});

test("REQ-MD-29: a start waits for the league's draft", async ({ app, data, page }) => {
  const { league, url } = addLeagueDraft(data);
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route(url, async (route) => {
    await released;
    await route.fallback();
  });
  await app.open("/mock-draft", { league });
  const mock = new MockDraft(page);
  await expect(page.getByText("Loading the league's draft…")).toBeVisible();
  await mock.choose({});
  await mock.start();
  await expect(page.getByText("Loading player pool…")).toBeVisible();
  release();
  await expect(page.getByText(/Pick 3 .*you're on the clock/)).toBeVisible();
});
