/**
 * fetch-ktc-players.mjs
 *
 * Builds the KTC dynasty value assets from KTC's public, server-rendered ranking pages.
 *
 * KTC no longer embeds the full player list (`var playersArray`) in the page; every
 * ranking page now renders 50 rows per `?page=N`. We read three page families per format:
 *
 *   /dynasty-rankings?page=N                      → overall rank, overall tier, value
 *   /dynasty-rankings/{qb,rb,wr,te}-rankings      → positional rank, positional tier
 *   /dynasty-rankings/rookie-rankings/{pos}-...   → rookie flag
 *
 * Output schema is unchanged (see KtcPlayer in ktc-rating.service.ts):
 *   src/assets/ktc/players-1qb.json, players-superflex.json, metadata.json
 *
 * Env:
 *   KTC_SYNC_STRICT=true   exit 1 when a format fails or looks incomplete
 *   KTC_DELAY_MS=500       pause between page requests (be polite)
 */
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const BASE = "https://keeptradecut.com";
const OUTPUT_DIR = resolve(__dirname, "../src/assets/ktc");
const STRICT = (process.env.KTC_SYNC_STRICT ?? "false").toLowerCase() === "true";
const DELAY_MS = Number(process.env.KTC_DELAY_MS ?? 500);
const MAX_PAGES = 25;
const MIN_EXPECTED_PLAYERS = 250;

const POSITIONS = ["qb", "rb", "wr", "te"];
const POSITION_IDS = { QB: 1, RB: 2, WR: 3, TE: 4, RDP: 5 };

const FORMATS = [
  { key: "1qb", format: 1, output: "players-1qb.json" },
  { key: "superflex", format: 2, output: "players-superflex.json" },
];

const HEADERS = {
  "user-agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 ff-da-sync",
  accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchHtml(url, retries = 2) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(20_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      return await res.text();
    } catch (error) {
      lastError = error;
      if (attempt < retries) await sleep(1000 * (attempt + 1));
    }
  }
  throw lastError;
}

const decode = (s) =>
  s
    .replace(/&amp;/g, "&")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .trim();

/** Parse the server-rendered `.onePlayer` rows of one ranking page. */
export function parseRankingRows(html) {
  const chunks = html.split('class="onePlayer"').slice(1);
  const rows = [];
  for (const chunk of chunks) {
    const link = chunk.match(/href="\/dynasty-rankings\/players\/([^"]+)"[^>]*>([^<]+)</);
    if (!link) continue;
    const slug = link[1];
    const idMatch = slug.match(/-(\d+)$/);
    const rank = Number(chunk.match(/class="rank-number">\s*<p>\s*(\d+)/)?.[1] ?? NaN);
    const team = chunk.match(/class="player-team">([^<]*)</)?.[1]?.trim() || null;
    const posText =
      chunk.match(/class="position-team">\s*<p class="position">([^<]+)</)?.[1]?.trim() ?? "";
    const posMatch = posText.match(/^([A-Z]+)\s*(\d+)?$/);
    const age = chunk.match(/([\d.]+)\s*y\.o\./)?.[1];
    const tier = chunk.match(/class="player-info">\s*<p[^>]*>\s*Tier\s*(\d+)/)?.[1];
    const value = chunk.match(/class="value">\s*<p>\s*(\d+)/)?.[1];
    if (!idMatch || !Number.isFinite(rank) || value === undefined) continue;
    rows.push({
      playerID: Number(idMatch[1]),
      slug,
      playerName: decode(link[2]),
      team,
      position: posMatch?.[1] ?? (posText || null),
      positionalRankText: posMatch?.[2] ? Number(posMatch[2]) : null,
      age: age ? Number(age) : null,
      rank,
      tier: tier ? Number(tier) : 0,
      value: Number(value),
    });
  }
  return rows;
}

