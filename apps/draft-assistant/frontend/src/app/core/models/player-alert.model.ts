import { SleeperCatalogPlayer } from "./index";

export type PlayerAlertType = "injury" | "team" | "depthChart" | "trendingAdd" | "trendingDrop";

export type PlayerAlertScope = "rostered" | "available";

export interface PlayerAlert {
  id: string;
  type: PlayerAlertType;
  scope: PlayerAlertScope;
  playerId: string;
  playerName: string;
  position: string | null;
  team: string | null;
  oldValue: string | null;
  newValue: string | null;
  detectedAt: number;
  read: boolean;
}

export interface PlayerSnapshotEntry {
  injuryStatus: string | null;
  team: string | null;
  depthChartOrder: number | null;
}

export interface RosterSnapshot {
  takenAt: number;
  players: Record<string, PlayerSnapshotEntry>;
}

export interface StoredPlayerAlerts {
  snapshot: RosterSnapshot;
  alerts: PlayerAlert[];
  lastCheckedAt: number;
  baselineAt: number;
}

export interface SleeperAlertPlayer extends SleeperCatalogPlayer {
  depth_chart_order?: number | null;
  depth_chart_position?: string | null;
}

export interface TrendingEntry {
  player_id: string;
  count: number;
}
