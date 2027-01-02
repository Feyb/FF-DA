import type { Locator, Page } from "@playwright/test";
import { addDraft } from "./support/draft";
import { addLeague } from "./support/league";
import { allPlayers } from "./support/players";
import { expect, test } from "./support/test";

const card = (page: Page) => page.getByRole("region", { name: "Likely picks" });
const row = (page: Page, manager: string) =>
  card(page).getByRole("button", { name: new RegExp(`^\\d+\\.\\d+ ${manager}\\b`) });
const hintsOf = (page: Page, manager: string) =>
  card(page)
    .getByRole("list", { name: `Likely picks of ${manager}`, exact: true })
    .getByRole("listitem");

async function percentages(hints: Locator): Promise<number[]> {
  return (await hints.allInnerTexts()).map((text) => Number(/(\d+)%/.exec(text)![1]));
}

test("REQ-LP-08: a tap on the manager on the clock shows 5 likely picks with chance and reason", async ({
  app,
  data,
  page,
}) => {
  const league = addLeague(data);
  addDraft(data, { league, picks: ["Jahmyr Gibbs"] });
  await app.open("/draft", { league });

  await expect(row(page, "Manager 2")).toContainText("On the clock");
  await row(page, "Manager 2").click();

  const hints = hintsOf(page, "Manager 2");
  await expect(hints).toHaveCount(5);
  for (const hint of await hints.all()) {
    await expect(hint).toContainText(/Usually drafted around pick \d+|Open starting spot at/);
  }
  const chances = await percentages(hints);
  expect(chances).toEqual(chances.toSorted((a, b) => b - a));
  expect(chances.reduce((a, b) => a + b)).toBeLessThanOrEqual(100);
  const overflow = () =>
    page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
  expect(await overflow()).toBeLessThanOrEqual(0);
});

test("REQ-LP-09: a picked player leaves all hints and the next manager is on the clock", async ({
  app,
  data,
  page,
}) => {
  const league = addLeague(data);
  const draft = addDraft(data, { league, picks: ["Jahmyr Gibbs"] });
  await app.open("/draft", { league });
  await row(page, "Manager 2").click();
  await expect(hintsOf(page, "Manager 2")).toHaveCount(5);
  const first = await hintsOf(page, "Manager 2").first().innerText();
  const name = allPlayers(data).find((player) => first.includes(player.full_name))!.full_name;
  await expect(row(page, "Manager 3")).toContainText("%");

  draft.pick(name);

  await expect(row(page, "Manager 2")).toHaveCount(0);
  await expect(row(page, "Manager 3")).toContainText("On the clock");
  await expect(hintsOf(page, "Manager 3")).toHaveCount(5);
  await card(page)
    .getByRole("button", { name: /Show all \d+ picks/ })
    .click();
  await expect(card(page)).not.toContainText(name);
});

test("REQ-LP-04, REQ-LP-10: the hints use the draft history and say who has none", async ({
  app,
  data,
  page,
}) => {
  const league = addLeague(data);
  addDraft(data, { league, picks: ["Jahmyr Gibbs"] });
  // Manager 2 picks second and takes the same player in three of four drafts.
  for (const season of ["2025", "2024", "2023"]) {
    addDraft(data, { season, status: "complete", picks: ["Jahmyr Gibbs", "Amon-Ra St. Brown"] });
  }
  addDraft(data, {
    season: "2022",
    status: "complete",
    picks: ["Amon-Ra St. Brown", "Jahmyr Gibbs"],
  });
  await app.open("/draft", { league });

  await expect(row(page, "Manager 3")).toContainText("No draft history");
  await expect(row(page, "Manager 2")).not.toContainText("No draft history");
  await row(page, "Manager 2").click();
  await expect(hintsOf(page, "Manager 2").filter({ hasText: "Amon-Ra St. Brown" })).toContainText(
    "Took him in 3 of 4 drafts",
  );
  await row(page, "Manager 3").click();
  await expect(hintsOf(page, "Manager 3")).toHaveCount(5);
  await expect(hintsOf(page, "Manager 3").filter({ hasText: "drafts" })).toHaveCount(0);
});

test("REQ-LP-07: a traded pick shows the hints of its new owner", async ({ app, data, page }) => {
  const league = addLeague(data);
  addDraft(data, {
    league,
    picks: ["Jahmyr Gibbs", "Bijan Robinson"],
    tradedPicks: [{ season: "2026", round: 1, roster_id: 3, previous_owner_id: 3, owner_id: 5 }],
  });
  for (const season of ["2025", "2024"]) {
    const picks = [
      "Jahmyr Gibbs",
      "Bijan Robinson",
      "Ja'Marr Chase",
      "Josh Allen",
      "Amon-Ra St. Brown",
    ];
    addDraft(data, { season, status: "complete", picks });
  }
  await app.open("/draft", { league });

  const onClock = card(page).getByRole("button", { name: /On the clock/ });
  await expect(onClock).toContainText("1.03");
  await expect(onClock).toContainText("Manager 5");
  await onClock.click();
  await expect(
    hintsOf(page, "Manager 5").filter({ hasText: "Took him in 2 of 2 drafts" }),
  ).toContainText("Amon-Ra St. Brown");
});
