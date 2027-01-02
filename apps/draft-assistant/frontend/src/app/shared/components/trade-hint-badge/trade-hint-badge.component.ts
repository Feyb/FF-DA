import { ChangeDetectionStrategy, Component, computed, inject, input } from "@angular/core";
import { toObservable, toSignal } from "@angular/core/rxjs-interop";
import { RouterLink } from "@angular/router";
import { NgIcon } from "@ng-icons/core";
import { catchError, of, startWith, switchMap } from "rxjs";

import { ZardBadgeComponent } from "@/shared/components/badge";
import { ZardButtonComponent } from "@/shared/components/button";

import { SleeperService } from "../../../core/adapters/sleeper/sleeper.service";
import type { LeagueRoster } from "../../../core/models";
import { TradeHintService } from "../../../core/services/trade-hint.service";
import { AppStore } from "../../../core/state/app.store";
import { signed } from "../../../core/utils/format.util";
import { calcQueryFor } from "../../../features/trades/trade-calculator/trade-calculator.util";

/** Buy low or Sell high for one player in the selected league. Empty for a player without a hint. */
@Component({
  selector: "app-trade-hint-badge",
  host: { class: "block" },
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgIcon, RouterLink, ZardBadgeComponent, ZardButtonComponent],
  template: `
    @if (hint(); as h) {
      <div class="flex flex-wrap items-center gap-2 text-xs">
        <z-badge>{{ h.label }}</z-badge>
        <span class="text-muted-foreground">{{ h.text }}</span>
        @if (calcQuery(); as query) {
          <a
            z-button
            zType="outline"
            zSize="sm"
            class="ml-auto"
            routerLink="/trades"
            [queryParams]="query"
          >
            <ng-icon name="lucideScale" data-icon="inline-start" />
            Open in calculator
          </a>
        }
      </div>
    }
  `,
})
export class TradeHintBadgeComponent {
  private readonly appStore = inject(AppStore);
  private readonly sleeper = inject(SleeperService);

  readonly playerId = input.required<string>();

  private readonly report = toSignal(inject(TradeHintService).report$);

  protected readonly hint = computed(() => {
    const report = this.report();
    const hint = report?.hints.get(this.playerId());
    if (!report || !hint) return null;
    const period = report.seasonEnded ? `end of season ${report.season}` : "last 4 weeks";
    return {
      label: hint.kind === "buy" ? "Buy low" : "Sell high",
      text: `${signed(hint.recent.difference, 1)} points per game against expected, ${period}`,
    };
  });

  /** Asks again for each player, because the sidebar stays alive while trades change the teams. */
  private readonly rosters = toSignal(
    toObservable(
      computed(() => ({
        playerId: this.hint() ? this.playerId() : null,
        leagueId: this.appStore.selectedLeague()?.league_id,
      })),
    ).pipe(
      switchMap(({ playerId, leagueId }) =>
        playerId && leagueId
          ? this.sleeper.getLeagueRosters(leagueId).pipe(
              catchError(() => of<LeagueRoster[]>([])),
              startWith<LeagueRoster[]>([]),
            )
          : of<LeagueRoster[]>([]),
      ),
    ),
    { initialValue: [] },
  );

  /** Null for a free agent and for a user without a team in the league. */
  protected readonly calcQuery = computed(() => {
    const userId = this.appStore.user()?.user_id;
    const mine = this.rosters().find((roster) => !!userId && roster.owner_id === userId);
    const owner = this.rosters().find((roster) => roster.players?.includes(this.playerId()));
    return mine && owner ? calcQueryFor(this.playerId(), owner.roster_id, mine.roster_id) : null;
  });
}
