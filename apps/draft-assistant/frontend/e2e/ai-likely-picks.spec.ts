import { addDraft } from "./support/draft";
import { addLeague } from "./support/league";
import { expect, test } from "./support/test";

interface SentRequest {
  system: { text: string }[];
  messages: { content: { text: string }[] }[];
}

test("REQ-AI-23, REQ-AI-25: a question carries the likely picks without user names", async ({
  app,
  data,
  page,
}) => {
  let sent = "";
  await page.route("https://api.anthropic.com/**", (route) => {
    sent = route.request().postData() ?? "";
    return route.fulfill({ status: 401, json: { type: "error", error: {} } });
  });
  const league = addLeague(data);
  addDraft(data, { league, picks: ["Jahmyr Gibbs"] });
  // Manager 2 has a history, everybody after him has none.
  for (const season of ["2025", "2024"]) {
    addDraft(data, { season, status: "complete", picks: ["Jahmyr Gibbs", "Amon-Ra St. Brown"] });
  }
  await app.open("/draft", {
    league,
    storage: { "ffda.ai.settings": { apiKey: "sk-ant-test", model: "claude-haiku-5-5" } },
  });
  const card = page.getByRole("region", { name: "Likely picks" });
  await expect(card).toContainText("No draft history");

  const question = page.getByRole("textbox", { name: "Ask the AI Assistant" });
  // Desktop has a section in the sidebar, the phone a button that opens the side panel.
  await page
    .locator("summary", { hasText: "AI Assistant" })
    .or(page.getByRole("button", { name: "Open AI Assistant" }))
    .click();
  await question.fill("Will he still be there?");
  await question.press("Enter");
  await expect.poll(() => sent).not.toBe("");

  const request = JSON.parse(sent) as SentRequest;
  const contextText = request.messages.at(-1)!.content[0].text;
  const context = JSON.parse(contextText.replace(/<\/?draft_context>/g, ""));
  const [first, second] = context.likelyPicks;
  expect(first).toMatchObject({ pick: 2, slot: 2, drafts: 2 });
  expect(first.players).toHaveLength(5);
  expect(second).toMatchObject({ pick: 3, slot: 3, drafts: 0 });
  expect(second.players).toHaveLength(5);
  expect(contextText).not.toContain("Manager ");
  for (const user of league.users) expect(contextText).not.toContain(user.user_id);
  expect(request.system[0].text).toContain("likelyPicks");
});
