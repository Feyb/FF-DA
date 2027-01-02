/// <reference types="jasmine" />

import { TestBed } from "@angular/core/testing";
import { provideRouter } from "@angular/router";
import { type Observable, of, Subject, throwError } from "rxjs";
import { SleeperService } from "../../../core/adapters/sleeper/sleeper.service";
import type { League, LeagueRoster } from "../../../core/models";
import { TradeHintService } from "../../../core/services/trade-hint.service";
import { AppStore } from "../../../core/state/app.store";
import type { TradeHint } from "../../../core/utils/trade-hint.util";
import { TradeHintBadgeComponent } from "./trade-hint-badge.component";

const roster = (roster_id: number, owner_id: string, players: string[]) =>
  ({ roster_id, owner_id, players }) as LeagueRoster;
const MINE = roster(1, "me", ["my-unlucky", "my-lucky"]);
const THEIRS = roster(2, "other", ["their-unlucky", "their-lucky"]);

const hint = (kind: TradeHint["kind"], difference: number): TradeHint => {
  const points = { games: 4, real: 10 + difference, expected: 10, difference };
  return { kind, recent: points, season: points, allSeason: true };
};
const UNLUCKY = hint("buy", -4.2);
const LUCKY = hint("sell", 5);

describe("TradeHintBadgeComponent", () => {
  function render(playerId: string, rosters$: Observable<LeagueRoster[]> = of([MINE, THEIRS])) {
    const report = {
      season: 2026,
      weeks: [14, 15, 16, 17],
      seasonEnded: false,
      enoughGames: true,
      hints: new Map([
        ["my-unlucky", UNLUCKY],
        ["my-lucky", LUCKY],
        ["their-unlucky", UNLUCKY],
        ["their-lucky", LUCKY],
        ["free-unlucky", UNLUCKY],
      ]),
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: TradeHintService, useValue: { report$: of(report) } },
        { provide: SleeperService, useValue: { getLeagueRosters: () => rosters$ } },
      ],
    });
    const app = TestBed.inject(AppStore);
    app.setUser({ user_id: "me", username: "me", display_name: "Me", avatar: null });
    app.setSelectedLeague({ league_id: "l" } as League);
    const fixture = TestBed.createComponent(TradeHintBadgeComponent);
    fixture.componentRef.setInput("playerId", playerId);
    fixture.detectChanges();
    return () => {
      fixture.detectChanges();
      return (fixture.nativeElement as HTMLElement).textContent.replace(/\s+/g, " ").trim();
    };
  }

  it("REQ-BS-11: says Buy low for a player of another team", () => {
    expect(render("their-unlucky")()).toMatch(
      /Buy low\s*-4.2 points per game against expected, last 4 weeks\s*Open in calculator/,
    );
  });

  it("REQ-BS-11: says Sell high for a player of the user", () => {
    expect(render("my-lucky")()).toMatch(/Sell high\s*\+5.0 points per game/);
  });

  for (const id of ["my-unlucky", "their-lucky", "free-unlucky", "without-hint"]) {
    it(`REQ-BS-11: shows nothing for ${id}`, () => {
      expect(render(id)()).toBe("");
    });
  }

  it("REQ-BS-14: shows nothing for a user without a team", () => {
    expect(render("their-unlucky", of([THEIRS]))()).toBe("");
  });

  it("REQ-BS-14: shows nothing until the teams are known", () => {
    const rosters = new Subject<LeagueRoster[]>();
    const text = render("their-unlucky", rosters);
    expect(text()).toBe("");
    rosters.next([MINE, THEIRS]);
    expect(text()).toContain("Buy low");
  });

  it("REQ-BS-14: shows nothing when the teams cannot be loaded", () => {
    expect(
      render(
        "their-unlucky",
        throwError(() => new Error("offline")),
      )(),
    ).toBe("");
  });
});
