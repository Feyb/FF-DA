import type { Page } from "@playwright/test";
import { addDraft, type DraftOptions } from "./support/draft";
import { addLeague } from "./support/league";
import { playerNamed, SLEEPER } from "./support/players";
import type { Recordings } from "./support/recordings";
import { expect, test } from "./support/test";

const LIVE = `${SLEEPER}/projections/nfl/regular/2026`;
const COPY = "assets/sleeper-stats/adp-2026.json";
const PLAYER = "Jahmyr Gibbs";
const NO_ADP = /No current ADP for this format/;

type AdpLists = Record<string, Record<string, number>>;

function setAdp(data: Recordings, address: string, adp: Record<string, number>): void {
  const { player_id } = playerNamed(data, PLAYER);
  data.change<AdpLists>(address, (lists) => ({ ...lists, [player_id]: adp }));
}

async function openPlayer(data: Recordings, page: Page): Promise<void> {
  const { player_id } = playerNamed(data, PLAYER);
  // His weekly stats, which the open drawer asks for, do not matter here.
  data.set(`https://api.sleeper.com/stats/nfl/player/${player_id}`, {});
  await page.getByRole("button", { name: PLAYER }).first().click();
}

function superflexDraft(data: Recordings, options: DraftOptions = {}) {
  const league = addLeague(data, { superflex: true });
  addDraft(data, { league, ...options });
  return league;
}

test("REQ-SRC-07: a superflex startup shows the live superflex ADP of Sleeper", async ({
  app,
  data,
  page,
}) => {
  const league = superflexDraft(data);
  setAdp(data, LIVE, { adp_dynasty_2qb: 7.7, adp_dynasty_half_ppr: 5.5, adp_2qb: 6.6 });
  setAdp(data, COPY, { adp_dynasty_2qb: 9.9 });

  await app.open("/draft", { league });
  await openPlayer(data, page);

  await expect(page.getByRole("row", { name: /Sleeper ADP/ })).toContainText("7.7");
  await expect(page.getByText(NO_ADP)).toHaveCount(0);
  expect(data.requestsTo(COPY)).toBe(0);
});

test("REQ-SRC-08: the stored copy is used when Sleeper ADP fails", async ({ app, data, page }) => {
  const league = superflexDraft(data);
  data.fail(LIVE);
  setAdp(data, COPY, { adp_dynasty_2qb: 9.9 });

  await app.open("/draft", { league });
  await openPlayer(data, page);

  await expect(page.getByRole("row", { name: /Sleeper ADP/ })).toContainText("9.9");
  await expect(page.getByText(NO_ADP)).toHaveCount(0);
});

test("REQ-SRC-04: without the copy the board says that it uses the ranking order", async ({
  app,
  data,
  page,
}) => {
  const league = superflexDraft(data);
  data.fail(LIVE);
  data.fail(COPY, 404);

  await app.open("/draft", { league });

  await expect(page.getByText(PLAYER).first()).toBeVisible();
  await expect(page.getByText(NO_ADP)).toBeVisible();
});

test("REQ-SRC-09: a rookie draft uses the ranking order and says so", async ({
  app,
  data,
  page,
}) => {
  const league = superflexDraft(data, { kind: "rookie" });

  await app.open("/draft", { league });

  await expect(page.getByText(NO_ADP)).toBeVisible();
  expect(data.requestsTo(LIVE)).toBe(0);
});
