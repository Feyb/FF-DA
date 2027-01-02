import { ChangeDetectionStrategy, Component, computed, inject, input } from "@angular/core";
import { toObservable, toSignal } from "@angular/core/rxjs-interop";
import { catchError, of, startWith, switchMap } from "rxjs";

import { ZardBadgeComponent } from "@/shared/components/badge";

import { SleeperService } from "../../../core/adapters/sleeper/sleeper.service";
import type { LeagueRoster } from "../../../core/models";
import { hintPeriod, TradeHintService } from "../../../core/services/trade-hint.service";
import { AppStore } from "../../../core/state/app.store";
import { signed } from "../../../core/utils/format.util";
import { fitsOwner, HINT_LABELS } from "../../../core/utils/trade-hint.util";
import { CalculatorLinkComponent } from "../calculator-link";

/** Buy low or Sell high for one player in the selected league, by the rule of the trade lists. */
@Component({
  selector: "app-trade-hint-badge",
  host: { class: "block" },
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CalculatorLinkComponent, ZardBadgeComponent],
  template: `
    @if (badge(); as b) {
      <div class="flex flex-wrap items-center gap-2 text-xs">
        <z-badge>{{ b.label }}</z-badge>
        <span class="text-muted-foreground">{{ b.text }}</span>
        <app-calculator-link
          class="ml-auto"
          [playerId]="playerId()"
          [ownerRosterId]="b.ownerRosterId"
          [userRosterId]="b.userRosterId"
        />
      </div>
    }
  `,
})
export class TradeHintBadgeComponent {
  private readonly appStore = inject(AppStore);
  private readonly sleeper = inject(SleeperService);

  readonly playerId = input.required<string>();

  private readonly report = toSignal(inject(TradeHintService).report$);
  private readonly hint = computed(() => this.report()?.hints.get(this.playerId()));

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

  protected readonly badge = computed(() => {
    const report = this.report();
    const hint = this.hint();
    const userId = this.appStore.user()?.user_id;
    const mine = this.rosters().find((roster) => !!userId && roster.owner_id === userId);
    const owner = this.rosters().find((roster) => roster.players?.includes(this.playerId()));
    if (!report || !hint || !mine || !owner) return null;
    if (!fitsOwner(hint.kind, owner.roster_id, mine.roster_id)) return null;
    return {
      label: HINT_LABELS[hint.kind],
      text: `${signed(hint.recent.difference, 1)} points per game against expected, ${hintPeriod(report)}`,
      ownerRosterId: owner.roster_id,
      userRosterId: mine.roster_id,
    };
  });
}
