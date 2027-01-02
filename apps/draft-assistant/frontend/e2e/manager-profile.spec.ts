import type { Page } from "@playwright/test";
import type { SleeperSeasonProjections } from "../src/app/core/adapters/sleeper/sleeper.service";
import type { SleeperDraftPick } from "../src/app/core/models";
import { addDraft } from "./support/draft";
import { addLeague } from "./support/league";
import { allPlayers, playerNamed, SLEEPER } from "./support/players";
import type { Recordings } from "./support/recordings";
import { expect, test } from "./support/test";

const TEAMS = 12;
/** Manager 2 opens with a quarterback and takes a TE last. */
const MINE = ["QB", "RB", "WR", "WR", "WR", "RB", "WR", "WR", "RB", "WR", "WR", "TE"];
const OTHERS = ["RB", "WR", "TE", "QB", "WR", "RB", "WR", "QB", "WR", "RB", "WR", "WR"];
const FAVORITE = "Josh Allen";

const ADP_2025 = `${SLEEPER}/projections/nfl/regular/2025`;

/** Finished startup drafts of the managers 1 to 12 in other leagues. */
function addHistory(data: Recordings, count: number): SleeperDraftPick[] {
  const adp: SleeperSeasonProjections = Object.fromEntries(
    allPlayers(data).map(({ player_id }, i) => [player_id, { adp_dynasty_half_ppr: i + 1 }]),
  );
  data.set(ADP_2025, adp);
  const picks = picksOfHistory(data);
  const drafts = Array.from({ length: count }, () =>
    addDraft(data, { season: "2025", status: "complete", rounds: 12, picks }),
  );
  return drafts[0].picks;
}

function picksOfHistory(data: Recordings): string[] {
  const favorite = playerNamed(data, FAVORITE);
  const free = allPlayers(data).filter(
    (player) => player !== favorite && player.full_name !== FAVORITE,
  );
  return Array.from({ length: TEAMS * 12 }, (_, i) => {
    const round = Math.floor(i / TEAMS);
    const place = (i % TEAMS) + 1;
    const manager = round % 2 ? TEAMS + 1 - place : place;
    if (manager === 2 && round === 0) return FAVORITE;
    const position = (manager === 2 ? MINE : OTHERS)[round];
    const index = free.findIndex((player) => player.position === position);
    return free.splice(Math.max(index, 0), 1)[0].full_name;
  });
}

const board = (page: Page) => page.getByRole("region", { name: "Draft board" });
const habitsOf = (page: Page, manager: string) =>
  board(page).getByRole("button", { name: `Draft habits of ${manager}:` });

test("REQ-MP-01: the board works at once, the manager lines follow with the history", async ({
  app,
  data,
  page,
}) => {
  const league = addLeague(data);
  const draft = addDraft(data, { league });
  addHistory(data, 3);
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/user\/\d+\/drafts\/nfl\//, async (route) => {
    await held;
    await route.fallback();
  });

  await app.open("/draft", { league });
  await expect(page.getByText("Loading draft history…")).toBeVisible();
  draft.pick("Jahmyr Gibbs");
  await expect(board(page).getByText("Gibbs").first()).toBeVisible();
  await expect(habitsOf(page, "Manager 2")).toHaveCount(0);

  release();
  const habits = habitsOf(page, "Manager 2");
  await expect(habits).toHaveText(/QB early \(3 of 3\)\s*TE late \(3 of 3\)\s*3 drafts/);
  // Each line stays inside the narrow column of its team.
  expect(await habits.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  await expect(habitsOf(page, "Manager 5")).toHaveText("3 drafts");
});

test("REQ-MP-06, REQ-MP-07: a tap opens the profile with players, rounds and drafts", async ({
  app,
  data,
  page,
}) => {
  const league = addLeague(data);
  addDraft(data, { league });
  addHistory(data, 3);

  await app.open("/draft", { league });
  await habitsOf(page, "Manager 2").click();

  const profile = page.getByRole("complementary", { name: "Manager profile" });
  await expect(profile.getByRole("heading", { name: "Manager 2" })).toBeVisible();
  await expect(profile.getByText("3 finished drafts")).toBeVisible();
  await expect(profile.getByRole("listitem").filter({ hasText: "QB early" })).toContainText(
    "3 of 3 drafts",
  );
  await expect(profile.getByRole("listitem").filter({ hasText: FAVORITE })).toContainText(
    "3 of 3 drafts",
  );
  await expect(profile.getByText("Picks in 3 startup drafts")).toBeVisible();
  await expect(profile.getByRole("row", { name: /^1 / })).toHaveText(/1\s*3\s*–\s*–\s*–/);

  const rightEdge = async () => {
    const { x, width } = (await profile.getByRole("table").boundingBox())!;
    return x + width;
  };
  // The panel is still sliding in.
  await expect.poll(rightEdge).toBeLessThanOrEqual(page.viewportSize()!.width);
  await profile.getByRole("button", { name: "Close" }).click();
  await expect(profile.getByText("3 finished drafts")).not.toBeInViewport();
});

test("REQ-MP-02: two drafts are too few for a habit", async ({ app, data, page }) => {
  const league = addLeague(data);
  addDraft(data, { league });
  addHistory(data, 2);

  await app.open("/draft", { league });
  await expect(habitsOf(page, "Manager 2")).toHaveText("2 drafts");
  await habitsOf(page, "Manager 2").click();
  await expect(
    page.getByText("No clear habit. It has to show in at least 3 drafts."),
  ).toBeVisible();
});

test("REQ-MP-01: a manager without finished drafts is marked", async ({ app, data, page }) => {
  const league = addLeague(data);
  addDraft(data, { league });

  await app.open("/draft", { league });
  await expect(habitsOf(page, "Manager 2")).toHaveText("No draft history");
});

test("REQ-MP-05: the profile compares the picks with the ADP of their season", async ({
  app,
  data,
  page,
}) => {
  const league = addLeague(data);
  addDraft(data, { league });
  const picks = addHistory(data, 3);
  data.set(
    ADP_2025,
    Object.fromEntries(
      picks.map(({ player_id, pick_no, roster_id }) => [
        player_id,
        { adp_dynasty_half_ppr: roster_id === 2 ? pick_no * 2 : pick_no },
      ]),
    ),
  );

  await app.open("/draft", { league });
  await expect(habitsOf(page, "Manager 2")).toBeVisible();
  expect(data.requestsTo(ADP_2025)).toBe(0);
  await habitsOf(page, "Manager 2").click();

  const reaches = page.getByRole("listitem").filter({ hasText: "Reaches for players" });
  await expect(reaches).toContainText("3 of 3 drafts");
  expect(data.requestsTo(ADP_2025)).toBe(1);
});

test("REQ-MP-05: without that ADP the profile says so", async ({ app, data, page }) => {
  const league = addLeague(data);
  addDraft(data, { league });
  addHistory(data, 3);
  data.fail(ADP_2025);
  data.fail("assets/sleeper-stats/adp-2025.json", 404);

  await app.open("/draft", { league });
  await habitsOf(page, "Manager 2").click();
  await expect(page.getByText("No ADP for these seasons")).toBeVisible();
  await expect(page.getByText("QB early", { exact: true })).toBeVisible();
});
