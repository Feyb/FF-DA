import { SleeperCatalogPlayer } from "./index";

/** What changed for a player. */
export type PlayerAlertType = "injury" | "team" | "depthChart" | "trendingAdd" | "trendingDrop";

/** Whether the player is on the user's roster or a free agent at a position of need. */
export type PlayerAlertScope = "rostered" | "available";

/** One entry in the Player Alerts feed, derived from Sleeper data. */
export interface PlayerAlert {
  id: string;
  type: PlayerAlertType;
  scope: PlayerAlertScope;
  playerId: string;
  playerName: string;
  position: string | null;
  team: string | null;
  /** Previous value as display text; null when there is no "before" (trending). */
  oldValue: string | null;
  newValue: string | null;
  /** Epoch ms when the change was detected. */
  detectedAt: number;
  read: boolean;
}

/** The fields of one rostered player that are diffed between snapshots. */
export interface PlayerSnapshotEntry {
  injuryStatus: string | null;
  team: string | null;
  depthChartOrder: number | null;
}

/** Roster Snapshot: the watched fields of the user's rostered players at one point in time. */
export interface RosterSnapshot {
  takenAt: number;
  players: Record<string, PlayerSnapshotEntry>;
}

/** Everything persisted per league via StorageService. */
export interface StoredPlayerAlerts {
  snapshot: RosterSnapshot;
  alerts: PlayerAlert[];
  lastCheckedAt: number;
  /** When the first (baseline) snapshot for this league was taken. */
  baselineAt: number;
}

/** Sleeper's /players/nfl entries also carry depth chart fields. */
export interface SleeperAlertPlayer extends SleeperCatalogPlayer {
  depth_chart_order?: number | null;
  depth_chart_position?: string | null;
}

export interface TrendingEntry {
  player_id: string;
  count: number;
}
