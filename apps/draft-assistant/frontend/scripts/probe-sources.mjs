/**
 * probe-sources.mjs
 *
 * One-shot reachability probe for the "hard" data sources (scraped / login-gated)
 * when called from a GitHub-hosted runner (datacenter IP).
 *
 * Writes nothing to disk except the GitHub step summary. Never prints secrets,
 * cookies or tokens.
 *
 * Env (all optional):
 *   FLOCK_EMAIL, FLOCK_PASSWORD   – Flock login (GitHub Secrets)
 *   FLOCK_LOGIN_URL               – override login endpoint
 *   GITHUB_STEP_SUMMARY           – set automatically by GitHub Actions
 */
import { appendFile, mkdir, writeFile } from "node:fs/promises";

const DUMP_DIR = process.env.PROBE_DUMP_DIR ?? "";

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const SCRIPT_UA_KTC = "ff-draft-assistant-cache-sync/1.0";
const SCRIPT_UA_FLOCK = "ff-draft-assistant-flock-sync/1.0";

const YEAR_NOW = new Date().getFullYear();
const FLOCK_LOGIN_URL = process.env.FLOCK_LOGIN_URL ?? "https://flockfantasy.com/api/auth/login";

const results = [];

/** Headers that reveal bot protection / CDN without leaking anything sensitive. */
function protectionHints(res) {
  const hints = [];
  const server = res.headers.get("server");
  if (server) hints.push(`server=${server}`);
  if (res.headers.get("cf-ray")) hints.push("cloudflare");
  if (res.headers.get("cf-mitigated"))
    hints.push(`cf-mitigated=${res.headers.get("cf-mitigated")}`);
  if (res.headers.get("x-amzn-waf-action")) hints.push("aws-waf");
  if (res.headers.get("x-vercel-id")) hints.push("vercel");
  return hints.join(", ");
}

function looksLikeChallenge(body) {
  return /just a moment|cf-chl|challenge-platform|captcha|attention required|access denied/i.test(
    body,
  );
}

function safeSnippet(body) {
  return body.replace(/\s+/g, " ").slice(0, 160).replace(/\|/g, "\\|");
}

async function timedFetch(url, options = {}) {
  const started = Date.now();
  const res = await fetch(url, {
    ...options,
    redirect: "manual",
    signal: AbortSignal.timeout(20_000),
  });
  const body = await res.text();
  return { res, body, ms: Date.now() - started };
}

function record(source, test, outcome, detail) {
  results.push({ source, test, outcome, detail });
  console.log(`[probe] ${outcome.padEnd(4)} ${source} | ${test} | ${detail}`);
}

// ---------------------------------------------------------------- KTC (scrape)

