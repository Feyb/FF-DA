import { ChangeDetectionStrategy, Component, computed, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { ZardButtonComponent } from "@/shared/components/button";
import { NgIcon } from "@ng-icons/core";
import { injectOverlayClose } from "@/shared/overlay-close";
import { catchError, map, of } from "rxjs";
import { SleeperService } from "../../../core/adapters/sleeper/sleeper.service";
import { FantasyProsCreditComponent } from "../../../shared/components/fantasypros-credit/fantasypros-credit.component";
import { SleeperImageDirective } from "../../../shared/directives/sleeper-image.directive";
import { CompareStore } from "../compare.store";
import { buildCompareRows, COMPARE_MIN_PLAYERS, CompareRow } from "../compare.util";

interface CompareRowView extends CompareRow {
  groupHeading: string | null;
}

@Component({
  selector: "app-compare-view",
  host: { class: "block" },
  templateUrl: "./compare-view.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ZardButtonComponent, NgIcon, SleeperImageDirective, FantasyProsCreditComponent],
})
export class CompareViewComponent {
  protected readonly store = inject(CompareStore);
  protected readonly close = injectOverlayClose();
  private readonly sleeper = inject(SleeperService);

  protected readonly minPlayers = COMPARE_MIN_PLAYERS;

  private readonly trendingAdds = toSignal(
    this.sleeper.getTrendingPlayers("add", 100).pipe(
      map((list) => new Map(list.map((t) => [t.player_id, t.count] as const))),
      catchError(() => of(new Map<string, number>())),
    ),
    { initialValue: new Map<string, number>() },
  );

  protected readonly rows = computed((): CompareRowView[] => {
    let lastGroup: string | null = null;
    return buildCompareRows(this.store.players(), { trendingAdds: this.trendingAdds() }).map(
      (row) => {
        const groupHeading = row.group !== lastGroup ? row.group : null;
        lastGroup = row.group;
        return { ...row, groupHeading };
      },
    );
  });

  protected readonly showsFpRank = computed(() => this.rows().some((row) => row.key === "fpRank"));

  protected clear(): void {
    this.store.clear();
    this.close();
  }
}
