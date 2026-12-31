export interface SleeperUser {
  user_id: string;
  username: string;
  display_name: string;
  avatar: string | null;
}

export interface League {
  league_id: string;
  name: string;
  season: string;
  status: "pre_draft" | "drafting" | "in_season" | "complete" | string;
  total_rosters: number;
  sport: string;
  settings: Record<string, unknown>;
  scoring_settings: Record<string, unknown>;
  roster_positions: string[];
  avatar: string | null;
  /** Last season's league (Sleeper renews a league into a new id each season). */
  previous_league_id?: string | null;
}

export interface Roster {
  roster_id: number;
  owner_id: string;
  league_id: string;
  players: string[];
  starters: string[];
  reserve: string[] | null;
  picks: DraftPick[];
}

export interface Player {
  player_id: string;
  first_name: string;
  last_name: string;
  full_name: string;
  position: "QB" | "RB" | "WR" | "TE" | "K" | "DEF" | string;
  team: string | null;
  age: number | null;
  years_exp: number | null;
  injury_status: string | null;
  college: string | null;
  rookie_year: number | null;
}

export interface DraftPick {
  season: string;
  round: number;
  roster_id: number;
  original_roster_id: number;
}

export interface SleeperDraft {
  draft_id: string;
  league_id: string;
  season?: string;
  status?: string;
  type?: string;
  start_time?: number;
  metadata?: Record<string, string>;
  settings?: Record<string, string | number | null>;
  slot_to_roster_id?: Record<string, number>;
  draft_order?: Record<string, number>;
}

export interface SleeperDraftPick {
  draft_id?: string;
  player_id: string;
  picked_by?: string | null;
  roster_id?: number | null;
  round: number;
  pick_no: number;
  draft_slot?: number | null;
  metadata?: Record<string, string>;
  is_keeper?: boolean;
}

export interface SleeperTradedPick {
  season: string;
  round: number;
  /** Original roster that owned this pick (draft slot owner). */
  roster_id: number;
  previous_owner_id: number;
  /** Current holder of the pick after trades. */
  owner_id: number;
}

