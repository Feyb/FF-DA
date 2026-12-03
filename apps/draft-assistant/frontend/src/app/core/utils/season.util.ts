/**
 * Season helpers (mirror of scripts/lib/season.mjs, keep both in sync).
 *
 *   nflSeason()   – Sep–Dec → this year; Jan–Aug → previous year.
 *   rookieClass() – Jan–Apr → this year (NFL draft is late April); May–Dec → next year.
 */
export function nflSeason(date = new Date()): number {
  const year = date.getUTCFullYear();
  return date.getUTCMonth() >= 8 ? year : year - 1;
}

export function rookieClass(date = new Date()): number {
  const year = date.getUTCFullYear();
  return date.getUTCMonth() >= 4 ? year + 1 : year;
}
