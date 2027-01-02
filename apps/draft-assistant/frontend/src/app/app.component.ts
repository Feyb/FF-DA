import { PlayerStatsDrawerComponent } from "./shared/components/player-stats-drawer/player-stats-drawer.component";
import { PlayerStatsDrawerService } from "./shared/components/player-stats-drawer/player-stats-drawer.service";
import { PlayerNewsLauncherService } from "./shared/components/player-news";
import { PlayerNewsPanelComponent } from "./shared/components/player-news/player-news-panel.component";
import { ChangeDetectionStrategy, Component, inject } from "@angular/core";
import { RouterOutlet } from "@angular/router";
import { ZardSidebarImports } from "@/shared/components/sidebar";
import { ZardSonnerComponent } from "@/shared/components/sonner";
import { AppStore } from "./core/state/app.store";
import { AppNavComponent } from "./shared/components/app-nav";
import { SidePanelComponent } from "./shared/components/side-panel";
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
    SidePanelComponent,
    PlayerNewsPanelComponent,
    PlayerStatsDrawerComponent,
    ZardSonnerComponent,
  ],
})
export class AppComponent {
  protected readonly appStore = inject(AppStore);
  protected readonly statsDrawer = inject(PlayerStatsDrawerService);
  protected readonly newsLauncher = inject(PlayerNewsLauncherService);
}
