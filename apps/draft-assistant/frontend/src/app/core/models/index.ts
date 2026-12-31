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
  flockRookieRank: number | null;
  flockRookieTier: number | null;
  sleeperRank: number;
  combinedTier: number | null;
  combinedPositionalTier: number | null;
  adpRank: number | null;
  adpDelta: number | null;
  valueGap: number | null;
  fpAdpRank: number | null;
  fantasyCalcValue: number | null;
  fantasyCalcTrend30Day: number | null;
  adpMean: number | null;
  adpStd: number | null;
  byeWeek: number | null;
  baseValue: number | null;
  baseValueDivergence: number | null;
  pAvailAtNext: number | null;
  waitingBonus: number | null;
  rankingTier: number | null;
  weightedCompositeScore: number | null;
  injuryStatus: string | null;
  rookieScore: number | null;
  schemeFit: number | null;
  dominatorRating: number | null;
  breakoutAge: number | null;
  ras: number | null;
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

export interface TeamViewStarterSlot {
  slot: string;
  player: TeamViewPlayer | null;
}

export interface TeamViewRosterSections {
  starters: TeamViewPlayer[];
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
  stdev: number | null;
}

export interface FfcAdpPlayer {
  playerName: string;
  position: string;
  team: string | null;
  adp: number;
  adpFormatted: string | null;
  stdev: number | null;
  high: number | null;
  low: number | null;
  timesDrafted: number | null;
  bye: number | null;
}

export type TierSource = "average" | "flock" | "ktc";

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
  snap_pct: number;
}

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
  ownerAvatar: string | null;
  wins: number;
  losses: number;
  ties: number;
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

export interface SleeperMatchupEntry {
  roster_id: number;
  matchup_id: number | null;
  points?: number | null;
  /** Sleeper marks an empty slot with "0". */
  starters?: string[] | null;
  starters_points?: number[] | null;
  players?: string[] | null;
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
  schedule: Record<string, Record<string, string>>;
  /** Missing in older data files. */
  kickoffs?: Record<string, Record<string, string>>;
  byeWeeks: Record<string, string[]>;
  maxPlayedWeek: number;
}

export type MatchupGrade = "A" | "B" | "C" | "D" | "F";

export interface PlayerMatchup {
  playerId: string;
  opponentTeam: string | null;
  kickoff?: string | null;
  onBye: boolean;
  defenseRank: number | null;
  curAvgPtsAllowed: number | null;
  prevAvgPtsAllowed: number | null;
  grade: MatchupGrade | null;
}

export interface SleeperWeeklyProjection {
  [stat: string]: number | undefined;
  pts_ppr?: number;
  pts_half_ppr?: number;
  pts_std?: number;
}

export interface LineupSuggestion {
  position: string;
  toStart: TeamViewPlayer;
  toSit: TeamViewPlayer;
  reason: string;
}
