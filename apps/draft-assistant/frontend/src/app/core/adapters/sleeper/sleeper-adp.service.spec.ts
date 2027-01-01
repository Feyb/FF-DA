import { provideHttpClient } from "@angular/common/http";
import { HttpTestingController, provideHttpClientTesting } from "@angular/common/http/testing";
import { TestBed } from "@angular/core/testing";
import { SleeperAdpList, SleeperAdpService } from "./sleeper-adp.service";

const LIVE = "https://api.sleeper.app/v1/projections/nfl/regular/2026";
const COPY = "assets/sleeper-stats/adp-2026.json";

/** Like the recorded answer: 999 means "not drafted", and projected stats are in the same object. */
const answer = (adpOfFirst: number) =>
  Object.fromEntries(
    Array.from({ length: 30 }, (_, i) => [
      String(100 + i),
      { adp_ppr: adpOfFirst + i, adp_2qb: 999, adp_dynasty: 999, gp: 18 },
    ]),
  );

describe("SleeperAdpService (REQ-SRC-05, REQ-SRC-06)", () => {
  let service: SleeperAdpService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(SleeperAdpService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  function load(list: SleeperAdpList): ReadonlyMap<string, number> | undefined {
    let adp: ReadonlyMap<string, number> | undefined;
    service.getAdp(2026, list).subscribe((value) => (adp = value));
    return adp;
  }

  it("uses the live list and loads a season once for all its lists", () => {
    load("adp_ppr");
    http.expectOne(LIVE).flush(answer(1.5));

    expect(load("adp_ppr")?.get("100")).toBe(1.5);
    expect(load("adp_2qb")?.size).toBe(0);
  });

  it("uses the copy when the live list fails", () => {
    load("adp_ppr");
    http.expectOne(LIVE).flush("down", { status: 500, statusText: "Error" });
    http.expectOne(COPY).flush(answer(4));

    expect(load("adp_ppr")?.get("100")).toBe(4);
  });

  it("uses the copy when nobody has an ADP in the live list", () => {
    load("adp_ppr");
    http.expectOne(LIVE).flush({ "100": { adp_ppr: 999, gp: 18 } });
    http.expectOne(COPY).flush(answer(4));

    expect(load("adp_ppr")?.size).toBe(30);
  });

  it("is empty when both are missing", () => {
    load("adp_ppr");
    http.expectOne(LIVE).error(new ProgressEvent("error"));
    http.expectOne(COPY).flush("", { status: 404, statusText: "Not Found" });

    expect(load("adp_ppr")?.size).toBe(0);
  });
});
