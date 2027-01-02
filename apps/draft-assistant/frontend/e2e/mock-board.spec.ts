import { addMockLeague, MockDraft } from "./support/mock";
import { expect, test } from "./support/test";

test("REQ-MD-17: all teams fit the page, or one team shows at a time", async ({
  app,
  data,
  page,
}, testInfo) => {
  await app.open("/mock-draft", { league: addMockLeague(data) });
  const mock = new MockDraft(page);
  await mock.choose({ mode: "Startup / Dynasty", slot: 5, rounds: 14 });
  await mock.start();
  await mock.draftToTheEnd(14);

  const board = page.locator("app-mock-board-grid");
  await board.scrollIntoViewIfNeeded();
  expect(await mock.overflow()).toBeLessThanOrEqual(0);

  if (testInfo.project.name === "phone") {
    await expect(mock.teamPicker.locator("option:checked")).toHaveText("5. You");
    const picks = board.getByRole("listitem");
    await expect(picks).toHaveCount(14);
    await expect(picks.first()).toContainText("· 5");
    await mock.teamPicker.selectOption({ label: "1. Manager 2" });
    await expect(picks.first()).toContainText("· 1");
    return;
  }

  await expect(mock.teamPicker).toHaveCount(0);
  const last = board.getByTitle("Manager 12", { exact: true });
  const lastBox = (await last.boundingBox())!;
  const boardBox = (await board.boundingBox())!;
  expect(lastBox.x + lastBox.width).toBeLessThanOrEqual(boardBox.x + boardBox.width + 1);

  await board.getByText("R14").scrollIntoViewIfNeeded();
  await page.mouse.wheel(0, 2000);
  await expect(last).toBeInViewport();
  await expect(page.getByText("Draft complete")).not.toBeInViewport();
  const atHeader = await last.evaluate((header) => {
    const { x, y, width, height } = header.getBoundingClientRect();
    return header.contains(document.elementFromPoint(x + width / 2, y + height / 2));
  });
  expect(atHeader).toBe(true);
});
