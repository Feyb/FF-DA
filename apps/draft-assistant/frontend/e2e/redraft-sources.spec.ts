import { Board } from "./support/board";
import { addDraft } from "./support/draft";
import { addLeague } from "./support/league";
import { rankedRows } from "./support/players";
import { expect, test } from "./support/test";

const FC_REDRAFT =
  "https://api.fantasycalc.com/values/current?isDynasty=false&numQbs=1&numTeams=12&ppr=0.5";

test("REQ-SRC-10: a redraft shows the redraft place of a player who is high in dynasty", async ({
  app,
  data,
  page,
}) => {
  const league = addLeague(data, { type: "redraft" });
  addDraft(data, { league });
  await app.open("/draft", {
    league,
    storage: { [`draftAssistant.sortSource.${league.info.league_id}`]: "fpAdpRank" },
  });
  const board = new Board(page);

  // Read from recordings/assets/fantasypros: 23rd and 39th in the dynasty list.
  await expect(await board.rankOf("Jeremiyah Love", "FP")).toHaveText("#116");
  await expect(await board.rankOf("Christian McCaffrey", "FP")).toHaveText("#3");
  expect(data.requestsTo("assets/fantasypros/players-1qb.json")).toBe(0);
});

test("REQ-SRC-11: Waivers values a free agent of a redraft league by all three sources", async ({
  app,
  data,
  page,
}) => {
  const values: Record<string, number> = {
    "Jahmyr Gibbs": 1000,
    "Bijan Robinson": 600,
    "Jaxon Smith-Njigba": 200,
  };
  data.change<{ player: { name: string }; value: number }[]>(FC_REDRAFT, (list = []) =>
    list
      .filter(({ player }) => player.name in values)
      .map((entry) => ({ ...entry, value: values[entry.player.name] })),
  );
  data.set(
    "assets/ffc/adp-half-ppr-12team.json",
    rankedRows(data, ["Jahmyr Gibbs", "Jaxon Smith-Njigba", "Bijan Robinson"], (adp) => ({ adp })),
  );
  data.set(
    "assets/fantasypros/players-redraft.json",
    rankedRows(data, ["Bijan Robinson", "Jahmyr Gibbs", "Jaxon Smith-Njigba"], (rank) => ({
      rank,
      date: "2026-12-25",
    })),
  );
  const league = addLeague(data, { type: "redraft", teams: 2, rosters: { 1: [], 2: [] } });
  await app.open("/waivers", { league });

  const scoreOf = (name: string) =>
    page.getByRole("listitem").filter({ hasText: name }).getByTitle("Score = value");
  // Gibbs 1000 + 1000 + 600 = 2600, Robinson 600 + 200 + 1000 = 1800, Smith-Njigba 200 + 600 + 200 = 1000.
  await expect(scoreOf("Jahmyr Gibbs")).toContainText("(100 val");
  await expect(scoreOf("Bijan Robinson")).toContainText("(69 val");
  await expect(scoreOf("Jaxon Smith-Njigba")).toContainText("(38 val");
});
