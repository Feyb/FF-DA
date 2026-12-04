import { DOCUMENT, NgTemplateOutlet } from "@angular/common";
import {
  ChangeDetectionStrategy,
  Component,
  Injector,
  effect,
  inject,
  signal,
} from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from "@angular/router";
import { NgIcon } from "@ng-icons/core";
import { filter, firstValueFrom } from "rxjs";
import { ZardDropdownImports } from "@/shared/components/dropdown";
import { ZardSidebarImports, ZardSidebarService } from "@/shared/components/sidebar";
import { SleeperService } from "../../../core/adapters/sleeper/sleeper.service";
import { League } from "../../../core/models";
import { AppStore } from "../../../core/state/app.store";
import { NewsStore } from "../../../core/state/news.store";
import { PlayerAlertsStore } from "../../../core/state/player-alerts.store";
import { MAIN_NAV_LINKS, NavLink, TOOLS_NAV_LINKS } from "../../nav-links.constant";
import { openAiSettingsDialog } from "../ai-settings-dialog";
import { DarkModeToggleComponent } from "../dark-mode-toggle";
import { NavIconComponent } from "../nav-icon";
import { sortLeaguesForSwitcher } from "./league-switcher.util";

/**
 * App sidebar (Zard dashboard-01 layout): brand header, main nav, "Tools" group,
 * settings (AI, dark mode) pinned to the bottom, and the league switcher in the footer.
 * On mobile (< 768 px) the same sidebar opens as an off-canvas sheet from the site header.
 */
@Component({
  selector: "app-nav",
  templateUrl: "./app-nav.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: "contents" },
  imports: [
    NgTemplateOutlet,
    RouterLink,
    RouterLinkActive,
    NgIcon,
    ZardSidebarImports,
    ZardDropdownImports,
    DarkModeToggleComponent,
    NavIconComponent,
  ],
})
export class AppNavComponent {
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly sleeper = inject(SleeperService);
  protected readonly sidebar = inject(ZardSidebarService);
  protected readonly appStore = inject(AppStore);
  protected readonly alertsStore = inject(PlayerAlertsStore);
  protected readonly newsStore = inject(NewsStore);

  protected readonly mainLinks: NavLink[] = MAIN_NAV_LINKS;
  protected readonly toolsLinks: NavLink[] = TOOLS_NAV_LINKS;

  protected readonly leagues = signal<League[]>([]);
  protected readonly leaguesLoading = signal(false);
  protected readonly leaguesError = signal<string | null>(null);
  private leaguesKey: string | null = null;

  constructor() {
    effect(() => {
      this.document.documentElement.classList.toggle("dark", this.appStore.darkMode());
    });

    // Close the mobile off-canvas sidebar after navigating.
    inject(Router)
      .events.pipe(
        filter((e) => e instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.sidebar.setOpenMobile(false));
  }

  protected openAiSettings(): void {
    void openAiSettingsDialog(this.injector);
  }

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

  protected leagueInitials(name: string): string {
    const words = name.trim().split(/\s+/).filter(Boolean);
    return (words.length > 1 ? words[0][0] + words[1][0] : name.slice(0, 2)).toUpperCase();
  }

  protected unreadLabel(count: number): string {
    return count > 99 ? "99+" : String(count);
  }
}
