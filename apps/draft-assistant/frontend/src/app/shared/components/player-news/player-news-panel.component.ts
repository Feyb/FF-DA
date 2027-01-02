import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  linkedSignal,
  signal,
  untracked,
} from "@angular/core";

import { ZardSidebarImports } from "@/shared/components/sidebar";
import { ZardSpinnerComponent } from "@/shared/components/spinner";
import { ZardSwitchComponent } from "@/shared/components/switch";

import { PlayerCatalogService } from "../../../core/services/player-catalog.service";
import { NewsFollowStore } from "../../../core/state/news-follow.store";
import { NewsStore } from "../../../core/state/news.store";
import { SleeperImageDirective } from "../../directives/sleeper-image.directive";
import { NewsCardComponent } from "../news-card/news-card.component";
import { SidePanelContentDirective, SidePanelHeaderComponent } from "../side-panel";
import { PlayerNewsLauncherService } from "./player-news-launcher.service";

@Component({
  selector: "app-player-news-panel",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NewsCardComponent,
    SidePanelContentDirective,
    SidePanelHeaderComponent,
    SleeperImageDirective,
    ZardSidebarImports,
    ZardSpinnerComponent,
    ZardSwitchComponent,
  ],
  template: `
    <ng-template
      [appSidePanelContent]="launcher.playerId() !== null"
      label="Player news"
      (closed)="launcher.close()"
    >
      @if (player(); as p) {
        <app-side-panel-header>
          <img class="size-12" [appHeadshot]="p.id" />
          <div class="min-w-0 flex-1">
            <h2 class="truncate text-base leading-tight">{{ p.name }}</h2>
            <p class="mt-1 text-xs text-muted-foreground">
              {{ p.position || "—" }} · {{ p.team ?? "FA" }}
              @if (leagueLabel(); as leagues) {
                · on your roster in {{ leagues }}
              }
            </p>
          </div>
        </app-side-panel-header>
        <z-sidebar-content>
          <div z-sidebar-group>
            <div class="flex items-center justify-between gap-3 px-2 py-1">
              <div>
                <p class="text-sm font-medium">Follow in News</p>
                <p class="text-xs text-muted-foreground">Show this player's news in your feed.</p>
              </div>
              <z-switch
                [zChecked]="followed()"
                (zCheckedChange)="follow.setPlayerFollowed(p.id, $event)"
                ><span class="sr-only">Follow {{ p.name }}</span></z-switch
              >
            </div>
          </div>
          <div z-sidebar-group>
            <h3 z-sidebar-group-label>News</h3>
            <div z-sidebar-group-content class="flex flex-col gap-2 px-2">
              @if (loadedId() !== p.id && items().length === 0) {
                <div class="flex items-center gap-2 py-4 text-muted-foreground">
                  <z-spinner /> Loading news…
                </div>
              } @else if (!p.hasEspnId && catalog.loaded()) {
                <p class="py-4 text-muted-foreground">
                  ESPN news isn't available for this player yet (no ESPN id in Sleeper's data).
                </p>
              } @else {
                @for (item of items(); track item.id) {
                  <app-news-card
                    [item]="item"
                    [now]="news.now()"
                    [followedPlayers]="follow.followedPlayerIds()"
                    [followedTeams]="follow.followedTeams()"
                    [maxChips]="3"
                  />
                } @empty {
                  <p class="py-4 text-muted-foreground">No ESPN news in the last 7 days.</p>
                }
              }
            </div>
          </div>
        </z-sidebar-content>
      }
    </ng-template>
  `,
})
export class PlayerNewsPanelComponent {
  protected readonly launcher = inject(PlayerNewsLauncherService);
  protected readonly news = inject(NewsStore);
  protected readonly follow = inject(NewsFollowStore);
  protected readonly catalog = inject(PlayerCatalogService);

  private readonly shownId = linkedSignal<string | null, string | null>({
    source: this.launcher.playerId,
    computation: (id, previous) => id ?? previous?.value ?? null,
  });
  protected readonly loadedId = signal<string | null>(null);

  protected readonly player = computed(() => {
    const id = this.shownId();
    return id === null ? null : this.catalog.info(id);
  });
  protected readonly followed = computed(() =>
    this.follow.followedPlayerIds().has(this.shownId() ?? ""),
  );
  protected readonly items = computed(() => {
    const id = this.shownId();
    return id === null ? [] : this.news.items().filter((i) => i.playerIds.includes(id));
  });
  protected readonly leagueLabel = computed(() => {
    const id = this.shownId();
    const leagues = this.follow.auto().find((a) => a.playerId === id)?.leagues ?? [];
    if (leagues.length === 0) return null;
    return leagues.length === 1 ? leagues[0].name : `${leagues.length} leagues`;
  });

  constructor() {
    effect(() => {
      const id = this.launcher.playerId();
      if (id === null) return;
      untracked(() => {
        this.loadedId.set(null);
        void this.news.loadPlayer(id).finally(() => {
          if (this.shownId() === id) this.loadedId.set(id);
        });
      });
    });
  }
}
