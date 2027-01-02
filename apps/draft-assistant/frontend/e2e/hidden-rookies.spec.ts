import { addDraft } from "./support/draft";
import { addLeague } from "./support/league";
import { playerNamed } from "./support/players";
import { expect, test } from "./support/test";

test("REQ-SRC-17: a rookie whom KTC does not list is in a rookie draft", async ({
  app,
  data,
  page,
}) => {
  const rookie = playerNamed(data, "Matt Hibner");
  const ktc = data.get<{ playerName: string }[]>("assets/ktc/players-superflex.json")!;
  expect(ktc.map((p) => p.playerName)).not.toContain(rookie.full_name);
  const league = addLeague(data, { superflex: true });
  addDraft(data, { league, kind: "rookie" });

  await app.open("/draft", { league });
  await page.getByPlaceholder("Search players").fill(rookie.full_name);

  await expect(page.getByRole("button", { name: rookie.full_name }).first()).toBeVisible();
});
