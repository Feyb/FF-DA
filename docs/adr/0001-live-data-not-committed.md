# Player data is fetched live or nightly, never committed

Bundled JSON snapshots went stale between manual syncs, so generated data under `src/assets/<source>/` is git-ignored. Sources whose APIs allow cross-origin requests (FantasyCalc, Flock, Sleeper) are called from the browser with the nightly asset as fallback (`liveFirst()` in `core/utils/live-data.util.ts`). Everything else (KTC scrape, FFC, nflverse, ESPN, CFBD, FantasyPros) is fetched by `scripts/sync-all.mjs` on every deploy and daily at 03:17 UTC, with the last good data kept in the GitHub Actions cache so one failing source never breaks a build.

## Considered Options

- **Proxy server (e.g. Cloudflare Worker) for fully live data** — rejected: KTC is scraped from public pages, so a proxy would hit KTC on every visit, and it adds a backend to run and secure.
- **KTC's internal player-pool endpoint** — not used; the public, server-rendered ranking pages (`/dynasty-rankings`, `/{pos}-rankings`, `/rookie-rankings/{pos}-rankings`, 50 rows per `?page=N`) give the same fields.

## Consequences

- Local development needs `pnpm draft-assistant:sync` once before `start`.
- The deploy workflow seeds the cache from commit `6c341b5` (last commit with committed data) if the cache is ever empty.
- Season years are derived from the date (`nflSeason`, `rookieClass`) in both `scripts/lib/season.mjs` and `core/utils/season.util.ts`; keep them in sync.
