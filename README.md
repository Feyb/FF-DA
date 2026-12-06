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

Player data (KTC, Flock, FantasyCalc, FFC, FantasyPros, Sleeper stats, nflverse, ESPN, CFBD) is **not committed**.
It is fetched by `apps/draft-assistant/frontend/scripts/sync-all.mjs` into `src/assets/<source>/` (git-ignored).

```bash
pnpm draft-assistant:sync            # fetch all sources (~2 min)
node apps/draft-assistant/frontend/scripts/sync-all.mjs ktc flock   # only some sources
```

A failing source keeps its previous files; the runner prints a per-source summary.
Optional keys (env or GitHub Secrets): `CFBD_API_KEY`, `FANTASYPROS_API_KEY`.

### Run locally

```bash
pnpm draft-assistant:sync   # first time, or when you want fresh data
pnpm draft-assistant:start
```

### Build

```bash
pnpm draft-assistant:build
```

---

## Deploy / Pages

### Deployment method

The site is deployed to **GitHub Pages** via **GitHub Actions** using the official [`actions/deploy-pages`](https://github.com/actions/deploy-pages) action.

### How it works

1. On every push to `main`, **daily at 03:17 UTC**, or via manual `workflow_dispatch`, the **Deploy** workflow (`.github/workflows/deploy-pages.yml`) runs:
   - Installs dependencies with `pnpm`.
   - Restores the last good data from the Actions cache, fetches all sources fresh (`sync-all.mjs`) and saves the result back to the cache. Failed sources fall back to their cached data and show up as warnings in the run summary.
   - Builds the Angular app with `--base-href /FF-DA/` so all asset and route paths are relative to the project sub-path.
   - Uploads the build output as a Pages artifact.
   - Deploys the artifact to GitHub Pages.
2. The **Probe data sources** workflow (`.github/workflows/probe-sources.yml`, manual) checks whether the scraped sources (KTC, Flock) are reachable from GitHub runners.

### Required repository settings

In **Settings → Pages**:
- **Source**: `GitHub Actions` (not a branch).

The workflow requires the following repository permissions (already configured in the workflow file):
- `pages: write`
- `id-token: write`

### Expected public URL

```
https://feyb.github.io/FF-DA/
```
