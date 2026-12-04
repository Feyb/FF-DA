import { ChangeDetectionStrategy, Component, computed, inject, signal } from "@angular/core";
import { NgIcon } from "@ng-icons/core";
import { ZardButtonComponent } from "@/shared/components/button";
import { injectSheetData } from "@/shared/components/sheet";
import { ZardSwitchComponent } from "@/shared/components/switch";
import { injectOverlayClose } from "@/shared/overlay-close";
import { PLAYER_FALLBACK_IMAGE } from "../../../core/constants/images.constants";
import { PlayerCatalogService } from "../../../core/services/player-catalog.service";
import { NewsFollowStore } from "../../../core/state/news-follow.store";
import { NewsStore } from "../../../core/state/news.store";
import { NewsCardComponent } from "../news-card/news-card.component";
import { ZardSpinnerComponent } from "@/shared/components/spinner";

export interface PlayerNewsSheetData {
  playerId: string;
}

/** One player's ESPN news plus the follow switch. Opened from player cards and news chips. */
@Component({
  selector: "app-player-news-sheet",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgIcon,
    ZardButtonComponent,
    ZardSwitchComponent,
    NewsCardComponent,
    ZardSpinnerComponent,
  ],
  host: { class: "flex h-full min-h-0 flex-col" },
  template: `
    <header class="flex items-start gap-3 border-b border-border px-4 pt-4 pb-3">
      <img
        class="size-11 shrink-0 rounded-full bg-muted object-cover"
        [src]="'https://sleepercdn.com/content/nfl/players/thumb/' + playerId + '.jpg'"
        alt=""
        (error)="hideImage($event)"
      />
      <div class="min-w-0 flex-1">
        <h2 class="truncate text-base font-semibold">{{ info().name }}</h2>
        <p class="text-xs text-muted-foreground">
          {{ info().position || "—" }} · {{ info().team ?? "FA" }}
          @if (leagueLabel(); as leagues) {
            · on your roster in {{ leagues }}
          }
        </p>
      </div>
      <button
        z-button
        zType="ghost"
        zSize="icon-sm"
        type="button"
        aria-label="Close"
        (click)="close()"
      >
        <ng-icon name="lucideX" />
      </button>
    </header>

    <div class="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
      <div>
        <p class="text-sm font-medium">Follow in News</p>
        <p class="text-xs text-muted-foreground">Show this player's news in your feed.</p>
      </div>
      <z-switch
        [zChecked]="followed()"
        (zCheckedChange)="follow.setPlayerFollowed(playerId, $event)"
        ><span class="sr-only">Follow {{ info().name }}</span></z-switch
      >
    </div>

    <div class="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-4 py-3">
      @if (loading() && items().length === 0) {
        <div class="flex items-center gap-2 py-6 text-sm text-muted-foreground">
          <z-spinner /> Loading news…
        </div>
      } @else if (!info().hasEspnId && catalog.loaded()) {
        <p class="py-6 text-sm text-muted-foreground">
          ESPN news isn't available for this player yet (no ESPN id in Sleeper's data).
        </p>
      } @else if (items().length === 0) {
        <p class="py-6 text-sm text-muted-foreground">No ESPN news in the last 7 days.</p>
      } @else {
        @for (item of items(); track item.id) {
          <app-news-card
            [item]="item"
            [now]="news.now()"
            [followedPlayers]="follow.followedPlayerIds()"
            [followedTeams]="follow.followedTeams()"
            [maxChips]="3"
          />
        }
      }
    </div>
  `,
})
export class PlayerNewsSheetComponent {
  protected readonly playerId = injectSheetData<PlayerNewsSheetData>().playerId;
  protected readonly news = inject(NewsStore);
  protected readonly follow = inject(NewsFollowStore);
  protected readonly catalog = inject(PlayerCatalogService);
  protected readonly close = injectOverlayClose();

  protected readonly loading = signal(true);
  protected readonly fallbackImage = PLAYER_FALLBACK_IMAGE;

  protected readonly info = computed(() => this.catalog.info(this.playerId));
  protected readonly followed = computed(() => this.follow.followedPlayerIds().has(this.playerId));
  protected readonly items = computed(() =>
    this.news.items().filter((i) => i.playerIds.includes(this.playerId)),
  );
  protected readonly leagueLabel = computed(() => {
    const leagues = this.follow.auto().find((a) => a.playerId === this.playerId)?.leagues ?? [];
    if (leagues.length === 0) return null;
    return leagues.length === 1 ? leagues[0].name : `${leagues.length} leagues`;
  });

  constructor() {
    void this.news.loadPlayer(this.playerId).finally(() => this.loading.set(false));
  }

  protected hideImage(event: Event): void {
    const img = event.target as HTMLImageElement | null;
    if (img && img.src !== this.fallbackImage) img.src = this.fallbackImage;
  }
}
