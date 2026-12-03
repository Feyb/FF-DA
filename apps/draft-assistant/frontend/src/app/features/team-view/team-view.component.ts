import { ChangeDetectionStrategy, Component, computed, inject } from "@angular/core";

import { MatFormFieldModule } from "@angular/material/form-field";
import { MatIconModule } from "@angular/material/icon";
import { MatSelectChange, MatSelectModule } from "@angular/material/select";
import { TeamViewPlayer } from "../../core/models";
import { AppStore } from "../../core/state/app.store";
import { TeamViewStore } from "./team-view.store";
import { LoadingStateComponent } from "../../shared/components/loading-state";
import { ErrorStateComponent } from "../../shared/components/error-state";
import { PageHeaderComponent } from "../../shared/components/page-header";
import {
  RosterTableRow,
  TeamViewRosterTableComponent,
} from "./team-view-roster-table/team-view-roster-table.component";
import { TeamViewStandingsPanelComponent } from "./team-view-standings-panel/team-view-standings-panel.component";
import { TeamViewSummaryComponent } from "./team-view-summary/team-view-summary.component";

const POSITION_ORDER: Record<string, number> = { QB: 0, RB: 1, WR: 2, TE: 3 };

/** Bench/taxi/IR order: grouped by position (QB→TE→others), then by value (store pre-sorts by KTC rank). */
const toPositionRows = (players: TeamViewPlayer[]): RosterTableRow[] =>
  [...players]
    .sort((a, b) => (POSITION_ORDER[a.position] ?? 9) - (POSITION_ORDER[b.position] ?? 9))
    .map((player) => ({ slot: null, player }));

@Component({
  selector: "app-team-view",
  templateUrl: "./team-view.component.html",
  styleUrl: "./team-view.component.scss",
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [TeamViewStore],
  imports: [
    MatFormFieldModule,
    MatSelectModule,
    MatIconModule,
    LoadingStateComponent,
    ErrorStateComponent,
    PageHeaderComponent,
    TeamViewRosterTableComponent,
    TeamViewStandingsPanelComponent,
    TeamViewSummaryComponent,
  ],
})
export class TeamViewComponent {
  protected readonly store = inject(TeamViewStore);
  protected readonly appStore = inject(AppStore);

  protected readonly starterRows = computed<RosterTableRow[]>(() => {
    const sections = this.store.sections();
    // Fallback when league slot config is unavailable: value-sorted starters.
    return sections.starterSlots.length > 0
      ? sections.starterSlots
      : sections.starters.map((player) => ({ slot: player.position, player }));
  });

  protected readonly benchRows = computed(() => toPositionRows(this.store.sections().bench));
  protected readonly taxiRows = computed(() => toPositionRows(this.store.sections().taxi));
  protected readonly irRows = computed(() => toPositionRows(this.store.sections().ir));

  protected readonly allPlayers = computed(() => {
    const s = this.store.sections();
    return [...s.starters, ...s.bench, ...s.taxi, ...s.ir];
  });

  protected readonly showMatchups = computed(() => this.store.matchupsByPlayerId().size > 0);

  protected onRosterSelect(event: MatSelectChange): void {
    const rosterId = Number(event.value);
    if (!Number.isNaN(rosterId)) {
      this.store.selectRoster(rosterId);
    }
  }

  protected retryLoad(): void {
    this.store.retry();
  }
}
