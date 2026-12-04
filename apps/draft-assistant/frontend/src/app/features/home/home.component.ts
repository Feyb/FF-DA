import { ChangeDetectionStrategy, Component, inject, signal } from "@angular/core";
import { FormControl, FormsModule, ReactiveFormsModule } from "@angular/forms";
import { Router } from "@angular/router";
import { NgIcon } from "@ng-icons/core";
import { ZardInputComponent } from "@/shared/components/input";
import { ZardInputGroupImports } from "@/shared/components/input-group";
import { ZardNativeSelectDirective } from "@/shared/components/native-select";
import { HomeStore } from "./home.store";
import { AppStore } from "../../core/state/app.store";
import { StorageService } from "../../core/services/storage.service";
import { League } from "../../core/models";
import { LoadingStateComponent } from "../../shared/components/loading-state";
import { PlayerAlertsStore } from "../../core/state/player-alerts.store";
import { PlayerAlertsCardComponent } from "./player-alerts-card/player-alerts-card.component";

const HOME_USERNAME_STORAGE_KEY = "draftAssistant.sleeperUsername";

@Component({
  selector: "app-home",
  templateUrl: "./home.component.html",
  styleUrl: "./home.component.scss",
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [HomeStore],
  imports: [
    FormsModule,
    ReactiveFormsModule,
    NgIcon,
    ZardInputComponent,
    ZardInputGroupImports,
    ZardNativeSelectDirective,
    LoadingStateComponent,
    PlayerAlertsCardComponent,
  ],
})
export class HomeComponent {
  protected readonly store = inject(HomeStore);
  protected readonly appStore = inject(AppStore);
  protected readonly alertsStore = inject(PlayerAlertsStore);
  private readonly storage = inject(StorageService);
  private readonly router = inject(Router);

  /** Search mode toggle (replaces the old tab group). */
  protected readonly mode = signal<"username" | "leagueId">("username");

  protected readonly usernameControl = new FormControl("");
  protected readonly leagueIdControl = new FormControl("");

  protected readonly seasonOptions: string[] = (() => {
    const currentYear = new Date().getFullYear();
    const years: string[] = [];
    for (let y = currentYear; y >= 2020; y--) {
      years.push(String(y));
    }
    return years;
  })();

  constructor() {
    const savedUsername = this.storage.getRawItem(HOME_USERNAME_STORAGE_KEY) ?? "";
    if (savedUsername) {
      this.usernameControl.setValue(savedUsername);
      this.store.loadByUsername(savedUsername);
    }
  }

  protected searchByUsername(): void {
    const val = this.usernameControl.value?.trim();
    if (!val) return;

    this.storage.setRawItem(HOME_USERNAME_STORAGE_KEY, val);
    this.store.loadByUsername(val);
  }

  protected searchByLeagueId(): void {
    const val = this.leagueIdControl.value?.trim();
    if (val) this.store.loadByLeagueId(val);
  }

  protected selectLeague(league: League): void {
    this.store.selectLeague(league);
    const route = this.hasActiveDraft(league) ? "/draft" : "/team";
    void this.router.navigateByUrl(route);
  }

  protected leagueAvatarUrl(league: League): string | null {
    return league.avatar ? `https://sleepercdn.com/avatars/thumbs/${league.avatar}` : null;
  }

  /** e.g. "Dynasty · SF" — Sleeper settings.type: 0 redraft, 1 keeper, 2 dynasty. */
  protected leagueFormat(league: League): string {
    const type = Number(league.settings?.["type"] ?? 0);
    const kind = type === 2 ? "Dynasty" : type === 1 ? "Keeper" : "Redraft";
    const sf = (league.roster_positions ?? []).includes("SUPER_FLEX") ? "SF" : "1QB";
    return `${kind} · ${sf}`;
  }

  protected statusLabel(league: League): string {
    switch (league.status) {
      case "pre_draft":
        return "Pre-draft";
      case "drafting":
        return "Drafting";
      case "in_season":
        return "In season";
      case "complete":
        return "Complete";
      default:
        return league.status;
    }
  }

  protected statusTone(league: League): "draft" | "live" | "done" {
    if (league.status === "pre_draft" || league.status === "drafting") return "draft";
    if (league.status === "in_season") return "live";
    return "done";
  }

  private hasActiveDraft(league: League): boolean {
    return league.status === "pre_draft" || league.status === "drafting";
  }

  protected onSeasonChange(season: string): void {
    this.store.setSelectedSeason(season);
    const username = this.storage.getRawItem(HOME_USERNAME_STORAGE_KEY);
    if (username) {
      this.store.loadByUsername(username);
    }
  }
}
