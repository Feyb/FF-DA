import { TestBed } from "@angular/core/testing";
import { of } from "rxjs";
import { FantasyCalcService } from "../adapters/fantasycalc/fantasycalc.service";
import { FantasyProsService } from "../adapters/fantasypros/fantasypros.service";
import { FfcAdpService } from "../adapters/ffc/ffc-adp.service";
import { FlockRatingService } from "../adapters/flock/flock-rating.service";
import { KtcRatingService } from "../adapters/ktc/ktc-rating.service";
import { SleeperAdpService } from "../adapters/sleeper/sleeper-adp.service";
import { SleeperService } from "../adapters/sleeper/sleeper.service";
import {
  FantasyCalcPlayer,
  FantasyProsPlayer,
  FlockPlayer,
  KtcPlayer,
  SleeperCatalogPlayer,
} from "../models";
import { LeagueFormat, PlayerNormalizationService } from "./player-normalization.service";

const ktc = (playerName: string, over: Partial<KtcPlayer> = {}): KtcPlayer =>
  ({
    playerName,
    position: "RB",
    team: "SEA",
    rookie: false,
    value: 5000,
    rank: 10,
    ...over,
  }) as KtcPlayer;

describe("PlayerNormalizationService", () => {
  const catalog: Record<string, SleeperCatalogPlayer> = {
    "8151": { full_name: "Kenneth Walker", position: "RB", team: "SEA" },
    "13276": { full_name: "Omar Cooper", position: "WR", team: null },
    "13277": { full_name: "Somebody Else", position: "WR", team: "NYJ" },
  };
  const inactive = { position: "QB", active: true, status: "Inactive", injury_status: "IR" };
  const withInactive: Record<string, SleeperCatalogPlayer> = {
    ...catalog,
    "1": { ...inactive, full_name: "On Reserve", team: "BAL" },
    "2": { ...inactive, full_name: "Without Team", team: null },
    "3": { ...inactive, full_name: "Retired Player", team: "BAL", active: false },
  };
  let players = catalog;
  const getValues = jasmine.createSpy("getValues");
  const getAdp = jasmine.createSpy("getAdp");
  const getRankings = jasmine.createSpy("getRankings");
  const getSleeperAdp = jasmine.createSpy("getSleeperAdp");
  let ktcPlayers: KtcPlayer[];
  let flockPlayers: FlockPlayer[];

  beforeEach(() => {
    players = catalog;
    ktcPlayers = [
      ktc("Kenneth Walker III"),
      ktc("Omar Cooper Jr.", { position: "WR", team: "FA", rookie: true, value: 3000 }),
    ];
    flockPlayers = [];
    getValues.calls.reset();
    getAdp.calls.reset();
    getRankings.calls.reset();
    getRankings.and.returnValue(of([]));
    getValues.and.returnValue(of([] as FantasyCalcPlayer[]));
    getAdp.and.returnValue(of([]));
    getSleeperAdp.calls.reset();
    getSleeperAdp.and.returnValue(of(new Map([["8151", 12.3]])));
    TestBed.configureTestingModule({
      providers: [
        { provide: SleeperService, useValue: { getAllPlayers: () => of(players) } },
        { provide: KtcRatingService, useValue: { fetchPlayers: () => of(ktcPlayers) } },
        {
          provide: FlockRatingService,
          useValue: { fetchPlayers: () => of(flockPlayers), fetchRookies: () => of([]) },
        },
        {
          provide: FantasyProsService,
          useValue: { getRankings },
        },
        { provide: FantasyCalcService, useValue: { getValues } },
        { provide: FfcAdpService, useValue: { getAdp } },
        { provide: SleeperAdpService, useValue: { getAdp: getSleeperAdp } },
      ],
    });
  });

  it("keeps the KTC value and rookie flag of a rookie whose name has a suffix", async () => {
    const rows = await TestBed.inject(PlayerNormalizationService).buildPlayerRows({
      format: { isSuperflex: false, mode: "startup" },
      season: 2026,
    });
    const cooper = rows.find((r) => r.playerId === "13276");
    expect(cooper?.ktcValue).toBe(3000);
    expect(cooper?.rookie).toBeTrue();
    expect(rows.find((r) => r.playerId === "8151")?.ktcValue).toBe(5000);
    expect(rows.find((r) => r.playerId === "13277")?.ktcValue).toBeNull();
  });

  const load = (format: LeagueFormat) =>
    TestBed.inject(PlayerNormalizationService).buildPlayerRows({ format, season: 2026 });

  it("REQ-SRC-16: lists an injured reserve player of an NFL team, but nobody who has no team", async () => {
    players = withInactive;
    const names = (await load({ isSuperflex: false, mode: "startup" })).map((r) => r.fullName);
    expect(names).toContain("On Reserve");
    expect(names).not.toContain("Without Team");
    expect(names).not.toContain("Retired Player");
  });

  it("REQ-SRC-17: a player of this season's class is a rookie, also when KTC does not list him", async () => {
    const wr = { position: "WR", team: "BAL" };
    players = {
      "1": { ...wr, full_name: "This Class", metadata: { rookie_year: "2026" } },
      "2": { ...wr, full_name: "Class Before", metadata: { rookie_year: "2025" } },
      "3": { ...wr, full_name: "Unknown Class", metadata: { rookie_year: "0" } },
      "4": { ...wr, full_name: "Without Metadata", metadata: null },
      "5": { ...wr, full_name: "Not Signed", team: null, metadata: { rookie_year: "2026" } },
    };
    const rows = await load({ isSuperflex: false, mode: "rookie" });
    const rookies = rows.filter((r) => r.rookie).map((r) => r.fullName);
    expect(rookies).toEqual(["This Class", "Not Signed"]);
  });

  it("loads dynasty values and dynasty ADP for a startup draft, and no redraft list", async () => {
    await load({ isSuperflex: false, mode: "startup" });
    expect(getValues.calls.allArgs()).toEqual([["1qb-dynasty"]]);
    expect(getAdp.calls.allArgs()).toEqual([["dynasty"]]);
  });

  it("loads redraft values and the ADP list of the league's scoring", async () => {
    await load({ isSuperflex: false, mode: "redraft", receptionPoints: 0.5 });
    await load({ isSuperflex: false, mode: "redraft", receptionPoints: 1 });
    await load({ isSuperflex: false, mode: "redraft", receptionPoints: 0 });
    await load({ isSuperflex: true, mode: "redraft", receptionPoints: 0.5 });
    expect(getAdp.calls.allArgs()).toEqual([["half-ppr"], ["ppr"], ["standard"], ["superflex"]]);
    expect(getValues.calls.allArgs()).toEqual([
      ["1qb-redraft"],
      ["1qb-redraft"],
      ["1qb-redraft"],
      ["superflex-redraft"],
    ]);
  });

  it("REQ-SRC-05: loads the FantasyPros list of the draft mode and quarterback format", async () => {
    await load({ isSuperflex: false, mode: "startup" });
    await load({ isSuperflex: true, mode: "startup" });
    await load({ isSuperflex: false, mode: "rookie" });
    await load({ isSuperflex: true, mode: "rookie" });
    await load({ isSuperflex: true, mode: "redraft" });
    expect(getRankings.calls.allArgs()).toEqual([
      ["1qb"],
      ["superflex"],
      ["rookie"],
      ["rookie"],
      ["redraft"],
    ]);
  });

  it("REQ-MATCH-01: a FantasyPros player is found by Sleeper ID, otherwise by name", async () => {
    const entry = (over: Partial<FantasyProsPlayer>) =>
      ({ sleeperId: null, position: "WR", team: null, ...over }) as FantasyProsPlayer;
    getRankings.and.returnValue(
      of([
        entry({ playerName: "S. Else", sleeperId: "13277", rank: 1 }),
        entry({ playerName: "Omar Cooper Jr.", team: "NYJ", rank: 2 }),
      ]),
    );
    const rows = await load({ isSuperflex: false, mode: "rookie" });
    const rankOf = (id: string) => rows.find((r) => r.playerId === id)?.fpAdpRank;
    expect(rankOf("13277")).toBe(1);
    expect(rankOf("8151")).toBeNull();
    expect(rankOf("13276")).toBe(2);
  });

  it("REQ-SRC-14: a row has best, worst, spread and date of its FantasyPros entry", async () => {
    getRankings.and.returnValue(
      of([
        {
          playerName: "S. Else",
          sleeperId: "13277",
          position: "WR",
          team: null,
          rank: 9,
          averageRank: 11.2,
          best: 4,
          worst: 20,
          spread: 3.35,
          date: "2026-12-25",
        },
      ]),
    );
    const rows = await load({ isSuperflex: false, mode: "rookie" });
    const detailsOf = (id: string) => rows.find((r) => r.playerId === id)?.fpDetails;
    expect(detailsOf("13277")).toEqual({ best: 4, worst: 20, spread: 3.35, date: "2026-12-25" });
    expect(detailsOf("8151")).toBeNull();
  });

  it("does not use a 1QB dynasty ADP list for superflex", async () => {
    await load({ isSuperflex: true, mode: "startup" });
    await load({ isSuperflex: true, mode: "rookie" });
    expect(getAdp).not.toHaveBeenCalled();
  });

  it("REQ-SRC-07: loads the Sleeper ADP list that fits the draft", async () => {
    const lists: [LeagueFormat, string][] = [
      [{ isSuperflex: true, mode: "startup", receptionPoints: 1 }, "adp_dynasty_2qb"],
      [{ isSuperflex: false, mode: "startup", receptionPoints: 1 }, "adp_dynasty_ppr"],
      [{ isSuperflex: false, mode: "startup", receptionPoints: 0.5 }, "adp_dynasty_half_ppr"],
      [{ isSuperflex: false, mode: "startup", receptionPoints: 0 }, "adp_dynasty_std"],
      [{ isSuperflex: true, mode: "redraft", receptionPoints: 0.5 }, "adp_2qb"],
      [{ isSuperflex: false, mode: "redraft", receptionPoints: 1 }, "adp_ppr"],
      [{ isSuperflex: false, mode: "redraft", receptionPoints: 0.5 }, "adp_half_ppr"],
      [{ isSuperflex: false, mode: "redraft", receptionPoints: 0 }, "adp_std"],
    ];
    for (const [format, list] of lists) {
      const rows = await load(format);
      expect(getSleeperAdp.calls.mostRecent().args).toEqual([2026, list]);
      expect(rows.find((r) => r.playerId === "8151")?.sleeperAdp).toBe(12.3);
      expect(rows.find((r) => r.playerId === "13277")?.sleeperAdp).toBeNull();
    }
  });

  it("REQ-SRC-09: loads no Sleeper ADP for a rookie draft", async () => {
    const rows = await load({ isSuperflex: true, mode: "rookie" });
    expect(getSleeperAdp).not.toHaveBeenCalled();
    expect(rows.every((r) => r.sleeperAdp === null)).toBeTrue();
  });
});