/** Walk `?page=0..N` until a page brings no new player IDs. */
async function fetchAllPages(path, format, extraQuery = "") {
  const byId = new Map();
  let pages = 0;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const url = `${BASE}${path}?format=${format}&page=${page}${extraQuery}`;
    const rows = parseRankingRows(await fetchHtml(url));
    pages += 1;
    const fresh = rows.filter((r) => !byId.has(r.playerID));
    for (const r of fresh) byId.set(r.playerID, r);
    if (fresh.length === 0) break;
    await sleep(DELAY_MS);
  }
  return { rows: [...byId.values()], pages };
}

async function buildFormat({ key, format }) {
  const stats = { pages: 0 };

  const overall = await fetchAllPages("/dynasty-rankings", format, "&filters=QB|WR|RB|TE");
  stats.pages += overall.pages;

  const positional = new Map();
  for (const pos of POSITIONS) {
    const res = await fetchAllPages(`/dynasty-rankings/${pos}-rankings`, format);
    stats.pages += res.pages;
    for (const r of res.rows) positional.set(r.playerID, r);
  }

  const rookieIds = new Set();
  for (const pos of POSITIONS) {
    const res = await fetchAllPages(`/dynasty-rankings/rookie-rankings/${pos}-rankings`, format);
    stats.pages += res.pages;
    for (const r of res.rows) rookieIds.add(r.playerID);
  }

  // Union: overall list is the backbone; position pages fill anyone it missed.
  const merged = new Map();
  for (const r of overall.rows) merged.set(r.playerID, { base: r, overall: r });
  for (const [id, r] of positional) {
    if (!merged.has(id)) merged.set(id, { base: r, overall: null });
  }

  const players = [...merged.entries()].map(([id, { base, overall: o }]) => {
    const p = positional.get(id);
    const position = base.position ?? p?.position ?? "";
    return {
      playerName: base.playerName,
      playerID: id,
      slug: base.slug,
      position,
      positionID: POSITION_IDS[position] ?? 0,
      team: base.team,
      rookie: rookieIds.has(id),
      age: base.age,
      value: o?.value ?? p?.value ?? 0,
      rank: o?.rank ?? 0,
      positionalRank: p?.rank ?? o?.positionalRankText ?? 0,
      overallTier: o?.tier ?? 0,
      positionalTier: p?.tier ?? 0,
    };
  });

  // Players only found on position pages get an overall rank by value after the ranked ones.
  players.sort((a, b) => (a.rank || Infinity) - (b.rank || Infinity) || b.value - a.value);
  let next = Math.max(0, ...players.map((p) => p.rank)) + 1;
  for (const p of players) if (!p.rank) p.rank = next++;

  stats.count = players.length;
  stats.overall = overall.rows.length;
  stats.positional = positional.size;
  stats.rookies = rookieIds.size;
  console.log(`[ktc-sync] ${key}: ${JSON.stringify(stats)}`);
  return { players, stats };
}

async function writeJsonFile(path, data) {
  await writeFile(path, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

async function run() {
  await mkdir(OUTPUT_DIR, { recursive: true });
  const metadata = {
    source: "keeptradecut.com",
    generatedAt: new Date().toISOString(),
    formats: {},
  };
  const errors = [];

  for (const cfg of FORMATS) {
    try {
      const { players, stats } = await buildFormat(cfg);
      if (players.length < MIN_EXPECTED_PLAYERS) {
        throw new Error(
          `only ${players.length} players parsed (expected ≥ ${MIN_EXPECTED_PLAYERS})`,
        );
      }
      const outputPath = resolve(OUTPUT_DIR, cfg.output);
      await writeJsonFile(outputPath, players);
      metadata.formats[cfg.key] = { ...stats, output: cfg.output };
      console.log(`[ktc-sync] wrote ${players.length} players to ${outputPath}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[ktc-sync] failed format "${cfg.key}": ${message} (existing file kept)`);
      errors.push({ key: cfg.key, error: message });
    }
  }

  if (Object.keys(metadata.formats).length > 0) {
    await writeJsonFile(resolve(OUTPUT_DIR, "metadata.json"), metadata);
  }
  if (errors.length > 0 && STRICT) process.exitCode = 1;
}

if (process.argv[1] === __filename) {
  run().catch((error) => {
    console.error(`[ktc-sync] failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
