import { addDraft } from "./support/draft";
import { addLeague } from "./support/league";
import { playerNamed } from "./support/players";
import { expect, test } from "./support/test";

test("REQ-SRC-16: a player on injured reserve is in the draft rankings", async ({
  app,
  data,
  page,
}) => {
  const player = playerNamed(data, "Lamar Jackson");
  expect(player.status).toBe("Inactive");
  const league = addLeague(data, { superflex: true });
  addDraft(data, { league });

  await app.open("/draft", { league });
  await page.getByPlaceholder("Search players").fill(player.full_name);

  await expect(page.getByRole("button", { name: player.full_name }).first()).toBeVisible();
});
