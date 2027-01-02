import type { Page } from "@playwright/test";
import { Board } from "./support/board";
import { addDraft } from "./support/draft";
import { addLeague } from "./support/league";
import { playerNamed } from "./support/players";
import { expect, test } from "./support/test";

const panel = (page: Page, name: string) => page.getByRole("complementary", { name });
const isPhone = (page: Page) => page.viewportSize()!.width < 768;

const expectNoBackdrop = (page: Page) =>
  expect(page.locator(".cdk-overlay-backdrop")).toHaveCount(0);

test("REQ-PS-02: a player replaces the open manager profile in the draft", async ({
  app,
  data,
  page,
}) => {
  const league = addLeague(data);
  addDraft(data, { league });
  const { player_id } = playerNamed(data, "Bijan Robinson");
  data.set(`https://api.sleeper.com/stats/nfl/player/${player_id}`, {});
  await app.open("/draft", { league });
  const manager = page.getByRole("button", { name: "Draft habits of Manager 2:" });

  await manager.click();
  await expect(panel(page, "Manager profile").getByRole("heading", { level: 2 })).toHaveText(
    "Manager 2",
  );
  await expectNoBackdrop(page);

  // On a phone the panel covers the list.
  if (isPhone(page)) await page.keyboard.press("Escape");
  await new Board(page).rows.filter({ hasText: "Bijan Robinson" }).click();
  await expect(
    panel(page, "Player details").getByRole("heading", { name: "Bijan Robinson" }),
  ).toBeVisible();
  await expect(panel(page, "Manager profile")).toHaveCount(0);

  if (isPhone(page)) await page.keyboard.press("Escape");
  await manager.click();
  await expect(panel(page, "Manager profile")).toBeVisible();
  await expect(panel(page, "Player details")).toHaveCount(0);
});

test("REQ-PS-01: Following and player news share the side panel on the News page", async ({
  app,
  data,
  page,
}) => {
  const league = addLeague(data);
  await app.open("/news", { league });

  await page.getByRole("button", { name: /^Following/ }).click();
  await expect(panel(page, "Following").getByRole("heading", { level: 2 })).toBeVisible();
  await expectNoBackdrop(page);

  if (isPhone(page)) await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Saquon Barkley" }).first().click();
  const news = panel(page, "Player news");
  await expect(news.getByRole("heading", { name: "Saquon Barkley" })).toBeVisible();
  await expect(news.getByText("Sample article about Saquon Barkley")).toBeVisible();
  await expect(panel(page, "Following")).toHaveCount(0);
});
