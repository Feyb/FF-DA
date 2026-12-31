/**
 * January to August still belongs to last year's NFL season. The NFL draft is in late April, so
 * from May on the next rookie class counts. The regular season ends in early January.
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
