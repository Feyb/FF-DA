import { ChangeDetectionStrategy, Component, computed, inject, signal } from "@angular/core";
import { NgIcon } from "@ng-icons/core";
import { ZardNativeSelectDirective } from "@/shared/components/native-select";
import { TeamViewPlayer } from "../../core/models";
import { AppStore } from "../../core/state/app.store";
import { scoringLabel, toScoringSettings } from "../../core/utils/fantasy-stats.util";
import { START_SIT_MAX_WEEK, TeamViewStore } from "./team-view.store";
import { MIN_PROJECTION_GAIN } from "../../core/services/lineup-suggestion.service";
import { LoadingStateComponent } from "../../shared/components/loading-state";
import { ErrorStateComponent } from "../../shared/components/error-state";
import { PageHeaderComponent } from "../../shared/components/page-header";
import {
  RosterTableRow,
  TeamViewRosterTableComponent,
} from "./team-view-roster-table/team-view-roster-table.component";
import { TeamViewStandingsPanelComponent } from "./team-view-standings-panel/team-view-standings-panel.component";
import { TeamViewSummaryComponent } from "./team-view-summary/team-view-summary.component";
import { TeamViewStartSitComponent } from "./team-view-start-sit/team-view-start-sit.component";
import { TeamViewKeepersComponent } from "./team-view-keepers/team-view-keepers.component";
import { isKeeperLeague } from "./team-view-keepers/keeper-value.util";
import {
  SegmentedControlComponent,
  SegmentedOption,
} from "../../shared/components/segmented-control";

type TeamViewTab = "roster" | "keepers";
import { TeamViewMatchupComponent } from "./team-view-matchup/team-view-matchup.component";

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
    NgIcon,
    ZardNativeSelectDirective,
    LoadingStateComponent,
    ErrorStateComponent,
    PageHeaderComponent,
    TeamViewRosterTableComponent,
    TeamViewStandingsPanelComponent,
    TeamViewSummaryComponent,
    TeamViewStartSitComponent,
    TeamViewKeepersComponent,
    SegmentedControlComponent,
    TeamViewMatchupComponent,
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

  // ── Keepers tab (REQ-KP-01): keeper leagues only ──────────────────────
  protected readonly isKeeperLeague = computed(() =>
    isKeeperLeague(this.appStore.selectedLeague()?.settings),
  );
  protected readonly tab = signal<TeamViewTab>("roster");
  protected readonly tabOptions: SegmentedOption<TeamViewTab>[] = [
    { value: "roster", label: "Roster" },
    { value: "keepers", label: "Keepers" },
  ];
  protected readonly showKeepers = computed(
    () => this.isKeeperLeague() && this.tab() === "keepers",
  );

  protected readonly showMatchups = computed(() => this.store.matchupsByPlayerId().size > 0);

  // ── Start/Sit (REQ-SS-01..07) ──────────────────────────────────────────
  protected readonly maxWeek = START_SIT_MAX_WEEK;
  protected readonly minProjectionGain = MIN_PROJECTION_GAIN;
  protected readonly scoringLabel = computed(() =>
    scoringLabel(toScoringSettings(this.appStore.selectedLeague()?.scoring_settings)),
  );

  protected onRosterSelect(event: Event): void {
    const rosterId = Number((event.target as HTMLSelectElement | null)?.value);
    if (!Number.isNaN(rosterId)) {
      this.store.selectRoster(rosterId);
    }
  }

  protected retryLoad(): void {
    this.store.retry();
  }
}
