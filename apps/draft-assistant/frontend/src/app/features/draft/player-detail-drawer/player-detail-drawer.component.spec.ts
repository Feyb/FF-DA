/// <reference types="jasmine" />

import { Component, input, signal } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { buildMockRow } from "../../mock-draft/mock-draft.testing";
import { PlayerStatsPanelComponent } from "../../../shared/components/player-stats-panel/player-stats-panel.component";
import { DraftStore } from "../draft.store";
import { PlayerSidebarComponent } from "../../../shared/components/player-sidebar";
import { PlayerDetailDrawerComponent } from "./player-detail-drawer.component";

@Component({ selector: "app-player-stats-panel", template: "" })
class StatsPanelStub {
  readonly playerId = input<string>();
  readonly position = input<string>();
}

@Component({
  imports: [PlayerDetailDrawerComponent, PlayerSidebarComponent],
  template: "<app-player-detail-drawer /><app-player-sidebar />",
})
class ShellStub {}

describe("PlayerDetailDrawerComponent", () => {
  function render(playerId: string): ComponentFixture<ShellStub> {
    const store = {
      selectedDetailPlayerId: signal(playerId),
      enrichedRows: signal([
        buildMockRow({ playerId: "7564", fullName: "Ja'Marr Chase", position: "WR" }),
        buildMockRow({ playerId: "1", fullName: "Undrafted Rookie", position: "WR" }),
      ]),
      playerStatsMap: signal(new Map([["7564", { season: 2025, games: 16, wopr: 0.69 }]])),
      draftPicksMap: signal(new Map([["7564", { season: 2021, round: 1, pick: 5 }]])),
      pfrStatsMap: signal(new Map()),
      ngsStatsMap: signal(new Map()),
      ffOppMap: signal(new Map()),
      needMultiplierByPlayer: signal(new Map()),
      mcConfidenceByPlayer: signal(new Map()),
      effScoreByPlayer: signal(new Map()),
      wcsExplanationByPlayer: signal(new Map()),
      selectDetailPlayer: () => undefined,
    };
    TestBed.configureTestingModule({ providers: [{ provide: DraftStore, useValue: store }] });
    TestBed.overrideComponent(PlayerDetailDrawerComponent, {
      remove: { imports: [PlayerStatsPanelComponent] },
      add: { imports: [StatsPanelStub] },
    });
    const fixture = TestBed.createComponent(ShellStub);
    fixture.detectChanges();
    return fixture;
  }

  function stat(fixture: ComponentFixture<unknown>, label: string): string | undefined {
    const cells = [...(fixture.nativeElement as HTMLElement).querySelectorAll("td.stat-label")];
    const cell = cells.find((c) => c.textContent?.trim() === label);
    return cell?.nextElementSibling?.textContent?.trim();
  }

  it("shows the NFL draft pick and the games played, matched by Sleeper ID", () => {
    const fixture = render("7564");
    expect(stat(fixture, "NFL Draft")).toBe("2021 R1 #5");
    expect(stat(fixture, "Games")).toBe("16");
  });

  it("shows a dash for a player without NFL data", () => {
    const fixture = render("1");
    expect(stat(fixture, "NFL Draft")).toBe("—");
    expect(stat(fixture, "Games")).toBe("—");
  });
});
