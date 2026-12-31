/**
 * Season helpers shared by the sync scripts, so no script hardcodes a year.
 *
 *   nflSeason()   – the NFL season the date belongs to for stats/rankings.
 *                   Sep–Dec → this year; Jan–Aug → previous year (playoffs + offseason).
 *   rookieClass() – the next rookie draft class.
 *                   Jan–Apr → this year (NFL draft is late April); May–Dec → next year.
 *   latestFinishedSeason() – the last completed regular season (it ends in early January).
 *                   Feb–Dec → previous year; January → the year before that.
 */
export function nflSeason(date = new Date()) {
  const year = date.getUTCFullYear();
  return date.getUTCMonth() >= 8 ? year : year - 1;
}

export function rookieClass(date = new Date()) {
  const year = date.getUTCFullYear();
  return date.getUTCMonth() >= 4 ? year + 1 : year;
}

export function latestFinishedSeason(date = new Date()) {
  const year = date.getUTCFullYear();
  return date.getUTCMonth() >= 1 ? year - 1 : year - 2;
}
