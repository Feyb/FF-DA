import { TestBed } from "@angular/core/testing";
import { of } from "rxjs";
import { FantasyCalcService } from "../adapters/fantasycalc/fantasycalc.service";
import { FantasyProsAdpService } from "../adapters/fantasypros/fantasypros-adp.service";
import { FfcAdpService } from "../adapters/ffc/ffc-adp.service";
import { FlockRatingService } from "../adapters/flock/flock-rating.service";
import { KtcRatingService } from "../adapters/ktc/ktc-rating.service";
import { SleeperService } from "../adapters/sleeper/sleeper.service";
import { FantasyCalcPlayer, FlockPlayer, KtcPlayer, SleeperCatalogPlayer } from "../models";
import { PlayerNormalizationService } from "./player-normalization.service";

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
  const getValues = jasmine.createSpy("getValues");
  const getAdp = jasmine.createSpy("getAdp");
  let ktcPlayers: KtcPlayer[];
  let flockPlayers: FlockPlayer[];

  beforeEach(() => {
    ktcPlayers = [
      ktc("Kenneth Walker III"),
      ktc("Omar Cooper Jr.", { position: "WR", team: "FA", rookie: true, value: 3000 }),
    ];
    flockPlayers = [];
    getValues.calls.reset();
    getAdp.calls.reset();
    getValues.and.returnValue(of([] as FantasyCalcPlayer[]));
    getAdp.and.returnValue(of([]));
    TestBed.configureTestingModule({
      providers: [
        { provide: SleeperService, useValue: { getAllPlayers: () => of(catalog) } },
        { provide: KtcRatingService, useValue: { fetchPlayers: () => of(ktcPlayers) } },
        {
          provide: FlockRatingService,
          useValue: { fetchPlayers: () => of(flockPlayers), fetchRookies: () => of([]) },
        },
        {
          provide: FantasyProsAdpService,
          useValue: { getSuperflexADPRankings: () => of([]), get1QBADPRankings: () => of([]) },
        },
        { provide: FantasyCalcService, useValue: { getValues } },
        { provide: FfcAdpService, useValue: { getAdp } },
      ],
    });
  });

  it("keeps the KTC value and rookie flag of a rookie whose name has a suffix", async () => {
    const rows = await TestBed.inject(PlayerNormalizationService).buildPlayerRows({
      format: { isSuperflex: false, isRookie: false },
      season: 2026,
    });
    const cooper = rows.find((r) => r.playerId === "13276");
    expect(cooper?.ktcValue).toBe(3000);
    expect(cooper?.rookie).toBeTrue();
    expect(rows.find((r) => r.playerId === "8151")?.ktcValue).toBe(5000);
    expect(rows.find((r) => r.playerId === "13277")?.ktcValue).toBeNull();
  });
});
