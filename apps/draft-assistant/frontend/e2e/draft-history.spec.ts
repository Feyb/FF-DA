import { addDraft } from "./support/draft";
import { addLeague, managerId } from "./support/league";
import { SLEEPER } from "./support/players";
import { expect, test } from "./support/test";

const picksOf = (draft: { info: { draft_id: string } }) =>
  `${SLEEPER}/draft/${draft.info.draft_id}/picks`;
const listOf = (manager: number, season = "2025") =>
  `${SLEEPER}/user/${managerId(manager)}/drafts/nfl/${season}`;

test("REQ-HIST-05, REQ-HIST-07: finished drafts are loaded again only after they were deleted", async ({
  app,
  data,
  page,
}) => {
  const league = addLeague(data);
  addDraft(data, { league });
  const picks = ["Jahmyr Gibbs", "Bijan Robinson"];
  const shared = addDraft(data, { season: "2025", status: "complete", picks });
  const auction = addDraft(data, { season: "2024", status: "complete", type: "auction", picks });
  const status = page.getByText("Draft history: 1 finished draft of these managers");

  await app.open("/draft", { league });
  await expect(status).toBeVisible();
  expect(data.requestsTo(picksOf(shared))).toBe(1);
  expect(data.requestsTo(picksOf(auction))).toBe(0);
  expect(data.requestsTo(listOf(2))).toBe(1);

  await page.reload();
  await expect(status).toBeVisible();
  expect(data.requestsTo(picksOf(shared))).toBe(1);
  expect(data.requestsTo(listOf(2))).toBe(1);

  await page.getByRole("button", { name: "Delete draft history" }).click();
  await expect(page.getByText("Draft history deleted.")).toBeVisible();
  await page.reload();
  await expect(status).toBeVisible();
  expect(data.requestsTo(picksOf(shared))).toBe(2);
  expect(data.requestsTo(listOf(2))).toBe(2);
});

test("REQ-HIST-06: the board works when the draft history fails", async ({ app, data, page }) => {
  const league = addLeague(data);
  const draft = addDraft(data, { league });
  for (const { user_id } of league.users) {
    for (let season = 2017; season <= 2027; season++) {
      data.fail(`${SLEEPER}/user/${user_id}/drafts/nfl/${season}`);
    }
  }

  await app.open("/draft", { league });
  await expect(page.getByText("Draft history could not be loaded.")).toBeVisible();

  const board = page.getByRole("region", { name: "Draft board" });
  await expect(board.getByText("Gibbs")).toHaveCount(0);
  draft.pick("Jahmyr Gibbs");
  await expect(board.getByText("Gibbs").first()).toBeVisible();
});
