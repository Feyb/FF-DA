import { ChangeDetectionStrategy, Component, inject } from "@angular/core";
import { RouterLink, RouterLinkActive } from "@angular/router";
import { MatIconModule } from "@angular/material/icon";
import { PlayerAlertsStore } from "../../../core/state/player-alerts.store";
import { AppStore } from "../../../core/state/app.store";
import { DarkModeToggleComponent } from "../dark-mode-toggle";
import { DensitySettingsComponent } from "../density-settings";
import { NavIconComponent } from "../nav-icon";
import { NAV_LINKS, NavLink } from "../../nav-links.constant";

@Component({
  selector: "app-bottom-nav",
  templateUrl: "./bottom-nav.component.html",
  styleUrl: "./bottom-nav.component.scss",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    RouterLinkActive,
    MatIconModule,
    DarkModeToggleComponent,
    DensitySettingsComponent,
    NavIconComponent,
  ],
})
export class BottomNavComponent {
  protected readonly appStore = inject(AppStore);
  protected readonly alertsStore = inject(PlayerAlertsStore);
  readonly navLinks: NavLink[] = NAV_LINKS;
}
