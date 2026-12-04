/**
 * Sleeper team abbreviation → ESPN team id (stable ESPN internal ids, same set
 * as scripts/fetch-espn-rosters.mjs). Sleeper uses `WAS`, ESPN `WSH`.
 */
export const SLEEPER_TO_ESPN_TEAM_ID: Readonly<Record<string, number>> = {
  ATL: 1,
  BUF: 2,
  CHI: 3,
  CIN: 4,
  CLE: 5,
  DAL: 6,
  DEN: 7,
  DET: 8,
  GB: 9,
  TEN: 10,
  IND: 11,
  KC: 12,
  LV: 13,
  LAR: 14,
  MIA: 15,
  MIN: 16,
  NE: 17,
  NO: 18,
  NYG: 19,
  NYJ: 20,
  PHI: 21,
  ARI: 22,
  PIT: 23,
  LAC: 24,
  SF: 25,
  SEA: 26,
  TB: 27,
  WAS: 28,
  CAR: 29,
  JAX: 30,
  BAL: 33,
  HOU: 34,
};

/** ESPN team id → Sleeper abbreviation. */
export const ESPN_TEAM_ID_TO_SLEEPER: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(SLEEPER_TO_ESPN_TEAM_ID).map(([abbr, id]) => [String(id), abbr]),
);

/** All 32 Sleeper team abbreviations, alphabetical. */
export const NFL_TEAMS: readonly string[] = Object.keys(SLEEPER_TO_ESPN_TEAM_ID).sort();
