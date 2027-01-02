/// <reference types="jasmine" />

import { Component, input, signal } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { of } from "rxjs";
import { NflverseService } from "../../../core/adapters/nflverse/nflverse.service";
import { TradeHintService } from "../../../core/services/trade-hint.service";
import { buildMockRow } from "../../mock-draft/mock-draft.testing";
import { PlayerStatsPanelComponent } from "../../../shared/components/player-stats-panel/player-stats-panel.component";
import { DRAFT_CARDS_SOURCE, type DraftCardsSource } from "../draft-cards-source";
import { SidePanelComponent } from "../../../shared/components/side-panel";
import { PlayerDetailDrawerComponent } from "./player-detail-drawer.component";

@Component({ selector: "app-player-stats-panel", template: "" })
class StatsPanelStub {
  readonly playerId = input<string>();
  readonly position = input<string>();
}

@Component({
  imports: [PlayerDetailDrawerComponent, SidePanelComponent],
  template: "<app-player-detail-drawer /><app-side-panel />",
})
class ShellStub {}

describe("PlayerDetailDrawerComponent", () => {
  function render(playerId: string): ComponentFixture<ShellStub> {
    const source: Partial<DraftCardsSource> = {
      selectedDetailPlayerId: signal(playerId),
      enrichedRows: signal([
        buildMockRow({
          playerId: "7564",
          fullName: "Ja'Marr Chase",
          position: "WR",
          fpAdpRank: 2,
          fpDetails: { best: 1, worst: 6, spread: 1.67, date: "2026-12-25" },
        }),
        buildMockRow({
          playerId: "1",
          fullName: "Undrafted Rookie",
          position: "WR",
          fpAdpRank: null,
        }),
      ]),
      needMultiplierByPlayer: signal(new Map()),
      mcConfidenceByPlayer: signal(new Map()),
      selectDetailPlayer: () => undefined,
    };
    const nflverse = {
      playerStats$: of(new Map([["7564", { season: 2025, games: 16, wopr: 0.69 }]])),
      draftPicks$: of(new Map([["7564", { season: 2021, round: 1, pick: 5 }]])),
      pfrAdvStats$: of(new Map()),
      ngsStats$: of(new Map()),
      ffOpportunity$: of(new Map()),
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: DRAFT_CARDS_SOURCE, useValue: source },
        { provide: NflverseService, useValue: nflverse },
        { provide: TradeHintService, useValue: { report$: of(null) } },
      ],
    });
    TestBed.overrideComponent(PlayerDetailDrawerComponent, {
      remove: { imports: [PlayerStatsPanelComponent] },
      add: { imports: [StatsPanelStub] },
    });
    const fixture = TestBed.createComponent(ShellStub);
    fixture.detectChanges();
    return fixture;
  }

  function stat(fixture: ComponentFixture<unknown>, label: string): string | undefined {
    const cells = [...(fixture.nativeElement as HTMLElement).querySelectorAll("td")];
    const cell = cells.find((c) => c.textContent?.trim() === label);
    return cell?.nextElementSibling?.textContent?.trim();
  }

  it("shows the NFL draft pick and the games played, matched by Sleeper ID", () => {
    const fixture = render("7564");
    expect(stat(fixture, "NFL Draft")).toBe("2021 R1 #5");
    expect(stat(fixture, "Games")).toBe("16");
  });

  it("REQ-SRC-14: shows FP Rank with best, worst, spread and date", () => {
    const fixture = render("7564");
    expect(stat(fixture, "FP Rank")).toBe("#2");
    expect(stat(fixture, "Best")).toBe("#1");
    expect(stat(fixture, "Worst")).toBe("#6");
    expect(stat(fixture, "Spread")).toBe("1.7");
    expect(stat(fixture, "Date")).toBe("Dec 25, 2026");
  });

  it("REQ-SRC-14: shows dashes for a player whom FantasyPros does not rank", () => {
    const fixture = render("1");
    for (const label of ["FP Rank", "Best", "Worst", "Spread", "Date"]) {
      expect(stat(fixture, label)).withContext(label).toBe("—");
    }
  });

  it("shows a dash for a player without NFL data", () => {
    const fixture = render("1");
    expect(stat(fixture, "NFL Draft")).toBe("—");
    expect(stat(fixture, "Games")).toBe("—");
  });
});
