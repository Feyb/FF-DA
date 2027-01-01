import { Board } from "./support/board";
import { addDraft } from "./support/draft";
import { addLeague, type LeagueFixture } from "./support/league";
import { expect, test } from "./support/test";

/** The expected places are read from recordings/assets/fantasypros. */
const fpRankOf = (board: Board, name: string) => board.rankOf(name, "FP");

const sortedByFp = (league: LeagueFixture) => ({
  league,
  storage: { [`draftAssistant.sortSource.${league.info.league_id}`]: "fpAdpRank" },
});

test("REQ-SRC-05: a superflex startup draft uses the superflex list", async ({
  app,
  data,
  page,
}) => {
  const league = addLeague(data, { superflex: true });
  addDraft(data, { league });
  await app.open("/draft", sortedByFp(league));
  const board = new Board(page);

  // 27th in the 1QB list.
  await expect(await fpRankOf(board, "Drake Maye")).toHaveText("#2");
  await expect(await fpRankOf(board, "Jaxon Smith-Njigba")).toHaveText("#5");
});

test("REQ-SRC-05: a 1QB startup draft uses the 1QB list", async ({ app, data, page }) => {
  const league = addLeague(data);
  addDraft(data, { league });
  await app.open("/draft", sortedByFp(league));
  const board = new Board(page);

  await expect(await fpRankOf(board, "Jaxon Smith-Njigba")).toHaveText("#1");
});

test("REQ-SRC-05: a rookie draft uses the rookie list, which has no veteran", async ({
  app,
  data,
  page,
}) => {
  const league = addLeague(data, { superflex: true });
  addDraft(data, { league, kind: "rookie" });
  await app.open("/draft", sortedByFp(league));
  const board = new Board(page);

  await expect(await fpRankOf(board, "Carnell Tate")).toHaveText("#2");
  // No Sleeper ID in the list, so he is found by name.
  await expect(await fpRankOf(board, "CJ Daniels")).toHaveText("#53");
  await page.getByRole("button", { name: "Rookies", exact: true }).click();
  await expect(await fpRankOf(board, "Josh Allen")).toHaveText("—");
});

test("REQ-SRC-06: with an empty FantasyPros file the board loads and shows a dash", async ({
  app,
  data,
  page,
}) => {
  data.set("assets/fantasypros/players-superflex.json", []);
  const league = addLeague(data, { superflex: true });
  addDraft(data, { league });
  await app.open("/draft", sortedByFp(league));
  const board = new Board(page);

  await expect(await fpRankOf(board, "Josh Allen")).toHaveText("—");
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(app.consoleErrors).toEqual([]);
});
