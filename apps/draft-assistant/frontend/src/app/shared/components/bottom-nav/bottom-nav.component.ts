import {
  ChangeDetectionStrategy,
  Component,
  Injector,
  computed,
  inject,
  signal,
} from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from "@angular/router";
import { filter, firstValueFrom, map } from "rxjs";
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
import { SleeperService } from "../../../core/adapters/sleeper/sleeper.service";
import { League } from "../../../core/models";
import { sortLeaguesForSwitcher } from "./league-switcher.util";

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
  private readonly sleeper = inject(SleeperService);

  protected readonly leagues = signal<League[]>([]);
  protected readonly leaguesLoading = signal(false);
  protected readonly leaguesError = signal<string | null>(null);
  private leaguesKey: string | null = null;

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

  /**
   * Load the user's leagues for the selected league's season when the switcher opens.
   * Cached per user + season; without a known user only the current league is listed.
   */
  protected async loadLeagues(): Promise<void> {
    const user = this.appStore.user();
    const current = this.appStore.selectedLeague();
    const season = current?.season ?? String(new Date().getFullYear());
    if (!user) {
      this.leagues.set(current ? [current] : []);
      return;
    }
    const key = `${user.user_id}:${season}`;
    if (key === this.leaguesKey && this.leagues().length) return;
    this.leaguesLoading.set(true);
    this.leaguesError.set(null);
    try {
      const leagues = await firstValueFrom(this.sleeper.getLeaguesByUserId(user.user_id, season));
      this.leagues.set(sortLeaguesForSwitcher(leagues ?? [], current));
      this.leaguesKey = key;
    } catch {
      this.leagues.set(current ? [current] : []);
      this.leaguesError.set("Couldn't load leagues.");
    } finally {
      this.leaguesLoading.set(false);
    }
  }

  protected selectLeague(league: League): void {
    if (league.league_id !== this.appStore.selectedLeague()?.league_id) {
      this.appStore.setSelectedLeague(league);
    }
  }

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
