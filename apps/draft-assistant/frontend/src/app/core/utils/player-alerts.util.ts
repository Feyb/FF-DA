import {
  PlayerAlert,
  PlayerAlertScope,
  PlayerAlertType,
  PlayerSnapshotEntry,
  RosterSnapshot,
  SleeperAlertPlayer,
  StoredPlayerAlerts,
  TrendingEntry,
} from "../models/player-alert.model";
import { buildFullName } from "./player-name.util";

/** Alerts older than this are dropped. */
export const ALERT_RETENTION_MS = 14 * 24 * 60 * 60 * 1000;
/** Hard cap on stored alerts per league (keeps localStorage small). */
export const MAX_STORED_ALERTS = 200;
/** Minimum time between two Sleeper checks for the same league. */
export const ALERT_CHECK_INTERVAL_MS = 30 * 60 * 1000;
/** A trending alert for the same player and direction is not repeated within this window. */
export const TRENDING_DEDUPE_MS = 24 * 60 * 60 * 1000;
/** Only the top N of Sleeper's trending lists are considered. */
export const TRENDING_TOP_N = 50;

const NEED_POSITIONS = ["QB", "RB", "WR", "TE"] as const;
const FREE_AGENT_LABEL = "FA";
const HEALTHY_LABEL = "Healthy";

type PlayersById = Record<string, SleeperAlertPlayer | undefined>;

export function toSnapshotEntry(player: SleeperAlertPlayer): PlayerSnapshotEntry {
  return {
    injuryStatus: player.injury_status?.trim() || null,
    team: player.team?.trim() || null,
    depthChartOrder: typeof player.depth_chart_order === "number" ? player.depth_chart_order : null,
  };
}

/** Build a Roster Snapshot of the given players. Players missing from the catalog are skipped. */
export function buildRosterSnapshot(
  playerIds: readonly string[],
  playersById: PlayersById,
  takenAt: number,
): RosterSnapshot {
  const players: Record<string, PlayerSnapshotEntry> = {};
  for (const id of playerIds) {
    const player = playersById[id];
    if (player) players[id] = toSnapshotEntry(player);
  }
  return { takenAt, players };
}

function playerName(id: string, player: SleeperAlertPlayer | undefined): string {
  return (
    player?.full_name?.trim() ||
    buildFullName(player?.first_name ?? "", player?.last_name ?? "") ||
    id
  );
}

function makeAlert(
  type: PlayerAlertType,
  scope: PlayerAlertScope,
  playerId: string,
  player: SleeperAlertPlayer | undefined,
  oldValue: string | null,
  newValue: string | null,
  detectedAt: number,
): PlayerAlert {
  return {
    id: `${type}:${playerId}:${detectedAt}`,
    type,
    scope,
    playerId,
    playerName: playerName(playerId, player),
    position: player?.position ?? null,
    team: player?.team ?? null,
    oldValue,
    newValue,
    detectedAt,
    read: false,
  };
}

/**
 * Compare two Roster Snapshots and emit injury / team / depth chart alerts.
 * Only players present in both snapshots are compared (a newly rostered player
 * has no baseline yet). Depth chart alerts require both orders to be known, so
 * Sleeper clearing depth charts in the off-season produces no noise.
 */
export function diffRosterSnapshots(
  previous: RosterSnapshot,
  next: RosterSnapshot,
  playersById: PlayersById,
  detectedAt: number,
): PlayerAlert[] {
  const alerts: PlayerAlert[] = [];
  for (const [id, now] of Object.entries(next.players)) {
    const before = previous.players[id];
    if (!before) continue;
    const player = playersById[id];

    if (before.injuryStatus !== now.injuryStatus) {
      alerts.push(
        makeAlert(
          "injury",
          "rostered",
          id,
          player,
          before.injuryStatus ?? HEALTHY_LABEL,
          now.injuryStatus ?? HEALTHY_LABEL,
          detectedAt,
        ),
      );
    }
    if (before.team !== now.team) {
      alerts.push(
        makeAlert(
          "team",
          "rostered",
          id,
          player,
          before.team ?? FREE_AGENT_LABEL,
          now.team ?? FREE_AGENT_LABEL,
          detectedAt,
        ),
      );
    }
    if (
      before.depthChartOrder !== null &&
      now.depthChartOrder !== null &&
      before.depthChartOrder !== now.depthChartOrder
    ) {
      const pos = player?.depth_chart_position ?? player?.position ?? "";
      alerts.push(
        makeAlert(
          "depthChart",
          "rostered",
          id,
          player,
          `${pos}${before.depthChartOrder}`,
          `${pos}${now.depthChartOrder}`,
          detectedAt,
        ),
      );
    }
  }
  return alerts;
}