export interface DraftPlayerRow {
  playerId: string;
  fullName: string;
  position: "QB" | "RB" | "WR" | "TE";
  team: string | null;
  age: number | null;
  /** Years of NFL experience from Sleeper catalog. 0 = rookie season. */
  yearsExp: number | null;
  rookie: boolean;
  ktcValue: number | null;
  ktcRank: number | null;
  ktcPositionalRank: number | null;
  overallTier: number | null;
  positionalTier: number | null;
  flockAverageTier: number | null;
  flockAveragePositionalTier: number | null;
  flockAveragePositionalRank: number | null;
  averageRank: number | null;
  /** Flock prospect/rookie-only rank (from the separate rookies asset). Null for veterans. */
  flockRookieRank: number | null;
  /** Flock prospect/rookie-only average tier. Null for veterans. */
  flockRookieTier: number | null;
  sleeperRank: number;
  /** Sum of KTC overall tier + Flock average tier (lower = better). */
  combinedTier: number | null;
  /** Sum of KTC positional tier + Flock average positional tier (lower = better). */
  combinedPositionalTier: number | null;
  /** ADP rank (uses flockAverageRank as proxy for Sleeper ADP). */
  adpRank: number | null;
  /**
   * adpRank (flockAverageRank) minus average expert rank (sleeperRank + ktcRank) / 2.
   * flockAverageRank is excluded from the denominator to avoid circular logic.
   * Positive = value (community drafts later than experts rank). Negative = reach.
   */
  adpDelta: number | null;
  /**
   * max(ktcOverallTier, flockAverageTier) – min(ktcOverallTier, flockAverageTier).
   * 0 = full consensus, higher = more disagreement between sources.
   */
  valueGap: number | null;
  /** FantasyPros dynasty ADP rank (1QB or Superflex depending on league format). */
  fpAdpRank: number | null;
  /** FantasyCalc crowdsourced trade value (format-aware). */
  fantasyCalcValue: number | null;
  /** FantasyCalc 30-day value trend (signed delta in FC value units). */
  fantasyCalcTrend30Day: number | null;
  /** FantasyFootballCalculator mean ADP pick number (1-based). */
  adpMean: number | null;
  /** FantasyFootballCalculator ADP standard deviation in picks. */
  adpStd: number | null;
  /** NFL bye week (1–14) sourced from FFC ADP data. Null when unavailable. */
  byeWeek: number | null;
  /**
   * Consensus base value on a 0–100 scale, position-normalized via trimmed
   * z-mean of all available ranking sources. Higher = better. See
   * ConsensusAggregatorService.
   */
  baseValue: number | null;
  /**
   * Spread of source z-scores feeding baseValue (population sd). Higher =
   * sharper-vs-square divergence between rankers.
   */
  baseValueDivergence: number | null;
  /**
   * Probability the player is still on the board at the user's next pick,
   * estimated from ADP Normal(mean, std). 0–1.
   */
  pAvailAtNext: number | null;
  /** Bonus for a player whose position gets worse until the user's next pick, 0–0.15. */
  waitingBonus: number | null;
  /** Overall tier that orders the draft board, 1 = best. Set by the draft pages. */
  rankingTier: number | null;
  /** Draft score: consensus value × roster need × (1 + waiting bonus). Orders players inside a tier. */
  weightedCompositeScore: number | null;
  /** Injury designation from Sleeper catalog (e.g. "Questionable", "Out", "IR"). Null when healthy. */
  injuryStatus: string | null;
  // Phase 3 — rookie, scheme, and college metrics.
  /** Rookie Score z-composite (replaces EffScore in rookie mode for yearsExp ≤ 1). Null for veterans. */
  rookieScore: number | null;
  /** Scheme Fit in [−1, +1]; positive = player archetype matches team OC tendencies. */
  schemeFit: number | null;
  /** College Dominator Rating (target/carry + scoring share) from CFBD. Null when unavailable. */
  dominatorRating: number | null;
  /** Age at first 20% Dominator Rating season (lower = earlier breakout). Null when unavailable. */
  breakoutAge: number | null;
  /** Relative Athletic Score from NFL combine (0–10). Null when unavailable. */
  ras: number | null;
  /** Vacated target share from departing WR/TE on the same team (0–1). Null when unavailable. */
  landingVacatedTargetPct: number | null;
}

export interface DraftRecommendation {
  playerId: string;
  fullName: string;
  position: "QB" | "RB" | "WR" | "TE";
  team: string | null;
  ktcValue: number | null;
  ktcRank: number | null;
  overallTier: number | null;
  positionalTier: number | null;
  flockAverageTier: number | null;
  flockAveragePositionalTier: number | null;
  averageRank: number | null;
  combinedTier: number | null;
  adpDelta: number | null;
  availabilityRisk: "safe" | "at-risk" | "gone";
  boostedScore: number;
}

export type TierLabel = "S" | "A" | "B" | "C" | "D";

export interface PlayerTier {
  player_id: string;
  tier: TierLabel;
}

export interface RankingValue {
  player_id: string;
  ktc_value: number | null;
  ktc_rank: number | null;
  sleeper_rank: number | null;
}

export interface LeagueRoster {
  roster_id: number;
  owner_id: string | null;
  league_id?: string;
  players: string[] | null;
  starters: string[] | null;
  reserve: string[] | null;
  taxi?: string[] | null;
  picks: DraftPick[] | null;
  settings: Record<string, number | string | null>;
}

export interface LeagueUser {
  user_id: string;
  display_name: string;
  username?: string | null;
  avatar?: string | null;
}

export interface SleeperCatalogPlayer {
  player_id?: string;
  first_name?: string;
  last_name?: string;
  full_name?: string;
  position?: string;
  status?: string | null;
  active?: boolean | null;
  team?: string | null;
  age?: number | null;
  years_exp?: number | null;
  injury_status?: string | null;
  college?: string | null;
  rookie_year?: number | null;
  /** ESPN athlete id (used to match ESPN news to Sleeper players). */
  espn_id?: string | number | null;
}

