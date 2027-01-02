/**
 * A failing source never stops the others: each script keeps its previous file, so the build uses
 * the last good data. Dependent sources run afterwards, because the nflverse player files read
 * rosters.json and cfbd reads combine.json.
 */
import { spawn } from "node:child_process";
import { appendFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { UNKNOWN_NAMES } from "./lib/source-names.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const STRICT = (process.env.SYNC_STRICT ?? "false").toLowerCase() === "true";
const CONCURRENCY = Number(process.env.SYNC_CONCURRENCY ?? 6);

const SOURCES = [
  ["ktc", "fetch-ktc-players.mjs"],
  ["flock", "fetch-flock-players.mjs"],
  ["fantasycalc", "fetch-fantasycalc.mjs"],
  ["fantasypros", "fetch-fantasypros.mjs"],
  ["ffc", "fetch-ffc-adp.mjs"],
  ["sleeper-stats", "fetch-sleeper-stats.mjs"],
  ["sleeper-adp", "fetch-sleeper-adp.mjs"],
  ["espn-rosters", "fetch-espn-rosters.mjs"],
  ["nflverse-rosters", "fetch-nflverse-rosters.mjs"],
  ["nflverse-player-stats", "fetch-nflverse-player-stats.mjs", ["nflverse-rosters"]],
  ["nflverse-pfr", "fetch-nflverse-pfr-advstats.mjs", ["nflverse-rosters"]],
  ["nflverse-ngs", "fetch-nflverse-ngs.mjs", ["nflverse-rosters"]],
  ["nflverse-ff-opportunity", "fetch-nflverse-ff-opportunity.mjs", ["nflverse-rosters"]],
  ["expected-points", "fetch-expected-points.mjs", ["nflverse-rosters"]],
  ["nflverse-draft-picks", "fetch-nflverse-draft-picks.mjs", ["nflverse-rosters"]],
  ["nflverse-combine", "fetch-nflverse-combine.mjs", ["nflverse-rosters"]],
  ["nflverse-defense", "fetch-nflverse-defense-stats.mjs"],
  ["cfbd", "fetch-cfbd-rookies.mjs", ["nflverse-combine"]],
];

function runScript(name, script) {
  return new Promise((resolveRun) => {
    const started = Date.now();
    const child = spawn(process.execPath, [resolve(__dirname, script)], {
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let tail = "";
    const outdated = [];
    const unknown = [];
    const keep = (chunk) => {
      const text = chunk.toString();
      for (const line of text.split("\n")) {
        if (line.trim()) console.log(`[${name}] ${line}`);
        if (line.includes("ignored as outdated")) outdated.push(line.trim());
        if (line.includes(UNKNOWN_NAMES)) unknown.push(line.trim());
      }
      tail = (tail + text).slice(-600);
    };
    child.stdout.on("data", keep);
    child.stderr.on("data", keep);
    child.on("close", (code) => {
      const lastLine = tail.trim().split("\n").pop() ?? "";
      const seconds = (Date.now() - started) / 1000;
      resolveRun({ name, ok: code === 0, code, seconds, lastLine, outdated, unknown });
    });
  });
}

async function runAll(selected) {
  const pending = SOURCES.filter(([name]) => !selected.length || selected.includes(name));
  const names = new Set(pending.map(([name]) => name));
  const results = new Map();
  const running = new Set();

  while (pending.length || running.size) {
    // A dependency is satisfied once it finished (ok or not) or when it isn't part of this run.
    const readyIdx = pending.findIndex(([, , deps = []]) =>
      deps.every((d) => results.has(d) || !names.has(d)),
    );
    if (readyIdx !== -1 && running.size < CONCURRENCY) {
      const src = pending.splice(readyIdx, 1)[0];
      const entry = { src };
      entry.promise = runScript(src[0], src[1]).then((res) => {
        results.set(src[0], res);
        running.delete(entry);
      });
      running.add(entry);
      continue;
    }
    if (!running.size) throw new Error("dependency cycle in SOURCES");
    await Promise.race([...running].map((r) => r.promise));
  }
  return [...results.values()];
}

async function writeSummary(results) {
  const lines = [
    "## Data sync",
    "",
    "| | Source | Time | Last log line |",
    "|---|---|---|---|",
    ...results.map(
      (r) =>
        `| ${r.ok ? "✅" : "⚠️"} | ${r.name} | ${r.seconds.toFixed(1)} s | ${r.lastLine.replace(/\|/g, "\\|").slice(0, 160)} |`,
    ),
    "",
    "⚠️ = failed this run; the previous data for that source is used.",
    ...results.flatMap((r) => r.outdated.map((line) => `- ${line}`)),
    ...results.flatMap((r) => r.unknown.map((line) => `- ⚠️ ${r.name}: ${line}`)),
  ];
  if (process.env.GITHUB_STEP_SUMMARY)
    await appendFile(process.env.GITHUB_STEP_SUMMARY, lines.join("\n") + "\n");
}

const results = await runAll(process.argv.slice(2));
results.sort((a, b) => a.name.localeCompare(b.name));
await writeSummary(results);

const failed = results.filter((r) => !r.ok);
console.log(`\n[sync-all] ${results.length - failed.length}/${results.length} sources OK`);
for (const f of failed) {
  console.log(`[sync-all] FAILED ${f.name} (exit ${f.code}): ${f.lastLine}`);
  if (process.env.GITHUB_ACTIONS)
    console.log(`::warning title=Data sync: ${f.name}::${f.lastLine}`);
}
if (process.env.GITHUB_ACTIONS) {
  for (const r of results) {
    for (const line of r.outdated) console.log(`::notice title=Outdated data: ${r.name}::${line}`);
    for (const line of r.unknown) console.log(`::warning title=Unknown names: ${r.name}::${line}`);
  }
}
if (failed.length === results.length || (STRICT && failed.length)) process.exitCode = 1;