/**
 * Positions of need: QB/RB/WR/TE where the roster holds fewer than twice the
 * dedicated starting slots (SUPER_FLEX counts as one extra QB slot). If no
 * position is that thin, the single position with the lowest depth ratio.
 */
export function findNeedPositions(
  rosterPlayerIds: readonly string[],
  playersById: PlayersById,
  rosterPositions: readonly string[],
): string[] {
  const required = new Map<string, number>();
  for (const slot of rosterPositions) {
    const pos = slot === "SUPER_FLEX" ? "QB" : slot;
    required.set(pos, (required.get(pos) ?? 0) + 1);
  }
  const counts = new Map<string, number>();
  for (const id of rosterPlayerIds) {
    const pos = playersById[id]?.position;
    if (pos) counts.set(pos, (counts.get(pos) ?? 0) + 1);
  }

  const ratios = NEED_POSITIONS.filter((pos) => (required.get(pos) ?? 0) > 0).map((pos) => ({
    pos,
    ratio: (counts.get(pos) ?? 0) / (required.get(pos) ?? 1),
  }));
  if (ratios.length === 0) return [];

  const thin = ratios.filter((r) => r.ratio < 2).map((r) => r.pos);
  if (thin.length > 0) return thin;

  const lowest = ratios.reduce((min, r) => (r.ratio < min.ratio ? r : min));
  return [lowest.pos];
}

export interface TrendingAlertInput {
  adds: readonly TrendingEntry[];
  drops: readonly TrendingEntry[];
  /** The user's rostered player ids. */
  myPlayerIds: ReadonlySet<string>;
  /** Every player id on any roster in the league. */
  leagueRosteredIds: ReadonlySet<string>;
  needPositions: readonly string[];
  playersById: PlayersById;
  existingAlerts: readonly PlayerAlert[];
  detectedAt: number;
}

function isAvailableCandidate(player: SleeperAlertPlayer | undefined): boolean {
  if (!player || player.active === false) return false;
  return !!player.team;
}

/**
 * Trending alerts (Sleeper's 24 h lists, top TRENDING_TOP_N):
 * - adds and drops of the user's own players;
 * - adds of unrostered players at a position of need.
 * The same player/direction is not repeated within TRENDING_DEDUPE_MS.
 */
export function buildTrendingAlerts(input: TrendingAlertInput): PlayerAlert[] {
  const { myPlayerIds, leagueRosteredIds, playersById, detectedAt } = input;
  const needSet = new Set(input.needPositions);

  const recent = new Set(
    input.existingAlerts
      .filter((a) => detectedAt - a.detectedAt < TRENDING_DEDUPE_MS)
      .map((a) => `${a.type}:${a.playerId}`),
  );

  const alerts: PlayerAlert[] = [];
  const push = (type: PlayerAlertType, scope: PlayerAlertScope, entry: TrendingEntry): void => {
    if (recent.has(`${type}:${entry.player_id}`)) return;
    recent.add(`${type}:${entry.player_id}`);
    const label = `${entry.count.toLocaleString("en-US")} ${type === "trendingAdd" ? "adds" : "drops"} (24h)`;
    alerts.push(
      makeAlert(
        type,
        scope,
        entry.player_id,
        playersById[entry.player_id],
        null,
        label,
        detectedAt,
      ),
    );
  };

  for (const entry of input.adds.slice(0, TRENDING_TOP_N)) {
    const player = playersById[entry.player_id];
    if (myPlayerIds.has(entry.player_id)) {
      push("trendingAdd", "rostered", entry);
    } else if (
      !leagueRosteredIds.has(entry.player_id) &&
      isAvailableCandidate(player) &&
      needSet.has(player?.position ?? "")
    ) {
      push("trendingAdd", "available", entry);
    }
  }
  for (const entry of input.drops.slice(0, TRENDING_TOP_N)) {
    if (myPlayerIds.has(entry.player_id)) push("trendingDrop", "rostered", entry);
  }
  return alerts;
}

