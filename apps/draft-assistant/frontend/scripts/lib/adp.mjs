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

/** The lists the app chooses from; see `SleeperAdpList` in sleeper-adp.service.ts. */
const SLEEPER_ADP_LISTS = [
  "adp_ppr",
  "adp_half_ppr",
  "adp_std",
  "adp_2qb",
  "adp_dynasty_ppr",
  "adp_dynasty_half_ppr",
  "adp_dynasty_std",
  "adp_dynasty_2qb",
];

/** Sleeper's season projections without the projected stats and without 999, its "not drafted". */
export function sleeperAdpCopy(projections) {
  const copy = {};
  for (const [playerId, stats] of Object.entries(projections ?? {})) {
    const adp = SLEEPER_ADP_LISTS.filter((list) => stats?.[list] > 0 && stats[list] < 999);
    if (adp.length > 0) copy[playerId] = Object.fromEntries(adp.map((list) => [list, stats[list]]));
  }
  return copy;
}
