import { ChangeDetectionStrategy, Component, computed, HostListener, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { NavigationStart, Router } from "@angular/router";
import { MatIconModule } from "@angular/material/icon";
import { catchError, filter, of } from "rxjs";

import { SleeperService } from "../../../core/adapters/sleeper/sleeper.service";
import { PLAYER_FALLBACK_IMAGE } from "../../../core/constants/images.constants";
import { SleeperCatalogPlayer } from "../../../core/models";
import { PlayerStatsPanelComponent } from "../player-stats-panel/player-stats-panel.component";
import { PlayerStatsDrawerService } from "./player-stats-drawer.service";

@Component({
  selector: "app-player-stats-drawer",
  templateUrl: "./player-stats-drawer.component.html",
  styleUrl: "./player-stats-drawer.component.scss",
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { "[class.open]": "drawer.playerId() !== null" },
  imports: [MatIconModule, PlayerStatsPanelComponent],
})
export class PlayerStatsDrawerComponent {
  protected readonly drawer = inject(PlayerStatsDrawerService);
  private readonly sleeper = inject(SleeperService);
  protected readonly fallbackImage = PLAYER_FALLBACK_IMAGE;

  private readonly catalog = toSignal(
    this.sleeper
      .getAllPlayers()
      .pipe(catchError(() => of({} as Record<string, SleeperCatalogPlayer>))),
    { initialValue: null },
  );

  protected readonly player = computed(() => {
    const id = this.drawer.playerId();
    if (!id) return null;
    const p = this.catalog()?.[id];
    const name =
      p?.full_name ?? ([p?.first_name, p?.last_name].filter(Boolean).join(" ") || `Player ${id}`);
    return {
      id,
      name,
      position: p?.position ?? null,
      team: p?.team ?? null,
      age: p?.age ?? null,
      exp: p?.years_exp ?? null,
      college: p?.college ?? null,
      injury: p?.injury_status ?? null,
    };
  });

  constructor() {
    // Close on navigation so the drawer never follows you to another page.
    inject(Router)
      .events.pipe(filter((e) => e instanceof NavigationStart))
      .subscribe(() => this.drawer.close());
  }

  @HostListener("document:keydown.escape")
  protected close(): void {
    this.drawer.close();
  }

  protected headshotUrl(id: string): string {
    return `https://sleepercdn.com/content/nfl/players/thumb/${id}.jpg`;
  }

  protected onImageError(event: Event): void {
    const img = event.target as HTMLImageElement;
    if (img.src !== this.fallbackImage) img.src = this.fallbackImage;
  }

  protected posClass(pos: string | null): string {
    return pos ? `pos-badge pos-${pos.toLowerCase()}` : "pos-badge";
  }
}