function ktcDiag(body) {
  const vars = [...body.matchAll(/var\s+(\w+)\s*=\s*[[{]/g)].map((m) => m[1]).slice(0, 15);
  const jsonScripts = (body.match(/<script[^>]+type="application\/(?:ld\+)?json"/g) ?? []).length;
  const apiUrls = [
    ...new Set(
      body.match(/["'](\/api\/[^"'?]+|https:\/\/[a-z.]*keeptradecut\.com\/api[^"'?]*)/g) ?? [],
    ),
  ].slice(0, 10);
  const pid = body.indexOf("playerID");
  const around =
    pid === -1
      ? ""
      : `, near playerID: ${safeSnippet(body.slice(Math.max(0, pid - 120), pid + 40))}`;
  return `bytes=${body.length}, playerID=${(body.match(/playerID/g) ?? []).length}, vars=[${vars.join(",")}], jsonScripts=${jsonScripts}, api=[${apiUrls.join(",")}]${around}`;
}

function countKtcPlayers(html) {
  // KTC renders 50 server-side rows per ?page=N (see fetch-ktc-players.mjs).
  const rows = (html.match(/class="onePlayer"/g) ?? []).length;
  return rows || null;
}

async function probeKtc() {
  const variants = [
    { label: "script UA", ua: SCRIPT_UA_KTC },
    { label: "browser UA", ua: BROWSER_UA },
  ];
  for (const format of [1, 2]) {
    const url = `https://keeptradecut.com/dynasty-rankings?filters=QB|WR|RB|TE&format=${format}`;
    for (const v of variants) {
      const test = `format=${format === 1 ? "1QB" : "SF"}, ${v.label}`;
      try {
        const { res, body, ms } = await timedFetch(url, {
          headers: { "user-agent": v.ua, accept: "text/html,*/*;q=0.8" },
        });
        const count = res.ok ? countKtcPlayers(body) : null;
        if (DUMP_DIR && v.label === "browser UA") {
          await mkdir(DUMP_DIR, { recursive: true });
          await writeFile(`${DUMP_DIR}/ktc-format-${format}.html`, body);
        }
        const hints = protectionHints(res);
        if (res.ok && count) {
          record("KTC", test, "OK", `HTTP ${res.status}, ${count} players, ${ms} ms, ${hints}`);
        } else if (looksLikeChallenge(body)) {
          record("KTC", test, "BLOCK", `HTTP ${res.status}, bot challenge page, ${hints}`);
        } else {
          record(
            "KTC",
            test,
            "FAIL",
            `HTTP ${res.status}, no ranking rows, ${hints}, ${ktcDiag(body)}`,
          );
        }
      } catch (e) {
        record("KTC", test, "FAIL", `network error: ${e.message}`);
      }
    }
  }
}

// ---------------------------------------------------------------- Flock (login + API)

function flockRankingsUrl(format, year) {
  return `https://api.flockfantasy.com/rankings?format=${format}&pickType=hybrid&year=${year}`;
}

function countFlock(body) {
  try {
    const json = JSON.parse(body);
    if (Array.isArray(json)) return json.length;
    for (const key of ["data", "rankings", "players", "items"]) {
      if (Array.isArray(json?.[key])) return json[key].length;
    }
    return 0;
  } catch {
    return null;
  }
}

async function flockGet(test, url, cookie) {
  const headers = { accept: "application/json,text/plain,*/*", "user-agent": SCRIPT_UA_FLOCK };
  if (cookie) headers.cookie = cookie;
  try {
    const { res, body, ms } = await timedFetch(url, { headers });
    const count = res.ok ? countFlock(body) : null;
    const hints = protectionHints(res);
    if (res.ok && count) {
      record("Flock", test, "OK", `HTTP ${res.status}, ${count} rows, ${ms} ms, ${hints}`);
    } else if (looksLikeChallenge(body)) {
      record("Flock", test, "BLOCK", `HTTP ${res.status}, bot challenge page, ${hints}`);
    } else {
      record(
        "Flock",
        test,
        res.ok ? "WARN" : "FAIL",
        `HTTP ${res.status}, rows=${count}, ${hints}, body: ${safeSnippet(body)}`,
      );
    }
  } catch (e) {
    record("Flock", test, "FAIL", `network error: ${e.message}`);
  }
}

async function flockLogin(email, password) {
  const attempts = [
    { label: "json", type: "application/json", body: JSON.stringify({ email, password }) },
    {
      label: "form",
      type: "application/x-www-form-urlencoded",
      body: new URLSearchParams({ email, password }).toString(),
    },
  ];
  for (const a of attempts) {
    try {
      const { res, body } = await timedFetch(FLOCK_LOGIN_URL, {
        method: "POST",
        headers: {
          accept: "application/json,text/plain,*/*",
          "user-agent": SCRIPT_UA_FLOCK,
          "content-type": a.type,
        },
        body: a.body,
      });
      const setCookies = res.headers.getSetCookie?.() ?? [];
      const hints = protectionHints(res);
      if (setCookies.length && res.status < 400) {
        // Only cookie names are logged, never values.
        const names = setCookies.map((c) => c.split("=")[0]).join(", ");
        record(
          "Flock",
          `login (${a.label})`,
          "OK",
          `HTTP ${res.status}, cookies: ${names}, ${hints}`,
        );
        return setCookies.map((c) => c.split(";")[0]).join("; ");
      }
      const outcome = looksLikeChallenge(body) ? "BLOCK" : "FAIL";
      // Don't echo the body on 2xx (could contain a token); safe on errors.
      const detail = res.status >= 400 ? `, body: ${safeSnippet(body)}` : ", no set-cookie";
      record("Flock", `login (${a.label})`, outcome, `HTTP ${res.status}, ${hints}${detail}`);
    } catch (e) {
      record("Flock", `login (${a.label})`, "FAIL", `network error: ${e.message}`);
    }
  }
  return null;
}

async function probeFlock() {
  // 1) Is the API reachable at all and does it need auth?
  await flockGet(`ONEQB ${YEAR_NOW} (no auth)`, flockRankingsUrl("ONEQB", YEAR_NOW));
  await flockGet(`ONEQB ${YEAR_NOW - 1} (no auth)`, flockRankingsUrl("ONEQB", YEAR_NOW - 1));

  // 2) Login path from a datacenter IP
  const email = process.env.FLOCK_EMAIL;
  const password = process.env.FLOCK_PASSWORD;
  if (!email || !password) {
    record("Flock", "login", "SKIP", "FLOCK_EMAIL / FLOCK_PASSWORD secrets not set");
    return;
  }
  const cookie = await flockLogin(email, password);
  if (!cookie) return;

  // 3) Authenticated fetches for every format the sync uses
  for (const f of ["ONEQB", "SUPERFLEX"]) {
    await flockGet(`${f} ${YEAR_NOW} (auth)`, flockRankingsUrl(f, YEAR_NOW), cookie);
  }
  for (const f of ["PROSPECTS", "PROSPECTS_SF"]) {
    await flockGet(`${f} ${YEAR_NOW + 1} (auth)`, flockRankingsUrl(f, YEAR_NOW + 1), cookie);
  }
}

// ---------------------------------------------------------------- CORS (can the browser call it directly?)

const APP_ORIGIN = "https://feyb.github.io";
const CORS_TARGETS = [
  ["Sleeper", "https://api.sleeper.app/v1/players/nfl/trending/add?limit=1"],
  [
    "FantasyCalc",
    "https://api.fantasycalc.com/values/current?isDynasty=true&numQbs=1&numTeams=12&ppr=0.5",
  ],
  ["FFC", `https://fantasyfootballcalculator.com/api/v1/adp/half-ppr?teams=12&year=${YEAR_NOW}`],
  ["Flock", `https://api.flockfantasy.com/rankings?format=ONEQB&pickType=hybrid&year=${YEAR_NOW}`],
];

async function probeCors() {
  for (const [source, url] of CORS_TARGETS) {
    try {
      const res = await fetch(url, {
        headers: { origin: APP_ORIGIN },
        signal: AbortSignal.timeout(20_000),
      });
      await res.arrayBuffer();
      const allow = res.headers.get("access-control-allow-origin");
      const ok = res.ok && (allow === "*" || allow === APP_ORIGIN);
      record(
        source,
        "CORS from feyb.github.io",
        ok ? "OK" : "FAIL",
        `HTTP ${res.status}, allow-origin=${allow ?? "none"}`,
      );
    } catch (e) {
      record(source, "CORS from feyb.github.io", "FAIL", `network error: ${e.message}`);
    }
  }
}

// ---------------------------------------------------------------- Sleeper stats shape (for the player stats panel)

const SAMPLE_IDS = ["4984", "6794", "4866", "4217"]; // Allen, Jefferson, Barkley, Kittle

function describe(obj) {
  if (!obj || typeof obj !== "object") return JSON.stringify(obj);
  return Object.entries(obj)
    .map(([k, v]) => `${k}=${typeof v === "object" ? JSON.stringify(v) : v}`)
    .join(" ");
}

async function probeSleeperStats() {
  const year = YEAR_NOW - 1;
  const targets = [
    ["v1 weekly", `https://api.sleeper.app/v1/stats/nfl/regular/${year}/5`],
    ["v1 season", `https://api.sleeper.app/v1/stats/nfl/regular/${year}`],
    [
      "com weekly",
      `https://api.sleeper.com/stats/nfl/${year}/5?season_type=regular&position[]=QB&position[]=WR&position[]=RB&position[]=TE`,
    ],
    ["com season", `https://api.sleeper.com/stats/nfl/${year}?season_type=regular&position[]=WR`],
    [
      "com player",
      `https://api.sleeper.com/stats/nfl/player/6794?season_type=regular&season=${year}&grouping=week`,
    ],
  ];
  for (const [label, url] of targets) {
    try {
      const res = await fetch(url, {
        headers: { origin: APP_ORIGIN },
        signal: AbortSignal.timeout(30_000),
      });
      const allow = res.headers.get("access-control-allow-origin");
      const text = await res.text();
      let data;
      try {
        data = JSON.parse(text);
      } catch {
        data = null;
      }
      console.log(
        `\n=== Sleeper stats ${label}: HTTP ${res.status}, ${text.length} bytes, allow-origin=${allow}`,
      );
      if (Array.isArray(data)) {
        console.log(`array length ${data.length}`);
        const hits = data.filter((d) => SAMPLE_IDS.includes(String(d?.player_id))).slice(0, 2);
        for (const d of hits.length ? hits : data.slice(0, 1)) {
          const { stats, player, ...rest } = d;
          console.log("row:", describe(rest));
          console.log("stats:", describe(stats));
          if (player) console.log("player keys:", Object.keys(player).join(","));
        }
      } else if (data && typeof data === "object") {
        const keys = Object.keys(data);
        console.log(`object with ${keys.length} keys, e.g. ${keys.slice(0, 5).join(",")}`);
        const id = SAMPLE_IDS.find((i) => data[i]) ?? keys[0];
        console.log(`sample ${id}:`, describe(data[id]));
      } else {
        console.log(text.slice(0, 300));
      }
      record(
        "Sleeper stats",
        label,
        res.ok ? "OK" : "FAIL",
        `HTTP ${res.status}, allow-origin=${allow ?? "none"}`,
      );
    } catch (e) {
      record("Sleeper stats", label, "FAIL", `network error: ${e.message}`);
    }
  }
}

// ---------------------------------------------------------------- report

async function writeSummary() {
  const icon = { OK: "✅", WARN: "⚠️", FAIL: "❌", BLOCK: "🛑", SKIP: "⏭️" };
  const lines = [
    "## Data source probe",
    "",
    `Runner: \`${process.env.RUNNER_OS ?? "local"}\`, ${new Date().toISOString()}`,
    "",
    "| | Source | Test | Detail |",
    "|---|---|---|---|",
    ...results.map((r) => `| ${icon[r.outcome] ?? ""} | ${r.source} | ${r.test} | ${r.detail} |`),
    "",
    "🛑 = bot protection blocked the runner IP · ❌ = other error · ⚠️ = reachable but empty",
  ];
  if (process.env.GITHUB_STEP_SUMMARY) {
    await appendFile(process.env.GITHUB_STEP_SUMMARY, lines.join("\n") + "\n");
  }
}

await probeSleeperStats();
await probeKtc();
await probeFlock();
await probeCors();
await writeSummary();

// Probe never fails the job; the summary is the result.