/**
 * Merge new alerts into the feed: drop anything older than the retention
 * window, de-duplicate by id, newest first, capped at MAX_STORED_ALERTS.
 */
export function mergeAlerts(
  existing: readonly PlayerAlert[],
  incoming: readonly PlayerAlert[],
  now: number,
): PlayerAlert[] {
  const byId = new Map<string, PlayerAlert>();
  for (const alert of [...existing, ...incoming]) {
    if (now - alert.detectedAt > ALERT_RETENTION_MS) continue;
    if (!byId.has(alert.id)) byId.set(alert.id, alert);
  }
  return [...byId.values()].sort((a, b) => b.detectedAt - a.detectedAt).slice(0, MAX_STORED_ALERTS);
}

export function countUnread(alerts: readonly PlayerAlert[]): number {
  return alerts.reduce((n, a) => (a.read ? n : n + 1), 0);
}

export function markAllRead(alerts: readonly PlayerAlert[]): PlayerAlert[] {
  return alerts.map((a) => (a.read ? a : { ...a, read: true }));
}

/** True when the league has never been checked or the last check is older than the interval. */
export function isCheckDue(lastCheckedAt: number | null | undefined, now: number): boolean {
  if (!lastCheckedAt) return true;
  return now - lastCheckedAt >= ALERT_CHECK_INTERVAL_MS || now < lastCheckedAt;
}

export interface AlertCheckInput {
  /** What was stored for this league, or null on the very first run. */
  stored: StoredPlayerAlerts | null;
  myPlayerIds: readonly string[];
  leagueRosteredIds: readonly string[];
  rosterPositions: readonly string[];
  playersById: PlayersById;
  adds: readonly TrendingEntry[];
  drops: readonly TrendingEntry[];
  now: number;
}

export interface AlertCheckResult {
  next: StoredPlayerAlerts;
  /** True when this run only created the baseline snapshot. */
  isBaseline: boolean;
  newAlerts: PlayerAlert[];
}

/**
 * One full alert check: snapshot the roster, diff against the stored snapshot,
 * add trending alerts, merge into the feed. The first run (no stored snapshot)
 * only records the baseline and produces no alerts.
 */
export function runAlertCheck(input: AlertCheckInput): AlertCheckResult {
  const { stored, playersById, now } = input;
  const snapshot = buildRosterSnapshot(input.myPlayerIds, playersById, now);

  if (!stored) {
    return {
      next: { snapshot, alerts: [], lastCheckedAt: now, baselineAt: now },
      isBaseline: true,
      newAlerts: [],
    };
  }

  const diffAlerts = diffRosterSnapshots(stored.snapshot, snapshot, playersById, now);
  const trendingAlerts = buildTrendingAlerts({
    adds: input.adds,
    drops: input.drops,
    myPlayerIds: new Set(input.myPlayerIds),
    leagueRosteredIds: new Set(input.leagueRosteredIds),
    needPositions: findNeedPositions(input.myPlayerIds, playersById, input.rosterPositions),
    playersById,
    existingAlerts: stored.alerts,
    detectedAt: now,
  });
  const newAlerts = [...diffAlerts, ...trendingAlerts];

  return {
    next: {
      snapshot,
      alerts: mergeAlerts(stored.alerts, newAlerts, now),
      lastCheckedAt: now,
      baselineAt: stored.baselineAt ?? stored.snapshot.takenAt,
    },
    isBaseline: false,
    newAlerts,
  };
}
