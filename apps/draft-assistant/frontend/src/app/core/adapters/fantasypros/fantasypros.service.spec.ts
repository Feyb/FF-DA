import { provideHttpClient } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { TestBed } from "@angular/core/testing";
import type { FantasyProsPlayer } from "../../models";
import { FantasyProsService } from "./fantasypros.service";

const love = (date: string): FantasyProsPlayer => ({
  playerName: "Jeremiyah Love",
  sleeperId: "13287",
  position: "RB",
  team: "ARI",
  rank: 1,
  averageRank: 1,
  best: 1,
  worst: 1,
  spread: 0,
  date,
});

describe("FantasyProsService", () => {
  const load = (body: FantasyProsPlayer[]): FantasyProsPlayer[] => {
    let players: FantasyProsPlayer[] | undefined;
    TestBed.inject(FantasyProsService)
      .getRankings("rookie")
      .subscribe((list) => (players = list));
    TestBed.inject(HttpTestingController)
      .expectOne("assets/fantasypros/players-rookie.json")
      .flush(body);
    return players!;
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    jasmine.clock().install().mockDate(new Date("2027-12-25T12:00:00Z"));
  });

  afterEach(() => jasmine.clock().uninstall());

  it("REQ-SRC-03: uses a list that is at most 365 days old", () => {
    const list = [love("2026-12-26")];
    expect(load(list)).toEqual(list);
  });

  it("REQ-SRC-03: ignores a list that is older than 365 days", () => {
    expect(load([love("2026-12-24")])).toEqual([]);
  });

  it("gives an empty list for an empty file", () => {
    expect(load([])).toEqual([]);
  });
});