export interface TeamViewPlayer {
  playerId: string;
  fullName: string;
  firstName: string;
  lastName: string;
  position: string;
  team: string | null;
  age: number | null;
  college: string | null;
  rookie: boolean;
  rookieYear: number | null;
  yearsExp: number | null;
  injuryStatus: string | null;
  ktcValue: number | null;
  ktcRank: number | null;
  ktcPositionalRank: number | null;
  ktcOverallTier: number | null;
  ktcPositionalTier: number | null;
  sleeperRank: number | null;
  flockAverageTier: number | null;
  flockAveragePositionalTier: number | null;
  flockAveragePositionalRank: number | null;
  averageRank: number | null;
  combinedTier: number | null;
  combinedPositionalTier: number | null;
  adpRank: number | null;
  adpDelta: number | null;
  valueGap: number | null;
  fpAdpRank: number | null;
}

export interface TeamViewRating {
  combinedScore: number;
  positionScores: {
    QB: number;
    RB: number;
    WR: number;
    TE: number;
  };
  playerCount: number;
  source: "ktc" | "sleeper-fallback";
  ktcUnavailable: boolean;
}

/** One lineup slot in Sleeper order (e.g. QB, RB, FLEX, SUPER_FLEX); player null = empty slot. */
export interface TeamViewStarterSlot {
  slot: string;
  player: TeamViewPlayer | null;
}

export interface TeamViewRosterSections {
  starters: TeamViewPlayer[];
  /** Starters in league lineup-slot order, including empty slots. */
  starterSlots: TeamViewStarterSlot[];
  bench: TeamViewPlayer[];
  taxi: TeamViewPlayer[];
  ir: TeamViewPlayer[];
  futurePicks: DraftPick[];
}

export interface TeamViewRosterOption {
  rosterId: number;
  ownerId: string | null;
  ownerDisplayName: string;
}

export interface KtcPlayer {
  playerName: string;
  playerID: number;
  slug: string;
  position: string;
  positionID: number;
  team: string | null;
  rookie: boolean;
  age: number | null;
  value: number;
  rank: number;
  positionalRank: number;
  overallTier: number;
  positionalTier: number;
}

export interface FlockPlayer {
  playerName: string;
  position: string;
  team: string | null;
  averageRank: number | null;
  averageTier: number | null;
  averagePositionalRank: number | null;
  averagePositionalTier: number | null;
}

export interface FantasyProsPlayer {
  playerName: string;
  position: string;
  team: string | null;
  adpRank: number;
}

/** Slim FantasyCalc value entry (matches scripts/fetch-fantasycalc.mjs output). */
export interface FantasyCalcPlayer {
  playerName: string;
  sleeperId: string | null;
  position: string;
  value: number;
  overallRank: number | null;
  positionRank: number | null;
  trend30Day: number | null;
  redraftValue: number | null;
  combinedValue: number | null;
  /** Crowdsource value standard deviation (FC units). */
  stdev: number | null;
}

/** Slim FantasyFootballCalculator ADP entry (matches scripts/fetch-ffc-adp.mjs output). */
export interface FfcAdpPlayer {
  playerName: string;
  position: string;
  team: string | null;
  /** Mean ADP as a 1-based pick number. */
  adp: number;
  adpFormatted: string | null;
  /** Standard deviation of pick number across surveyed drafts. */
  stdev: number | null;
  high: number | null;
  low: number | null;
  timesDrafted: number | null;
  bye: number | null;
}

export type TierSource = "average" | "flock" | "ktc";

