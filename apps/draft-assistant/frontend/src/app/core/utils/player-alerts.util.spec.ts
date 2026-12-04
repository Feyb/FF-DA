/// <reference types="jasmine" />

import { PlayerAlert, SleeperAlertPlayer, StoredPlayerAlerts } from "../models/player-alert.model";
import {
  ALERT_CHECK_INTERVAL_MS,
  ALERT_RETENTION_MS,
  MAX_STORED_ALERTS,
  TRENDING_DEDUPE_MS,
  buildRosterSnapshot,
  buildTrendingAlerts,
  countUnread,
  diffRosterSnapshots,
  findNeedPositions,
  isCheckDue,
  markAllRead,
  mergeAlerts,
  runAlertCheck,
} from "./player-alerts.util";

const HOUR = 60 * 60 * 1000;
const T0 = Date.UTC(2026, 11, 1, 12);

const p = (overrides: Partial<SleeperAlertPlayer> = {}): SleeperAlertPlayer => ({
  full_name: "Test Player",
  position: "WR",
  team: "KC",
  active: true,
  injury_status: null,
  depth_chart_order: 1,
  depth_chart_position: "WR",
  ...overrides,
});

const alert = (overrides: Partial<PlayerAlert> = {}): PlayerAlert => ({
  id: "x",
  type: "injury",
  scope: "rostered",
  playerId: "1",
  playerName: "A",
  position: "WR",
  team: "KC",
  oldValue: null,
  newValue: "Out",
  detectedAt: T0,
  read: false,
  ...overrides,
});

