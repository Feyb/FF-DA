import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal } from "@angular/core";
import { NavigationStart, Router } from "@angular/router";
import { filter } from "rxjs";

import { ZardBadgeComponent } from "@/shared/components/badge";
import { ZardSidebarImports } from "@/shared/components/sidebar";

import { PlayerCatalogService } from "../../../core/services/player-catalog.service";
import { FantasyProsCreditComponent } from "../fantasypros-credit/fantasypros-credit.component";
import { PlayerSidebarContentDirective, PlayerSidebarHeaderComponent } from "../player-sidebar";
import { PlayerStatsPanelComponent } from "../player-stats-panel/player-stats-panel.component";
import { PlayerStatsDrawerService } from "./player-stats-drawer.service";

@Component({
  selector: "app-player-stats-drawer",
  templateUrl: "./player-stats-drawer.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FantasyProsCreditComponent,
    PlayerSidebarContentDirective,
    PlayerSidebarHeaderComponent,
    PlayerStatsPanelComponent,
    ZardBadgeComponent,
    ZardSidebarImports,
  ],
})
export class PlayerStatsDrawerComponent {
  protected readonly drawer = inject(PlayerStatsDrawerService);
  private readonly catalog = inject(PlayerCatalogService);

  private readonly shownId = linkedSignal<string | null, string | null>({
    source: this.drawer.playerId,
    computation: (id, previous) => id ?? previous?.value ?? null,
  });

  protected readonly player = computed(() => {
    const id = this.shownId();
    if (!id) return null;
    const p = this.catalog.players()[id];
    return {
      id,
      name: this.catalog.info(id).name,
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
