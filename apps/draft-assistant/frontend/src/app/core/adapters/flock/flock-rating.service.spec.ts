/// <reference types="jasmine" />

import { TestBed } from "@angular/core/testing";
import { provideHttpClient } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { FlockRatingService } from "./flock-rating.service";
import { nflSeason, rookieClass } from "../../utils/season.util";

const API_URL = "https://api.flockfantasy.com/rankings";
const RESPONSE = {
  data: [
    {
      playerName: " Bijan Robinson ",
      position: "RB",
      team: "ATL",
      averageRank: 1.2,
      averageTier: 1,
      averagePositionalRank: 1,
      averagePositionalTier: 1,
    },
  ],
};

describe("FlockRatingService", () => {
  let service: FlockRatingService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(FlockRatingService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it("loads live rankings for the current season", (done) => {
    service.fetchPlayers(true).subscribe((players) => {
      expect(players.length).toBe(1);
      expect(players[0].playerName).toBe("Bijan Robinson");
      done();
    });

    const req = http.expectOne((r) => r.url === API_URL);
    expect(req.request.params.get("format")).toBe("SUPERFLEX");
    expect(req.request.params.get("year")).toBe(String(nflSeason()));
    expect(req.request.params.get("pickType")).toBe("hybrid");
    req.flush(RESPONSE);
  });

  it("falls back to the asset when the API fails", (done) => {
    service.fetchPlayers(false).subscribe((players) => {
      expect(players.length).toBe(1);
      done();
    });

    http.expectOne((r) => r.url === API_URL).error(new ProgressEvent("error"));
    http.expectOne("assets/flock/players-1qb.json").flush(RESPONSE);
  });

  it("tries the previous rookie class when the next one is not published yet", (done) => {
    service.fetchRookies(false).subscribe((players) => {
      expect(players.length).toBe(1);
      done();
    });

    const next = http.expectOne(
      (r) => r.url === API_URL && r.params.get("year") === String(rookieClass()),
    );
    expect(next.request.params.get("format")).toBe("PROSPECTS");
    next.flush({ data: [] });

    http
      .expectOne((r) => r.url === API_URL && r.params.get("year") === String(rookieClass() - 1))
      .flush(RESPONSE);
  });
});
