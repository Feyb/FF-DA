import { DecimalPipe } from "@angular/common";
import { ChangeDetectionStrategy, Component, computed, inject, signal } from "@angular/core";
import { toObservable, toSignal } from "@angular/core/rxjs-interop";
import { RouterLink } from "@angular/router";
import { NgIcon } from "@ng-icons/core";
import { map, of, switchMap } from "rxjs";
import { ZardBadgeComponent } from "@/shared/components/badge";
import { ZardButtonComponent } from "@/shared/components/button";
import { FantasyCalcService } from "../../../core/adapters/fantasycalc/fantasycalc.service";
import { isSuperflexLeague } from "../../../core/adapters/sleeper/sleeper-draft.util";
import { PlayerCatalogService } from "../../../core/services/player-catalog.service";
import { TradeHintService } from "../../../core/services/trade-hint.service";
import { isRedraftLeague } from "../../../core/services/trade-value.service";
import { AppStore } from "../../../core/state/app.store";
import { signed } from "../../../core/utils/format.util";
import { togglePositionFilter } from "../../../core/utils/position-filter.util";
import { HINT_POSITIONS, type HintPosition } from "../../../core/utils/trade-hint.util";
import { LoadingStateComponent } from "../../../shared/components/loading-state";
import { calcQueryFor } from "../trade-calculator/trade-calculator.util";
import { TradesStore } from "../trades.store";

@Component({
  selector: "app-trade-hints",
  host: { class: "flex flex-col gap-4" },
  templateUrl: "./trade-hints.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DecimalPipe,
    NgIcon,
    RouterLink,
    ZardBadgeComponent,
    ZardButtonComponent,
    LoadingStateComponent,
  ],
})
export class TradeHintsComponent {
  private readonly store = inject(TradesStore);
  private readonly catalog = inject(PlayerCatalogService);
  private readonly fantasyCalc = inject(FantasyCalcService);

  protected readonly signed = signed;
  protected readonly positions = HINT_POSITIONS;
  protected readonly selected = signal<HintPosition[]>([...HINT_POSITIONS]);

  /** Undefined while loading, null when there is no data. */
  protected readonly report = toSignal(inject(TradeHintService).report$);

  /** The market of the league: dynasty or redraft values, 1QB or Superflex. */
  private readonly trends = toSignal(
    toObservable(inject(AppStore).selectedLeague).pipe(
      switchMap((league) =>
        league
          ? this.fantasyCalc.getValues(
              `${isSuperflexLeague(league) ? "superflex" : "1qb"}-${isRedraftLeague(league) ? "redraft" : "dynasty"}`,
            )
          : of([]),
      ),
      map((players) => new Map(players.map((p) => [p.sleeperId, p.trend30Day]))),
    ),
  );

  protected readonly period = computed(() => {
    const report = this.report();
    if (!report) return "";
    const { season, weeks, seasonEnded } = report;
    const range = `weeks ${weeks[0]} to ${weeks[weeks.length - 1]}`;
    return seasonEnded ? `End of season ${season}, ${range}` : `Season ${season}, ${range}`;
  });

  private readonly rows = computed(() => {
    const owners = this.store.owners();
    const userRosterId = this.store.userRosterId();
    return [...(this.report()?.hints ?? [])]
      .flatMap(([id, hint]) => {
        const owner = owners.get(id);
        const isMine = owner?.rosterId === userRosterId;
        // Free agents are on the Waivers page.
        if (!owner || userRosterId === null || isMine !== (hint.kind === "sell")) return [];
        const { name, position, team } = this.catalog.info(id);
        const trend = this.trends()?.get(id) ?? null;
        const periods = [
          { label: "Last 4 weeks", points: hint.recent },
          { label: "Season", points: hint.season },
        ];
        const calcQuery = calcQueryFor(id, owner.rosterId, userRosterId);
        return [
          { id, name, position, team, owner: owner.name, trend, periods, calcQuery, ...hint },
        ];
      })
      .sort((a, b) => Math.abs(b.recent.difference) - Math.abs(a.recent.difference));
  });

  protected readonly lists = computed(() => {
    const rows = this.rows().filter((row) => this.selected().some((p) => p === row.position));
    return [
      {
        title: "Buy low",
        hint: "Unlucky players of other teams. They scored less than their chances were worth.",
        empty: "No player of another team fits right now.",
        rows: rows.filter((row) => row.kind === "buy"),
      },
      {
        title: "Sell high",
        hint: "Your lucky players. They scored more than their chances were worth.",
        empty: "None of your players fits right now.",
        rows: rows.filter((row) => row.kind === "sell"),
      },
    ];
  });

  protected toggle(position: HintPosition): void {
    this.selected.update((current) => togglePositionFilter(current, position));
  }
}
