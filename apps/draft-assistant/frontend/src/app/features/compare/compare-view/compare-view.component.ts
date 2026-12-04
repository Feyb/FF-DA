import { ChangeDetectionStrategy, Component, computed, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { MatBottomSheetRef } from "@angular/material/bottom-sheet";
import { MatButtonModule } from "@angular/material/button";
import { MatDialogRef } from "@angular/material/dialog";
import { MatIconModule } from "@angular/material/icon";
import { catchError, map, of } from "rxjs";
import { SleeperService } from "../../../core/adapters/sleeper/sleeper.service";
import { PLAYER_FALLBACK_IMAGE } from "../../../core/constants/images.constants";
import { CompareStore } from "../compare.store";
import { buildCompareRows, COMPARE_MIN_PLAYERS, CompareRow } from "../compare.util";

interface CompareRowView extends CompareRow {
  /** Group heading shown above the first row of each group. */
  groupHeading: string | null;
}

/**
 * Side-by-side Compare view (REQ-PC-05..08). Lazy-loaded by
 * CompareLauncherService into a dialog (desktop) or bottom sheet (mobile).
 */
@Component({
  selector: "app-compare-view",
  templateUrl: "./compare-view.component.html",
  styleUrl: "./compare-view.component.scss",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule, MatIconModule],
})
export class CompareViewComponent {
  protected readonly store = inject(CompareStore);
  private readonly dialogRef = inject(MatDialogRef, { optional: true });
  private readonly sheetRef = inject(MatBottomSheetRef, { optional: true });
  private readonly sleeper = inject(SleeperService);

  protected readonly fallbackImage = PLAYER_FALLBACK_IMAGE;
  protected readonly minPlayers = COMPARE_MIN_PLAYERS;

  /** Sleeper 24h trending adds (top 100); empty on error. */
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

  protected headshotUrl(playerId: string): string {
    return `https://sleepercdn.com/content/nfl/players/thumb/${playerId}.jpg`;
  }

  protected onImageError(event: Event): void {
    const img = event.target as HTMLImageElement | null;
    if (img && img.src !== this.fallbackImage) img.src = this.fallbackImage;
  }

  protected clear(): void {
    this.store.clear();
    this.close();
  }

  protected close(): void {
    this.dialogRef?.close();
    this.sheetRef?.dismiss();
  }
}
