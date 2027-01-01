# 10. Browser tests run the production build with recorded data

Date: 2027-01-01

The Playwright tests block the deploy, so they may only fail when the app is broken. They open the
production build and answer every outside request, and every synced file under `assets/`, from small
files in `e2e/recordings`. A request without a recording fails the test.

- **One file per address**, found by its path. Parallel work adds files instead of editing one list.
- **Leagues and drafts are built in code** with invented people and IDs, because the repo is public.
  Only public player data is recorded, trimmed to about 235 players.
- **Synced files are replaced too**, because the deploy has fresh data, a laptop may have none, and
  the tests need the same numbers in both places.

## Considered Options

- **Live data**: fails when a website is down, and expected numbers change every day.
- **HAR files**: one large file per test that nobody can read or merge, full of real user data.

## Consequences

- A source that changes its format is not noticed here. The sync scripts and their tests cover that.
