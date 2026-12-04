import { PlayerStatsDrawerComponent } from "./shared/components/player-stats-drawer/player-stats-drawer.component";
import { ChangeDetectionStrategy, Component, inject } from "@angular/core";
import { RouterOutlet } from "@angular/router";
import { ZardSonnerComponent } from "@/shared/components/sonner";
import { AppStore } from "./core/state/app.store";
import { AppNavComponent } from "./shared/components/app-nav";
import { BottomNavComponent } from "./shared/components/bottom-nav";

@Component({
  selector: "app-root",
  templateUrl: "./app.component.html",
  styleUrl: "./app.component.scss",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterOutlet,
    AppNavComponent,
    BottomNavComponent,
    PlayerStatsDrawerComponent,
    ZardSonnerComponent,
  ],
})
export class AppComponent {
  protected readonly appStore = inject(AppStore);
}