describe("player-alerts.util", () => {
  describe("buildRosterSnapshot", () => {
    it("captures injury, team and depth chart order and skips unknown ids", () => {
      const snap = buildRosterSnapshot(
        ["1", "2", "missing"],
        { "1": p({ injury_status: "Q" }), "2": p({ team: null, depth_chart_order: null }) },
        T0,
      );
      expect(snap.takenAt).toBe(T0);
      expect(snap.players).toEqual({
        "1": { injuryStatus: "Q", team: "KC", depthChartOrder: 1 },
        "2": { injuryStatus: null, team: null, depthChartOrder: null },
      });
    });
  });

  describe("diffRosterSnapshots", () => {
    it("emits injury, team and depth chart alerts with old → new values", () => {
      const prev = buildRosterSnapshot(["1"], { "1": p() }, T0);
      const nowPlayer = p({ injury_status: "Out", team: "BUF", depth_chart_order: 2 });
      const next = buildRosterSnapshot(["1"], { "1": nowPlayer }, T0 + HOUR);
      const alerts = diffRosterSnapshots(prev, next, { "1": nowPlayer }, T0 + HOUR);

      expect(alerts.map((a) => [a.type, a.oldValue, a.newValue])).toEqual([
        ["injury", "Healthy", "Out"],
        ["team", "KC", "BUF"],
        ["depthChart", "WR1", "WR2"],
      ]);
      expect(alerts.every((a) => a.scope === "rostered" && !a.read)).toBeTrue();
      expect(alerts[0].playerName).toBe("Test Player");
      expect(alerts[0].detectedAt).toBe(T0 + HOUR);
    });

    it("reports a return to health and a release as FA", () => {
      const prev = buildRosterSnapshot(["1"], { "1": p({ injury_status: "IR" }) }, T0);
      const now = p({ team: null });
      const next = buildRosterSnapshot(["1"], { "1": now }, T0 + HOUR);
      const alerts = diffRosterSnapshots(prev, next, { "1": now }, T0 + HOUR);
      expect(alerts.map((a) => [a.type, a.oldValue, a.newValue])).toEqual([
        ["injury", "IR", "Healthy"],
        ["team", "KC", "FA"],
      ]);
    });

    it("ignores newly rostered players and unknown depth chart orders", () => {
      const prev = buildRosterSnapshot(["1"], { "1": p({ depth_chart_order: null }) }, T0);
      const players = { "1": p({ depth_chart_order: 3 }), "2": p({ injury_status: "Out" }) };
      const next = buildRosterSnapshot(["1", "2"], players, T0 + HOUR);
      expect(diffRosterSnapshots(prev, next, players, T0 + HOUR)).toEqual([]);
    });

    it("returns nothing when nothing changed", () => {
      const players = { "1": p() };
      const prev = buildRosterSnapshot(["1"], players, T0);
      const next = buildRosterSnapshot(["1"], players, T0 + HOUR);
      expect(diffRosterSnapshots(prev, next, players, T0 + HOUR)).toEqual([]);
    });
  });

  describe("findNeedPositions", () => {
    const slots = ["QB", "RB", "RB", "WR", "WR", "TE", "FLEX", "BN"];

    it("returns positions with fewer than twice their starting slots", () => {
      const players = {
        q1: p({ position: "QB" }),
        q2: p({ position: "QB" }),
        r1: p({ position: "RB" }),
        w1: p({ position: "WR" }),
        w2: p({ position: "WR" }),
        w3: p({ position: "WR" }),
        w4: p({ position: "WR" }),
        t1: p({ position: "TE" }),
        t2: p({ position: "TE" }),
      };
      expect(findNeedPositions(Object.keys(players), players, slots)).toEqual(["RB"]);
    });

    it("counts SUPER_FLEX as an extra QB slot", () => {
      const players = { q1: p({ position: "QB" }), q2: p({ position: "QB" }) };
      const need = findNeedPositions(Object.keys(players), players, ["QB", "SUPER_FLEX", "RB"]);
      expect(need).toContain("QB");
    });

    it("falls back to the thinnest position when every position is deep", () => {
      const ids: string[] = [];
      const players: Record<string, SleeperAlertPlayer> = {};
      const add = (pos: string, n: number): void => {
        for (let i = 0; i < n; i++) {
          players[`${pos}${i}`] = p({ position: pos });
          ids.push(`${pos}${i}`);
        }
      };
      add("QB", 3);
      add("RB", 4);
      add("WR", 6);
      add("TE", 2);
      expect(findNeedPositions(ids, players, ["QB", "RB", "WR", "TE"])).toEqual(["TE"]);
    });

    it("returns nothing without QB/RB/WR/TE slots", () => {
      expect(findNeedPositions([], {}, ["K", "DEF"])).toEqual([]);
    });
  });

  describe("buildTrendingAlerts", () => {
    const players = {
      mine: p({ full_name: "Mine", position: "WR" }),
      faRb: p({ full_name: "Free RB", position: "RB" }),
      faWr: p({ full_name: "Free WR", position: "WR" }),
      other: p({ full_name: "Other", position: "RB" }),
      noTeam: p({ full_name: "No Team", position: "RB", team: null }),
    };
    const base = {
      myPlayerIds: new Set(["mine"]),
      leagueRosteredIds: new Set(["mine", "other"]),
      needPositions: ["RB"],
      playersById: players,
      existingAlerts: [] as PlayerAlert[],
      detectedAt: T0,
    };

    it("alerts on my players (adds and drops) and available need-position adds", () => {
      const alerts = buildTrendingAlerts({
        ...base,
        adds: [
          { player_id: "mine", count: 1500 },
          { player_id: "faRb", count: 900 },
          { player_id: "faWr", count: 800 },
          { player_id: "other", count: 700 },
          { player_id: "noTeam", count: 600 },
        ],
        drops: [
          { player_id: "mine", count: 300 },
          { player_id: "faRb", count: 200 },
        ],
      });
      expect(alerts.map((a) => [a.type, a.scope, a.playerId, a.newValue])).toEqual([
        ["trendingAdd", "rostered", "mine", "1,500 adds (24h)"],
        ["trendingAdd", "available", "faRb", "900 adds (24h)"],
        ["trendingDrop", "rostered", "mine", "300 drops (24h)"],
      ]);
      expect(alerts.every((a) => a.oldValue === null)).toBeTrue();
    });

    it("does not repeat a trending alert within the dedupe window", () => {
      const existing = [
        alert({
          type: "trendingAdd",
          playerId: "mine",
          detectedAt: T0 - TRENDING_DEDUPE_MS + HOUR,
        }),
        alert({
          type: "trendingAdd",
          playerId: "faRb",
          detectedAt: T0 - TRENDING_DEDUPE_MS - HOUR,
        }),
      ];
      const alerts = buildTrendingAlerts({
        ...base,
        existingAlerts: existing,
        adds: [
          { player_id: "mine", count: 10 },
          { player_id: "faRb", count: 10 },
        ],
        drops: [],
      });
      expect(alerts.map((a) => a.playerId)).toEqual(["faRb"]);
    });
  });

  describe("mergeAlerts", () => {
    it("drops expired alerts, de-duplicates by id and sorts newest first", () => {
      const now = T0 + 2 * HOUR;
      const merged = mergeAlerts(
        [
          alert({ id: "old", detectedAt: now - ALERT_RETENTION_MS - 1 }),
          alert({ id: "a", detectedAt: T0, read: true }),
        ],
        [alert({ id: "a", detectedAt: T0 }), alert({ id: "b", detectedAt: T0 + HOUR })],
        now,
      );
      expect(merged.map((a) => a.id)).toEqual(["b", "a"]);
      expect(merged[1].read).toBeTrue();
    });

    it("caps the feed size", () => {
      const many = Array.from({ length: MAX_STORED_ALERTS + 5 }, (_, i) =>
        alert({ id: String(i), detectedAt: T0 + i }),
      );
      expect(mergeAlerts([], many, T0 + 1000).length).toBe(MAX_STORED_ALERTS);
    });
  });

  it("countUnread / markAllRead", () => {
    const alerts = [alert({ id: "1" }), alert({ id: "2", read: true }), alert({ id: "3" })];
    expect(countUnread(alerts)).toBe(2);
    const read = markAllRead(alerts);
    expect(countUnread(read)).toBe(0);
    expect(alerts[0].read).toBeFalse();
  });

  it("isCheckDue respects the check interval", () => {
    expect(isCheckDue(null, T0)).toBeTrue();
    expect(isCheckDue(T0, T0 + ALERT_CHECK_INTERVAL_MS - 1)).toBeFalse();
    expect(isCheckDue(T0, T0 + ALERT_CHECK_INTERVAL_MS)).toBeTrue();
    expect(isCheckDue(T0 + HOUR, T0)).toBeTrue();
  });

  describe("runAlertCheck", () => {
    const input = {
      myPlayerIds: ["1"],
      leagueRosteredIds: ["1"],
      rosterPositions: ["QB", "RB", "WR", "TE"],
      adds: [{ player_id: "1", count: 50 }],
      drops: [],
    };

    it("first run only creates a baseline", () => {
      const result = runAlertCheck({ ...input, stored: null, playersById: { "1": p() }, now: T0 });
      expect(result.isBaseline).toBeTrue();
      expect(result.newAlerts).toEqual([]);
      expect(result.next.alerts).toEqual([]);
      expect(result.next.baselineAt).toBe(T0);
      expect(result.next.lastCheckedAt).toBe(T0);
      expect(result.next.snapshot.players["1"]).toBeDefined();
    });

    it("later runs diff against the stored snapshot and keep the baseline time", () => {
      const first = runAlertCheck({ ...input, stored: null, playersById: { "1": p() }, now: T0 });
      const stored: StoredPlayerAlerts = first.next;
      const second = runAlertCheck({
        ...input,
        stored,
        playersById: { "1": p({ injury_status: "Questionable" }) },
        now: T0 + HOUR,
      });
      expect(second.isBaseline).toBeFalse();
      expect(second.newAlerts.map((a) => a.type)).toEqual(["injury", "trendingAdd"]);
      expect(second.next.alerts.length).toBe(2);
      expect(second.next.baselineAt).toBe(T0);
      expect(second.next.snapshot.players["1"].injuryStatus).toBe("Questionable");
    });
  });
});
