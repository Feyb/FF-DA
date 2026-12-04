import { ChangeDetectionStrategy, Component, Injector, computed, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from "@angular/router";
import { filter, map } from "rxjs";
import { MatButtonModule } from "@angular/material/button";
import { MatDividerModule } from "@angular/material/divider";
import { MatIconModule } from "@angular/material/icon";
import { MatMenuModule } from "@angular/material/menu";
import { MatRadioModule } from "@angular/material/radio";
import { PlayerAlertsStore } from "../../../core/state/player-alerts.store";
import { AppStore, DENSITY_SCALES } from "../../../core/state/app.store";
import { DarkModeToggleComponent } from "../dark-mode-toggle";
import { NavIconComponent } from "../nav-icon";
import { BOTTOM_NAV_MORE_LINKS, BOTTOM_NAV_PRIMARY_LINKS, NavLink } from "../../nav-links.constant";
import { openAiSettingsDialog } from "../ai-settings-dialog";

/**
 * Mobile bottom navigation: Home, Team, Players, Draft + a "More" menu holding the
 * remaining routes (Trades, Mock, Waivers), AI settings and density. The desktop
 * sidebar (AppNavComponent) lists every route.
 */
@Component({
  selector: "app-bottom-nav",
  templateUrl: "./bottom-nav.component.html",
  styleUrl: "./bottom-nav.component.scss",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    RouterLinkActive,
    MatButtonModule,
    MatDividerModule,
    MatIconModule,
    MatMenuModule,
    MatRadioModule,
    DarkModeToggleComponent,
    NavIconComponent,
  ],
})
export class BottomNavComponent {
  protected readonly appStore = inject(AppStore);
  protected readonly alertsStore = inject(PlayerAlertsStore);
  private readonly injector = inject(Injector);
  private readonly router = inject(Router);

  readonly primaryLinks: NavLink[] = BOTTOM_NAV_PRIMARY_LINKS;
  readonly moreLinks: NavLink[] = BOTTOM_NAV_MORE_LINKS;
  protected readonly densityOptions: readonly number[] = DENSITY_SCALES;

  private readonly url = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map((e) => e.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );

  /** Highlight "More" while one of its routes is open. */
  protected readonly moreActive = computed(() => {
    const url = this.url();
    return this.moreLinks.some(
      (l) => url === l.path || url.startsWith(`${l.path}/`) || url.startsWith(`${l.path}?`),
    );
  });

  protected openAiSettings(): void {
    void openAiSettingsDialog(this.injector);
  }

  protected densityLabel(value: number): string {
    return value === 0 ? "Default" : `Compact ${value}`;
  }

  protected onDensityChange(value: number): void {
    this.appStore.setDensityScale(Number(value));
  }
}
