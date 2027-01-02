import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterRenderEffect,
  computed,
  inject,
  input,
  output,
} from "@angular/core";
import {
  DraftPlayerRow,
  SleeperDraft,
  TierSource,
  SleeperDraftPick,
  SleeperTradedPick,
} from "../../../core/models";
import {
  GridCell,
  GridRow,
  GridTeamHeader,
  buildGridHeaders,
  buildGridRows,
} from "./draft-board-grid.util";
import { ManagerNoteComponent } from "../manager-profile/manager-note.component";
import type { BoardNote } from "../manager-profile/manager-profile.util";
import { resolveDraftTier } from "../draft-ranking.util";
import { SleeperImageDirective } from "../../../shared/directives/sleeper-image.directive";

export type { GridCell, GridRow, GridTeamHeader };

@Component({
  selector: "app-draft-board-grid",
  host: { class: "block w-full" },
  templateUrl: "./draft-board-grid.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ManagerNoteComponent, SleeperImageDirective],
})
export class DraftBoardGridComponent {
  readonly draft = input.required<SleeperDraft>();
  readonly picks = input<SleeperDraftPick[]>([]);
  readonly tradedPicks = input<SleeperTradedPick[]>([]);
  readonly rosterDisplayNames = input<Record<string, string>>({});
  readonly rosterAvatarIds = input<Record<string, string | null>>({});
  readonly playerNameMap = input<Record<string, string>>({});
  readonly rows = input<DraftPlayerRow[]>([]);
  readonly currentUserId = input<string | null>(null);
  readonly isLoading = input<boolean>(false);
  readonly tierSource = input<TierSource>("flock");
  readonly managerNotes = input<ReadonlyMap<number, BoardNote>>(new Map());
  readonly followCurrentPick = input<boolean>(true);

  readonly managerOpened = output<number>();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private lastScrolledPick: string | null = null;

  constructor() {
    afterRenderEffect(() => {
      const rows = this.gridRows();
      if (!this.followCurrentPick()) return;
      const current = rows.flatMap((r) => r.cells).find((c) => c.isCurrentPick);
      const key = current ? String(current.pickNo) : null;
      if (!key || key === this.lastScrolledPick) return;
      const outer = this.host.nativeElement.querySelector<HTMLElement>("[data-board]");
      const cell = this.host.nativeElement.querySelector<HTMLElement>("[data-cell-current]");
      if (!outer || !cell || outer.scrollHeight <= outer.clientHeight) return;
      const header = outer.querySelector<HTMLElement>("[data-headers]");
      const row = cell.parentElement as HTMLElement;
      const rowHeight = row.offsetHeight + 2;
      const target = row.offsetTop - (header?.offsetHeight ?? 0) - rowHeight;
      outer.scrollTo({
        top: Math.max(0, target),
        behavior: this.lastScrolledPick ? "smooth" : "auto",
      });
      this.lastScrolledPick = key;
    });
  }

  protected readonly teamCount = computed(() => {
    const v = this.draft().settings?.["teams"];
    return typeof v === "number" && v > 0 ? v : 0;
  });

  protected readonly tierByPlayerId = computed((): Map<string, number | null> => {
    const m = new Map<string, number | null>();
    const src = this.tierSource();
    for (const row of this.rows()) {
      const tier = resolveDraftTier(row, src);
      m.set(row.playerId, tier === Number.MAX_SAFE_INTEGER ? null : tier);
    }
    return m;
  });

  protected readonly fpAdpRankByPlayerId = computed((): Map<string, number | null> => {
    const m = new Map<string, number | null>();
    for (const row of this.rows()) {
      m.set(row.playerId, row.fpAdpRank);
    }
    return m;
  });

  protected readonly headers = computed<GridTeamHeader[]>(() =>
    buildGridHeaders(
      this.draft(),
      this.rosterDisplayNames(),
      this.rosterAvatarIds(),
      this.currentUserId(),
    ),
  );

  protected readonly gridRows = computed<GridRow[]>(() =>
    buildGridRows(
      this.draft(),
      this.picks(),
      this.playerNameMap(),
      this.tierByPlayerId(),
      this.currentUserId(),
      this.tradedPicks(),
      this.rosterDisplayNames(),
    ),
  );

  protected readonly gridColumnsStyle = computed(
    () => `repeat(${this.teamCount()}, minmax(0, 1fr))`,
  );

  protected readonly skeletonColumns = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  protected readonly skeletonRows = [1, 2, 3, 4];
}
