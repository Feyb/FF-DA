import { provideHttpClient } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { TestBed } from "@angular/core/testing";
import { of } from "rxjs";
import { FantasyCalcService } from "../adapters/fantasycalc/fantasycalc.service";
import { FantasyProsService } from "../adapters/fantasypros/fantasypros.service";
import { FlockRatingService } from "../adapters/flock/flock-rating.service";
import { KtcRatingService } from "../adapters/ktc/ktc-rating.service";
import { NflverseService } from "../adapters/nflverse/nflverse.service";
import { SleeperService } from "../adapters/sleeper/sleeper.service";
import { DraftPlayerRow, FantasyCalcPlayer, KtcPlayer, League, LeagueRoster } from "../models";
import { parseFcPickEntry } from "../utils/pick-name.util";
import {
  blendDynastyValue,
  buildOwnedPicks,
  buildPickValueTable,
  buildRankToValueCurve,
  buildTradeValueMap,
  isRedraftLeague,
  pickSeasons,
  pickTierForStanding,
  rescaleTo10k,
  resolvePickValue,
  TradeValueService,
} from "./trade-value.service";

const fc = (
  playerName: string,
  value: number,
  extra: Partial<FantasyCalcPlayer> = {},
): FantasyCalcPlayer => ({
  playerName,
  sleeperId: null,
  position: "PICK",
  value,
  overallRank: null,
  positionRank: null,
  trend30Day: null,
  redraftValue: null,
  combinedValue: null,
  stdev: null,
  ...extra,
});

describe("trade-value.service (pure helpers)", () => {
  it("rescales so the #1 asset = 10000", () => {
    expect(rescaleTo10k(5000, 10000)).toBe(5000);
    expect(rescaleTo10k(4000, 8000)).toBe(5000);
    expect(rescaleTo10k(100, 0)).toBe(0);
  });

  it("renormalises weights over present sources", () => {
    expect(blendDynastyValue({ fc: 8000, ktc: 6000 })).toBeCloseTo(7000);
    expect(blendDynastyValue({ fc: 8000, ktc: 6000, flock: 4000, fp: 2000 })).toBeCloseTo(
      0.35 * 8000 + 0.35 * 6000 + 0.15 * 4000 + 0.15 * 2000,
    );
    expect(blendDynastyValue({ flock: 5000 })).toBe(5000);
    expect(blendDynastyValue({})).toBe(0);
  });

  it("builds an interpolating rank→value curve", () => {
    const curve = buildRankToValueCurve([100, 300, 200]);
    expect(curve(1)).toBe(300);
    expect(curve(1.5)).toBe(250);
    expect(curve(99)).toBe(100);
    expect(curve(0)).toBe(0);
  });

  it("parses FantasyCalc pick names and ids", () => {
    expect(parseFcPickEntry(fc("2026 Early 1st", 1))).toEqual({
      season: "2026",
      round: 1,
      tier: "Early",
    });
    expect(parseFcPickEntry(fc("2028 2nd", 1))).toEqual({ season: "2028", round: 2, tier: null });
    expect(parseFcPickEntry(fc("2026 Pick 1.10", 1))).toEqual({
      season: "2026",
      round: 1,
      tier: "Late",
    });
    expect(parseFcPickEntry(fc("Something", 1, { sleeperId: "FP_2028_1" }))).toEqual({
      season: "2028",
      round: 1,
      tier: null,
    });
    expect(parseFcPickEntry(fc("Josh Allen", 1))).toBeNull();
  });

  it("maps standings to Early/Mid/Late (12 teams)", () => {
    expect(pickTierForStanding(1, 12)).toBe("Late");
    expect(pickTierForStanding(4, 12)).toBe("Late");
    expect(pickTierForStanding(5, 12)).toBe("Mid");
    expect(pickTierForStanding(8, 12)).toBe("Mid");
    expect(pickTierForStanding(9, 12)).toBe("Early");
    expect(pickTierForStanding(12, 12)).toBe("Early");
  });

  it("resolves pick values with fallbacks", () => {
    const table = buildPickValueTable([
      fc("2026 Early 1st", 6000),
      fc("2026 Mid 1st", 5000),
      fc("2026 Late 1st", 4000),
      fc("2027 1st", 4500),
    ]);
    expect(resolvePickValue(table, "2026", 1, "Early")).toBe(6000);
    expect(resolvePickValue(table, "2027", 1, null)).toBe(4500);
    expect(resolvePickValue(table, "2026", 1, null)).toBe(5000); // Mid
    expect(resolvePickValue(table, "2027", 1, "Late")).toBe(4500); // generic fallback
    expect(resolvePickValue(table, "2026", 5, "Early")).toBe(0); // round not shipped
  });

  it("applies traded picks to ownership", () => {
    const owned = buildOwnedPicks(
      [1, 2],
      [{ season: "2026", round: 1, roster_id: 1, previous_owner_id: 1, owner_id: 2 }],
      ["2026"],
      1,
    );
    expect(owned.get(1)).toEqual([]);
    expect(owned.get(2)?.map((p) => p.originalRosterId)).toEqual([1, 2]);
  });

  it("derives pick seasons and league type", () => {
    expect(pickSeasons({ season: "2026", status: "pre_draft" })).toEqual(["2026", "2027", "2028"]);
    expect(pickSeasons({ season: "2026", status: "in_season" })).toEqual(["2027", "2028", "2029"]);
    expect(isRedraftLeague({ settings: { type: 0 } })).toBeTrue();
    expect(isRedraftLeague({ settings: { type: 2 } })).toBeFalse();
  });

  it("REQ-TR-02: FantasyPros counts 15 % and is worth the FantasyCalc value at its place", () => {
    const fcDynasty = [
      fc("A", 10000, { position: "RB", sleeperId: "a" }),
      fc("B", 6000, { position: "RB", sleeperId: "b" }),
      fc("C", 2000, { position: "RB", sleeperId: "c" }),
    ];
    const valueOfB = (fpAdpRank: number | null) => {
      const player = (playerId: string, ktcValue: number, over: Partial<DraftPlayerRow> = {}) =>
        ({
          playerId,
          fullName: playerId,
          position: "RB",
          ktcValue,
          averageRank: null,
          fpAdpRank: null,
          ...over,
        }) as DraftPlayerRow;
      return buildTradeValueMap({
        rows: [player("a", 8000), player("b", 4000, { averageRank: 2, fpAdpRank })],
        fcDynasty,
        rosters: [],
        rosterPositions: [],
        ownedPicks: new Map(),
        pickSeasons: [],
      }).assets.get("b")!.dynastyValue;
    };
    // 0.35 x 6000 + 0.35 x 5000 + 0.15 x 6000 (Flock, 2nd) + 0.15 x 2000 (FantasyPros, 3rd)
    expect(valueOfB(3)).toBeCloseTo(5050);
    expect(valueOfB(null)).toBeCloseTo(4750 / 0.85);
  });

  it("builds a value map with missing sources and standings-based pick tiers", () => {
    const row = (
      playerId: string,
      ktcValue: number | null,
      position: DraftPlayerRow["position"] = "RB",
    ) =>
      ({
        playerId,
        fullName: playerId,
        position,
        age: 24,
        ktcValue,
        averageRank: null,
        fpAdpRank: null,
      }) as DraftPlayerRow;
    const fcDynasty = [
      fc("Star", 10000, { position: "RB", sleeperId: "star", redraftValue: 8000 }),
      fc("2027 Early 1st", 5000),
      fc("2027 Late 1st", 3000),
    ];
    const rosters = [
      { roster_id: 1, players: ["star"] },
      { roster_id: 2, players: ["bench"] },
    ] as LeagueRoster[];
    const map = buildTradeValueMap({
      rows: [row("star", 9000), row("bench", 4500), row("nobody", null)],
      fcDynasty,
      rosters,
      rosterPositions: ["RB"],
      ownedPicks: buildOwnedPicks([1, 2], [], ["2027"], 1),
      pickSeasons: ["2027"],
    });
    expect(map.assets.get("star")?.dynastyValue).toBeCloseTo(10000);
    expect(map.assets.get("star")?.redraftValue).toBeCloseTo(10000);
    // KTC-only: 4500 / 9000 → 5000; no redraft value = 0, so a stash does not help a contender
    expect(map.assets.get("bench")?.dynastyValue).toBeCloseTo(5000);
    expect(map.assets.get("bench")?.redraftValue).toBe(0);
    expect(map.assets.has("nobody")).toBeFalse();
    expect(map.standings.get(1)).toBe(1);
    // Roster 1 is the strongest of 2 → its pick is Late; roster 2's is Mid (2 teams),
    // and FC ships no Mid entry → mean of the tiers.
    expect(map.assets.get("pick:2027:1:1")?.name).toBe("2027 Late 1st");
    expect(map.assets.get("pick:2027:1:1")?.dynastyValue).toBeCloseTo(3000);
    expect(map.assets.get("pick:2027:1:2")?.dynastyValue).toBeCloseTo(4000);
    expect(map.pickOwners.get("pick:2027:1:2")).toBe(2);
  });
});

