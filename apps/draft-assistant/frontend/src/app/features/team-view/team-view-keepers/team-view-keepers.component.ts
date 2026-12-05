import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from "@angular/core";
import { DecimalPipe } from "@angular/common";
import { NgIcon } from "@ng-icons/core";
import { ZardBadgeComponent } from "@/shared/components/badge";
import { ZardButtonComponent } from "@/shared/components/button";
import { ZardInputComponent } from "@/shared/components/input";
import {
  SegmentedControlComponent,
  SegmentedOption,
} from "../../../shared/components/segmented-control";
import { ErrorStateComponent } from "../../../shared/components/error-state";
import { LoadingStateComponent } from "../../../shared/components/loading-state";
import { KeepersStore } from "./keepers.store";
import { KeeperEvaluation } from "./keeper-value.util";

type KeeperScope = "mine" | "league";

/** Parse a number input; empty / invalid → null. */
const readNumber = (event: Event): number | null => {
  const raw = (event.target as HTMLInputElement | null)?.value?.trim() ?? "";
  if (raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
};

/** Keeper Value Calculator (REQ-KP-*): lazy-loaded "Keepers" tab of the Team View. */
@Component({
  selector: "app-team-view-keepers",
  templateUrl: "./team-view-keepers.component.html",
  styleUrl: "./team-view-keepers.component.scss",
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [KeepersStore],
  imports: [
    DecimalPipe,
    NgIcon,
    ZardBadgeComponent,
    ZardButtonComponent,
    ZardInputComponent,
    SegmentedControlComponent,
    ErrorStateComponent,
    LoadingStateComponent,
  ],
})
export class TeamViewKeepersComponent {
  protected readonly store = inject(KeepersStore);

  /** Roster selected in the Team View picker. */
  readonly selectedRosterId = input<number | null>(null);

  protected readonly scope = signal<KeeperScope>("mine");
  protected readonly showSettings = signal(false);
  protected readonly scopeOptions: SegmentedOption<KeeperScope>[] = [
    { value: "mine", label: "My team" },
    { value: "league", label: "League" },
  ];

  protected readonly myTeam = computed(
    () => this.store.teamResults().find((t) => t.rosterId === this.selectedRosterId()) ?? null,
  );

  /** League view: teams ordered by total surplus of their recommended keepers. */
  protected readonly leagueTeams = computed(() =>
    [...this.store.teamResults()].sort((a, b) => b.totalSurplus - a.totalSurplus),
  );

  protected readonly overrideCount = computed(
    () => Object.keys(this.store.rules().overrides).length,
  );

  protected costLabel(row: KeeperEvaluation): string {
    if (row.cost.source === "override") return "manual";
    if (row.cost.source === "undrafted") return "undrafted";
    return `drafted R${row.cost.draftedRound}`;
  }

  protected onMaxKeepers(event: Event): void {
    this.store.setMaxKeepers(readNumber(event));
  }

  protected onRoundsEarlier(event: Event): void {
    this.store.setRoundsEarlier(readNumber(event) ?? 0);
  }

  protected onUndraftedRound(event: Event): void {
    this.store.setUndraftedRound(readNumber(event));
  }

  protected onOverride(playerId: string, event: Event): void {
    const value = readNumber(event);
    this.store.setOverride(playerId, value !== null && value >= 1 ? value : null);
  }
}
