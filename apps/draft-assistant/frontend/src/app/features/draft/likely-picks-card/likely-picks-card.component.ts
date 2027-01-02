import { ChangeDetectionStrategy, Component, computed, inject, signal } from "@angular/core";
import { NgIcon } from "@ng-icons/core";
import { ZardBadgeComponent } from "@/shared/components/badge";
import { ZardButtonComponent } from "@/shared/components/button";
import { DraftHistoryStore } from "../../../core/services/draft-history/draft-history.store";
import { SleeperImageDirective } from "../../../shared/directives/sleeper-image.directive";
import { formatPickLabel } from "../draft-board-grid/draft-board-grid.util";
import { DRAFT_CARDS_SOURCE } from "../draft-cards-source";

const SHORT_LIST = 4;

/** Who the managers before the user's next turn will probably take. */
@Component({
  selector: "app-likely-picks-card",
  templateUrl: "./likely-picks-card.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgIcon, SleeperImageDirective, ZardBadgeComponent, ZardButtonComponent],
})
export class LikelyPicksCardComponent {
  private readonly source = inject(DRAFT_CARDS_SOURCE);
  private readonly history = inject(DraftHistoryStore);

  protected readonly scopeLabel = computed(() =>
    this.source.userNextPickNumber() === null ? "Pick on the clock" : "Before your next turn",
  );
  protected readonly showAll = signal(false);
  private readonly chosenPickNo = signal<number | null>(null);

  protected readonly picks = computed(() => {
    const rows = new Map(this.source.enrichedRows().map((row) => [row.playerId, row]));
    const names = this.source.rosterDisplayNames();
    const teams = Number(this.source.selectedDraft()?.settings?.["teams"] ?? 0);
    const historyLoads = ["idle", "loading"].includes(this.history.status());
    return this.source.likelyPicks().map((pick) => {
      const players = pick.players.map((player) => {
        const { fullName, position } = rows.get(player.playerId)!;
        const percent = Math.round(player.chance * 100);
        return { ...player, fullName, position, chance: percent < 1 ? "<1%" : `${percent}%` };
      });
      return {
        ...pick,
        players,
        label: formatPickLabel(pick.round, pick.pickNo, teams),
        manager: names[String(pick.rosterId)] ?? `Slot ${pick.slot}`,
        hasNoHistory: pick.draftCount === 0 && !historyLoads,
        preview: players
          .slice(0, 2)
          .map((player) => `${player.fullName} ${player.chance}`)
          .join(" · "),
      };
    });
  });
  protected readonly shownPicks = computed(() =>
    this.showAll() ? this.picks() : this.picks().slice(0, SHORT_LIST),
  );
  protected readonly hasMore = computed(() => this.picks().length > SHORT_LIST);

  /** When the open pick was made, the manager on the clock takes its place. */
  protected readonly openPickNo = computed(() => {
    const chosen = this.chosenPickNo();
    if (chosen === null) return null;
    const shown = this.shownPicks().map((pick) => pick.pickNo);
    return shown.includes(chosen) ? chosen : (shown[0] ?? null);
  });

  protected toggle(pickNo: number): void {
    this.chosenPickNo.set(this.openPickNo() === pickNo ? null : pickNo);
  }
}
