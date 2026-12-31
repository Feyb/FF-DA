/// <reference types="jasmine" />

import { Component } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { provideRouter, Router } from "@angular/router";
import { of } from "rxjs";

import { SleeperService } from "../../../core/adapters/sleeper/sleeper.service";
import { PlayerStatsDrawerComponent } from "./player-stats-drawer.component";
import { PlayerStatsDrawerService } from "./player-stats-drawer.service";

@Component({ template: "" })
class PageStub {}

describe("PlayerStatsDrawerComponent", () => {
  it("stays open on the same page and closes on another page", async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: "team", component: PageStub },
          { path: "draft", component: PageStub },
        ]),
        { provide: SleeperService, useValue: { getAllPlayers: () => of({}) } },
      ],
    });
    const router = TestBed.inject(Router);
    const drawer = TestBed.inject(PlayerStatsDrawerService);
    TestBed.createComponent(PlayerStatsDrawerComponent).detectChanges();
    await router.navigateByUrl("/team");

    drawer.open("7564");
    await router.navigateByUrl("/team?week=3#start-sit");
    expect(drawer.playerId()).toBe("7564");

    await router.navigateByUrl("/draft");
    expect(drawer.playerId()).toBeNull();
  });
});