describe("TradeValueService", () => {
  it("REQ-BS-10: gives the same values with and without expected points", async () => {
    const names = { a: "Lucky Back", b: "Unlucky Back" };
    const entries = Object.entries(names);
    const ktc = entries.map(([, playerName], i) => ({
      playerName,
      position: "RB",
      team: "SEA",
      rookie: false,
      value: 9000 - i * 3000,
      rank: i + 1,
    })) as KtcPlayer[];
    const values = entries.map(([sleeperId, name], i) =>
      fc(name, 8000 - i * 2000, { position: "RB", sleeperId }),
    );
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: SleeperService,
          useValue: {
            getAllPlayers: () =>
              of(
                Object.fromEntries(
                  entries.map(([id, full_name]) => [
                    id,
                    { full_name, position: "RB", team: "SEA" },
                  ]),
                ),
              ),
          },
        },
        { provide: KtcRatingService, useValue: { fetchPlayers: () => of(ktc) } },
        {
          provide: FlockRatingService,
          useValue: { fetchPlayers: () => of([]), fetchRookies: () => of([]) },
        },
        { provide: FantasyProsService, useValue: { getRankings: () => of([]) } },
        { provide: FantasyCalcService, useValue: { getValues: () => of(values) } },
      ],
    });
    const service = TestBed.inject(TradeValueService);
    const dynastyValues = async () => {
      const { assets } = await service.buildValueMap({
        league: {
          season: "2026",
          settings: { type: 2 },
          roster_positions: ["RB"],
        } as Partial<League> as League,
        rosters: [{ roster_id: 1, players: ["a", "b"] }] as LeagueRoster[],
        tradedPicks: [],
      });
      return entries.map(([id]) => assets.get(id)?.dynastyValue);
    };
    const before = await dynastyValues();

    let players = 0;
    TestBed.inject(NflverseService).expectedPoints$.subscribe((points) => (players = points.size));
    const line = { rush_yd: 120, rush_td: 2 };
    TestBed.inject(HttpTestingController)
      .expectOne((request) => request.url.includes("expected-points"))
      .flush({
        season: 2026,
        players: [{ player_id: "b", weeks: [{ week: 17, real: {}, expected: line }] }],
      });

    expect(players).toBe(1);
    expect(before).toEqual([10000, jasmine.any(Number)]);
    expect(await dynastyValues()).toEqual(before);
  });
});
