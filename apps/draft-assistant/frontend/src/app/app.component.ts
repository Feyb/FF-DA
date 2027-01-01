import { PlayerStatsDrawerComponent } from "./shared/components/player-stats-drawer/player-stats-drawer.component";
import { PlayerStatsDrawerService } from "./shared/components/player-stats-drawer/player-stats-drawer.service";
import { ChangeDetectionStrategy, Component, inject } from "@angular/core";
import { RouterOutlet } from "@angular/router";
import { ZardSidebarImports } from "@/shared/components/sidebar";
import { ZardSonnerComponent } from "@/shared/components/sonner";
import { AppStore } from "./core/state/app.store";
import { AppNavComponent } from "./shared/components/app-nav";
import { PlayerSidebarComponent } from "./shared/components/player-sidebar";
import { SiteHeaderComponent } from "./shared/components/site-header";

@Component({
  selector: "app-root",
  templateUrl: "./app.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterOutlet,
    AppNavComponent,
    SiteHeaderComponent,
    ZardSidebarImports,
    PlayerSidebarComponent,
    PlayerStatsDrawerComponent,
    ZardSonnerComponent,
  ],
})
export class AppComponent {
  protected readonly appStore = inject(AppStore);
  protected readonly statsDrawer = inject(PlayerStatsDrawerService);
}
