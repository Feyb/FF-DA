import { addLeague } from "./support/league";
import { expect, test } from "./support/test";

test("REQ-TR-08: trades appear although the worker file cannot load", async ({
  app,
  data,
  page,
}) => {
  const league = addLeague(data);
  const blocked: string[] = [];
  await page.route(/\/worker-\w+\.js$/, (route) => {
    blocked.push(route.request().url());
    return route.fulfill({ status: 404, contentType: "text/html", body: "Not found" });
  });
  await app.open("/trades", { league });

  const trades = page.getByRole("main").getByText(/^Fair · /);
  await expect(trades.first()).toBeVisible();
  expect(blocked).toHaveLength(1);
});
