/** Keep in sync with scripts/lib/season.mjs, which explains the dates. */
export function nflSeason(date = new Date()): number {
  const year = date.getUTCFullYear();
  return date.getUTCMonth() >= 8 ? year : year - 1;
}

export function rookieClass(date = new Date()): number {
  const year = date.getUTCFullYear();
  return date.getUTCMonth() >= 4 ? year + 1 : year;
}
