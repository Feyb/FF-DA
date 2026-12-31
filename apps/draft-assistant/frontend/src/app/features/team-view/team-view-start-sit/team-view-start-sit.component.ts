import { ChangeDetectionStrategy, Component, computed, input, output } from "@angular/core";
import { NgIcon } from "@ng-icons/core";
import { ZardNativeSelectDirective } from "@/shared/components/native-select";
import { StartSitScoreSource } from "../../../core/services/lineup-suggestion.service";
import {
  LineupOrderChange,
  ScoredStartSitPlayer,
  StartSitPlan,
} from "../../../core/utils/start-sit.util";

interface SlotRow {
  slot: string;
  optimizable: boolean;
  current: ScoredStartSitPlayer | null;
  optimal: ScoredStartSitPlayer | null;
  changed: boolean;
}

/**
 * REQ-SS-01: Start/Sit lineup optimizer card (presentational). Shows current vs optimal
 * totals, bye/injury flags and the slot-by-slot lineup; the swap list itself is the
 * page's lineup suggestions (same projections, ≥ 2 pt edge) so there is one list only.
 */
@Component({
  selector: "app-team-view-start-sit",
  templateUrl: "./team-view-start-sit.component.html",
  styleUrl: "./team-view-start-sit.component.scss",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgIcon, ZardNativeSelectDirective],
})
export class TeamViewStartSitComponent {
  readonly plan = input<StartSitPlan | null>(null);
  readonly source = input<StartSitScoreSource | null>(null);
  readonly loading = input(false);
  readonly selectedWeek = input<number | null>(null);
  readonly currentWeek = input<number | null>(null);
  readonly maxWeek = input(18);
  /** Projection scoring shown in the header, e.g. "Half-PPR". */
  readonly scoringLabel = input("Half-PPR");
  /** Number of swap suggestions shown above (LineupSuggestionService.buildSuggestions). */
  readonly suggestionCount = input(0);
  /** Projected-points edge a swap needs before it is suggested. */
  readonly minGain = input(2);
  readonly weekChange = output<number>();

  protected readonly weeks = computed(() =>
    Array.from({ length: this.maxWeek() }, (_, i) => i + 1),
  );

  protected readonly isPoints = computed(() => this.source() === "projections");

  protected readonly rows = computed<SlotRow[]>(() => {
    const plan = this.plan();
    if (!plan) return [];
    return plan.current.map((a, i) => {
      const optimal = plan.optimal[i]?.player ?? null;
      return {
        slot: a.slot,
        optimizable: a.optimizable,
        current: a.player,
        optimal,
        changed: (a.player?.playerId ?? null) !== (optimal?.playerId ?? null),
      };
    });
  });

  protected readonly isOptimal = computed(
    () => this.rows().length > 0 && this.rows().every((row) => !row.changed),
  );

  protected onWeekSelect(event: Event): void {
    const week = Number((event.target as HTMLSelectElement | null)?.value);
    if (Number.isInteger(week)) this.weekChange.emit(week);
  }

  protected formatScore(value: number | null | undefined): string {
    if (value == null) return "—";
    return this.isPoints() ? value.toFixed(1) : Math.round(value).toLocaleString();
  }

  protected formatGain(value: number): string {
    const unit = this.isPoints() ? "pts" : "value";
    return `+${this.formatScore(value)} ${unit}`;
  }

  /** Why two starters trade slots (REQ-SS-08), kickoff times in the user's time zone. */
  protected orderReason(change: LineupOrderChange): string {
    const { later, earlier, replacement } = change;
    return (
      `${later.fullName} plays ${formatKickoff(later.kickoff)}, after ${earlier.fullName} ` +
      `(${formatKickoff(earlier.kickoff)}). If ${later.fullName} is a late scratch, ` +
      `${replacement.fullName} (${replacement.position}, ${this.formatScore(replacement.score)} pts) ` +
      `can still step in.`
    );
  }

  protected slotLabel(slot: string): string {
    switch (slot) {
      case "SUPER_FLEX":
        return "SF";
      case "WRRB_FLEX":
        return "W/R";
      case "REC_FLEX":
        return "W/T";
      default:
        return slot;
    }
  }

  protected flagLabel(player: ScoredStartSitPlayer | null): string | null {
    if (!player?.zeroReason) return null;
    return player.zeroReason === "bye" ? "BYE" : (player.injuryStatus ?? "OUT").toUpperCase();
  }
}

function formatKickoff(kickoff: number | null | undefined): string {
  if (kickoff == null) return "—";
  return new Date(kickoff).toLocaleString([], {
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}