/** Season stat totals fetched from the Sleeper bulk weekly stats endpoint. */
export interface SleeperPlayerStats {
  pass_yd: number;
  pass_td: number;
  pass_int: number;
  pass_cmp: number;
  pass_att: number;
  rush_yd: number;
  rush_td: number;
  rush_att: number;
  rec_yd: number;
  rec_td: number;
  rec: number;
  tar: number;
  yac: number;
  rec_drop: number;
  /** Average snap participation rate (0–1) across weeks with snap data. */
  snap_pct: number;
}

/** Minimal player data required by PlayerCardComponent. */
export interface PlayerCardData {
  playerId: string;
  fullName: string;
  position: string;
  team: string | null;
  age: number | null;
  ktcRank: number | null;
  overallTier: number | null;
  flockAverageTier: number | null;
  combinedTier?: number | null;
  combinedPositionalTier?: number | null;
  fpAdpRank?: number | null;
}

export interface LeagueStandingEntry {
  rosterId: number;
  ownerDisplayName: string;
  /** Sleeper avatar id of the owner (null when unset). */
  ownerAvatar: string | null;
  wins: number;
  losses: number;
  ties: number;
  /** Points for (season total) — 0 before the season starts. */
  pointsFor: number;
  combinedScore: number;
  positionScores: {
    QB: number;
    RB: number;
    WR: number;
    TE: number;
  };
  rank: number;
}

export interface NflState {
  week: number;
  season: string;
  season_type: string;
  display_week: number;
}

/** One roster's entry in Sleeper `/league/{id}/matchups/{week}` (REQ-MU-02). */
export interface SleeperMatchupEntry {
  roster_id: number;
  /** Shared by the two rosters that play each other; null when the roster has no game (e.g. eliminated). */
  matchup_id: number | null;
  /** Total actual points of the starters (0 before kickoff). */
  points?: number | null;
  /** Starter player ids, slot-aligned with the non-bench roster_positions ("0" = empty slot). */
  starters?: string[] | null;
  /** Actual points per starter (aligned with `starters`). */
  starters_points?: number[] | null;
  players?: string[] | null;
  /** Actual points per rostered player id. */
  players_points?: Record<string, number> | null;
}

export interface DefenseStatEntry {
  curAvgPts: number | null;
  curGames: number;
  curRank: number | null;
  prevAvgPts: number | null;
  prevRank: number | null;
}

export interface TeamDefenseStats {
  QB: DefenseStatEntry;
  RB: DefenseStatEntry;
  WR: DefenseStatEntry;
  TE: DefenseStatEntry;
}

export interface NflDefenseStatsAsset {
  generatedAt: string;
  currentSeason: number;
  teams: Record<string, TeamDefenseStats>;
  /** Full REG-season schedule from nflverse games.csv (incl. upcoming games): team → week → opponent. */
  schedule: Record<string, Record<string, string>>;
  /** Kickoff per game as ISO UTC: team → week → time. Missing in older data files. */
  kickoffs?: Record<string, Record<string, string>>;
  /** Bye weeks per team (week numbers as strings), past and future. */
  byeWeeks: Record<string, string[]>;
  /** Highest week number for which any game data exists in the current season. */
  maxPlayedWeek: number;
}

export type MatchupGrade = "A" | "B" | "C" | "D" | "F";

export interface PlayerMatchup {
  playerId: string;
  opponentTeam: string | null;
  /** Kickoff as ISO UTC; null / missing = unknown. */
  kickoff?: string | null;
  onBye: boolean;
  defenseRank: number | null;
  curAvgPtsAllowed: number | null;
  prevAvgPtsAllowed: number | null;
  grade: MatchupGrade | null;
}

/** Sleeper weekly projection row: raw stats (`pass_yd`, `rec`, …) and Sleeper's own points. */
export interface SleeperWeeklyProjection {
  [stat: string]: number | undefined;
  pts_ppr?: number;
  pts_half_ppr?: number;
  pts_std?: number;
}

export interface LineupSuggestion {
  position: string;
  /** Bench player recommended to start this week. */
  toStart: TeamViewPlayer;
  /** Current starter recommended to sit this week. */
  toSit: TeamViewPlayer;
  reason: string;
}
