import { readFileSync } from "node:fs";

/** ADP older than this says nothing about the current player pool. */
export const MAX_ADP_AGE_DAYS = 365;

/**
 * FFC answers a request for the current year with its last list, which for dynasty and rookie
 * drafts is years old.
 */
export function isCurrentAdp(meta, now = new Date()) {
  const end = Date.parse(meta?.end_date ?? "");
  if (Number.isNaN(end)) return true;
  return now.getTime() - end <= MAX_ADP_AGE_DAYS * 86_400_000;
}

/** The app chooses from the same file. */
const { lists, notDrafted } = JSON.parse(
  readFileSync(
    new URL("../../src/app/core/adapters/sleeper/sleeper-adp-lists.json", import.meta.url),
    "utf8",
  ),
);

/** Sleeper's season projections without the projected stats and without undrafted players. */
export function sleeperAdpCopy(projections) {
  const copy = {};
  for (const [playerId, stats] of Object.entries(projections ?? {})) {
    const adp = Object.keys(lists).filter((list) => stats?.[list] > 0 && stats[list] < notDrafted);
    if (adp.length > 0) copy[playerId] = Object.fromEntries(adp.map((list) => [list, stats[list]]));
  }
  return copy;
}
