# FF-DA — Fantasy Football Draft Assistant

<p align="center"><img src="apps/draft-assistant/frontend/src/assets/logo.png" alt="FF-DA logo" width="180" /></p>

A monorepo containing the Fantasy Football Draft Assistant web app built with Angular.

## Development

### Prerequisites

- Node.js ≥ 20
- pnpm ≥ 9 (`npm install -g pnpm`)

### Install dependencies

```bash
pnpm install
```

### Data

Player data (KTC, Flock, FantasyCalc, FFC, FantasyPros, Sleeper stats and ADP, nflverse, ESPN, CFBD) is **not committed**.
It is fetched by `apps/draft-assistant/frontend/scripts/sync-all.mjs` into `src/assets/<source>/` (git-ignored).

```bash
pnpm draft-assistant:sync            # fetch all sources (~2 min)
node apps/draft-assistant/frontend/scripts/sync-all.mjs ktc flock   # only some sources
```

A failing source keeps its previous files; the runner prints a per-source summary.
Optional key (env or GitHub Secrets): `CFBD_API_KEY`.

### Run locally

```bash
pnpm draft-assistant:sync   # first time, or when you want fresh data
pnpm draft-assistant:start
```

### Browser tests

Playwright opens the production build in Chromium, on phone (390 x 844) and desktop (1280 x 800).
All outside data comes from `apps/draft-assistant/frontend/e2e/recordings`, so no sync is needed.

```bash
pnpm --dir apps/draft-assistant/frontend exec playwright install chromium   # once
pnpm draft-assistant:e2e              # build and run all tests
pnpm draft-assistant:e2e:ci           # run again without a new build
```

No network is needed after the install. `draft-assistant:e2e` builds like the deploy, but leaves the
web fonts as a link, because Angular would otherwise download them for each build.

To look for the cause of a failure, work in `apps/draft-assistant/frontend`:

```bash
pnpm e2e:ci smoke.spec.ts -g "Trades" --project phone   # one test
pnpm e2e:ci -g "Trades" --debug                         # step through it in the inspector
pnpm e2e:ci -g "Trades" --trace on                      # record every step
pnpm exec playwright show-report                        # open the last report, with its traces
```

"The app asked for data that has no recording" means a request was not recorded. The message names
the file to add. `e2e/README.md` explains recordings and how to write a test.

When a test fails in the Deploy workflow, the site stays as it is. Download `playwright-report` from
the run's page, unzip it and open it with `pnpm exec playwright show-report <folder>`.

### Build

```bash
pnpm draft-assistant:build
```

---

## Deploy / Pages

### Deployment method

The site is deployed to **GitHub Pages** via **GitHub Actions** using the official [`actions/deploy-pages`](https://github.com/actions/deploy-pages) action.

### How it works

Changes reach `main` through pull requests that merge themselves once the **Check pull request** workflow (`.github/workflows/pull-request.yml`) passes. Run the same checks locally with `pnpm check` (about 20 seconds) or `pnpm check:full` (adds the browser tests, about 2 minutes).

1. On every push to `main`, **daily at 03:17 UTC**, or via manual `workflow_dispatch`, the **Deploy** workflow (`.github/workflows/deploy-pages.yml`) runs:
   - Installs dependencies with `pnpm`.
   - Restores the last good data from the Actions cache, fetches all sources fresh (`sync-all.mjs`) and saves the result back to the cache. Failed sources fall back to their cached data and show up as warnings in the run summary.
   - Builds the Angular app with `--base-href /FF-DA/` so all asset and route paths are relative to the project sub-path.
   - Runs the browser tests against the build. A failure stops the deploy.
   - Checks the format and the code style and runs the unit tests in a job of its own. A failure stops the deploy too.
   - Uploads the build output as a Pages artifact.
   - Deploys the artifact to GitHub Pages.
2. The **Probe data sources** workflow (`.github/workflows/probe-sources.yml`, manual) checks whether the scraped sources (KTC, Flock) are reachable from GitHub runners.

### Required repository settings

In **Settings → Pages**:

- **Source**: `GitHub Actions` (not a branch).

In **Settings → General → Pull Requests**: turn on **Allow auto-merge**.

In **Settings → Rules → Rulesets**: a rule for `main` that requires a pull request (0 approvals) and the status check `ready-to-merge`.

The workflow requires the following repository permissions (already configured in the workflow file):

- `pages: write`
- `id-token: write`

### Expected public URL

```
https://feyb.github.io/FF-DA/
```
