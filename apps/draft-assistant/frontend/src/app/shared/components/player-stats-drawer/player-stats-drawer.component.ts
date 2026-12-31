import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { NavigationStart, Router } from "@angular/router";
import { catchError, filter, of } from "rxjs";

import { ZardBadgeComponent } from "@/shared/components/badge";
import { ZardSidebarImports } from "@/shared/components/sidebar";

import { SleeperService } from "../../../core/adapters/sleeper/sleeper.service";
import { SleeperCatalogPlayer } from "../../../core/models";
import { PlayerSidebarContentDirective, PlayerSidebarHeaderComponent } from "../player-sidebar";
import { PlayerStatsPanelComponent } from "../player-stats-panel/player-stats-panel.component";
import { PlayerStatsDrawerService } from "./player-stats-drawer.service";

@Component({
  selector: "app-player-stats-drawer",
  templateUrl: "./player-stats-drawer.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    PlayerSidebarContentDirective,
    PlayerSidebarHeaderComponent,
    PlayerStatsPanelComponent,
    ZardBadgeComponent,
    ZardSidebarImports,
  ],
})
export class PlayerStatsDrawerComponent {
  protected readonly drawer = inject(PlayerStatsDrawerService);
  private readonly sleeper = inject(SleeperService);

  private readonly catalog = toSignal(
    this.sleeper
      .getAllPlayers()
      .pipe(catchError(() => of({} as Record<string, SleeperCatalogPlayer>))),
    { initialValue: null },
  );

  private readonly shownId = linkedSignal<string | null, string | null>({
    source: this.drawer.playerId,
    computation: (id, previous) => id ?? previous?.value ?? null,
  });

  protected readonly player = computed(() => {
    const id = this.shownId();
    if (!id) return null;
    const p = this.catalog()?.[id];
    const name =
      p?.full_name ?? ([p?.first_name, p?.last_name].filter(Boolean).join(" ") || `Player ${id}`);
    return {
      id,
      name,
      position: p?.position ?? null,
      team: p?.team ?? null,
      age: p?.age ?? null,
      exp: p?.years_exp ?? null,
      college: p?.college ?? null,
      injury: p?.injury_status ?? null,
    };
  });

  constructor() {
    const router = inject(Router);
    const path = (url: string) => url.split(/[?#]/)[0];
    router.events.pipe(filter((e) => e instanceof NavigationStart)).subscribe((e) => {
      if (path(e.url) !== path(router.url)) this.drawer.close();
    });
  }
}
