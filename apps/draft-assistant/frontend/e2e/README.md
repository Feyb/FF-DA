# Browser tests

The root README explains how to run and debug them. This file explains how to write one.

```ts
import { addDraft } from "./support/draft";
import { addLeague } from "./support/league";
import { expect, test } from "./support/test";

test("REQ-XX-01: a picked player leaves the likely picks", async ({ app, data, page }) => {
  const league = addLeague(data, { superflex: true, rosters: { 1: ["Josh Allen"] } });
  const draft = addDraft(data, { league, picks: ["Jahmyr Gibbs"] });
  await app.open("/draft", { league });

  draft.pick("Bijan Robinson"); // the page sees it at its next poll
});
```

- Players are named, never written as IDs. A name that is not recorded gives an error.
- Manager 1 is the user, owns roster 1 and drafts first.
- `addDraft` without a league is a draft of the same managers somewhere else, for draft history.
- A mock draft with a league reads the draft history of its managers. Use `addMockLeague` from
  `support/mock.ts`, or `addDraftHistory`; otherwise the test fails with "no recording".
- `app.open(path, { storage: { key: value } })` sets saved choices. Without `league` the app is
  signed out. A reload keeps what the app has stored.

## What the outside world answers

| Call                                  | Effect                                             |
| ------------------------------------- | -------------------------------------------------- |
| `data.set(address, body)`             | answers with this body                             |
| `data.change(address, (body) => ...)` | starts from the recording                          |
| `data.fail(address, status)`          | answers with an error, 500 by default              |
| `data.requestsTo(address)`            | how often the app asked                            |
| `rankedRows(data, names, fields)`     | rows for a ranking file, in the order of the names |

An address is a full URL or a synced file such as `assets/ktc/players-1qb.json`. An address without
a query counts for every query.

## Adding a recording

Put the answer into `recordings/<host>/<path>.json`, or `recordings/assets/...` for a synced file.
Write `__` for the `?` of a query. Nothing has to be registered.

Keep only the players in `recordings/api.sleeper.app/v1/players/nfl.json` and the fields the app
reads, one row per line. Never record a real user, league or draft: build those in code.

The ESPN news are invented, in the shape that the app's `EspnNewsResponse` describes.

## Adding a helper

Put it into its own file in `support/`, as a function that takes `data` first, like `addLeague`.

## Time

The app sees 1 January 2027, 12:00 UTC, and the clock runs on from there. Another date:
`test.use({ now: "2026-08-20T12:00:00Z" })`. To skip waiting: `await page.clock.fastForward("05:00")`.
