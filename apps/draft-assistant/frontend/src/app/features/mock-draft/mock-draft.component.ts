import { ChangeDetectionStrategy, Component, computed, inject } from "@angular/core";
import { DecimalPipe } from "@angular/common";
import { FormsModule } from "@angular/forms";
import { NgIcon } from "@ng-icons/core";
import { ZardButtonComponent } from "@/shared/components/button";
import { ZardCardComponent } from "@/shared/components/card";
import { ZardInputComponent } from "@/shared/components/input";
import { ZardNativeSelectDirective } from "@/shared/components/native-select";
import {
  SegmentedControlComponent,
  type SegmentedOption,
} from "@/shared/components/segmented-control";
import { ZardSwitchComponent } from "@/shared/components/switch";
import { PageHeaderComponent } from "../../shared/components/page-header";
import { LoadingStateComponent } from "../../shared/components/loading-state";
import { ErrorStateComponent } from "../../shared/components/error-state";
import { DraftHistoryStatusComponent } from "../draft/draft-history-status/draft-history-status.component";
import { provideDraftCards } from "../draft/draft-cards-source";
import { LikelyPicksCardComponent } from "../draft/likely-picks-card/likely-picks-card.component";
import { ManagerProfileComponent } from "../draft/manager-profile/manager-profile.component";
import { ManagerProfilesService } from "../draft/manager-profile/manager-profiles.service";
import { PickExplanationComponent } from "../draft/pick-explanation/pick-explanation.component";
import { PlayerDetailDrawerComponent } from "../draft/player-detail-drawer/player-detail-drawer.component";
import { DRAFT_MODE_LABELS, DraftMode } from "../draft/config/mode-weights";
import { MockBoardGridComponent } from "./mock-board-grid/mock-board-grid.component";
import { LeagueDraftChoiceComponent } from "./league-draft-choice/league-draft-choice.component";
import { MockDraftStore, MockPositionFilter } from "./mock-draft.store";
import type { DraftPlayerRow } from "../../core/models";
import { isProspect } from "../../core/utils/prospect.util";
import { receptionPoints } from "../draft/utils/draft-format.util";
import {
  canIncludeProspects,
  defaultRookieClass,
  MOCK_MAX_ROUNDS,
  MOCK_MAX_TEAMS,
  MOCK_MIN_ROUNDS,
  MOCK_MIN_TEAMS,
  MockFormat,
  MockSpeed,
  rookieClassOptions,
} from "./mock-draft-engine.util";

@Component({
  selector: "app-mock-draft",
  templateUrl: "./mock-draft.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [MockDraftStore, provideDraftCards(MockDraftStore), ManagerProfilesService],
  imports: [
    DecimalPipe,
    FormsModule,
    NgIcon,
    SegmentedControlComponent,
    ZardButtonComponent,
    ZardCardComponent,
    ZardInputComponent,
    ZardNativeSelectDirective,
    ZardSwitchComponent,
    DraftHistoryStatusComponent,
    LikelyPicksCardComponent,
    ManagerProfileComponent,
    PageHeaderComponent,
    LoadingStateComponent,
    ErrorStateComponent,
    PickExplanationComponent,
    LeagueDraftChoiceComponent,
    PlayerDetailDrawerComponent,
    MockBoardGridComponent,
  ],
})
export class MockDraftComponent {
  protected readonly store = inject(MockDraftStore);
  protected readonly managerProfiles = inject(ManagerProfilesService);

  protected readonly teamOptions = Array.from(
    { length: MOCK_MAX_TEAMS - MOCK_MIN_TEAMS + 1 },
    (_, i) => MOCK_MIN_TEAMS + i,
  );
  protected readonly minRounds = MOCK_MIN_ROUNDS;
  protected readonly maxRounds = MOCK_MAX_ROUNDS;
  protected readonly modes: { value: DraftMode; label: string }[] = (
    ["startup", "rookie", "redraft"] as DraftMode[]
  ).map((value) => ({ value, label: DRAFT_MODE_LABELS[value] }));
  protected readonly positions: MockPositionFilter[] = ["ALL", "QB", "RB", "WR", "TE"];
  protected readonly positionOptions: ReadonlyArray<SegmentedOption<MockPositionFilter>> =
    this.positions.map((p) => ({ value: p, label: p }));
  protected readonly formatOptions: ReadonlyArray<SegmentedOption<MockFormat>> = [
    { value: "1qb", label: "1QB" },
    { value: "sf", label: "Superflex" },
  ];
  protected readonly speedOptions: ReadonlyArray<SegmentedOption<MockSpeed>> = [
    { value: "instant", label: "Instant" },
    { value: "fast", label: "Fast" },
    { value: "normal", label: "Normal" },
  ];

  protected readonly slotOptions = computed(() =>
    Array.from({ length: this.store.settings().teams }, (_, i) => i + 1),
  );

  protected readonly statusLabel = computed(() => {
    const pickNo = this.store.currentPickNo();
    const teams = this.store.settings().teams;
    const pickInRound = ((pickNo - 1) % teams) + 1;
    const label = `Pick ${pickNo} · R${this.store.currentRound()}.${String(pickInRound).padStart(2, "0")}`;
    if (this.store.isUserTurn()) return `${label} — you're on the clock`;
    return `${label} — ${this.teamName(this.store.onClockRosterId())} is picking…`;
  });

  protected readonly userGrade = computed(() => this.store.grades().find((g) => g.isUser) ?? null);

  protected readonly hasUserPick = computed(() => this.store.picks().some((p) => p.isUser));

  protected readonly recentPicks = computed(() =>
    this.store
      .picks()
      .filter((p) => !p.isKeeper)
      .reverse()
      .slice(0, 8),
  );

  protected readonly rookieClasses = rookieClassOptions();
  protected readonly nextClass = defaultRookieClass();

  protected readonly offersProspects = computed(
    () => this.store.settings().mode === "startup" && canIncludeProspects(),
  );

  protected readonly orderLabel = computed(() => {
    if (this.store.draft().type !== "linear") return "Snake order";
    return this.store.settings().mode === "rookie" ? "Linear order (rookie draft)" : "Linear order";
  });

  /** Sleeper allows more teams than the mock. */
  protected readonly cutTeams = computed(() => {
    const teams = this.store.league()?.total_rosters ?? 0;
    return teams > MOCK_MAX_TEAMS ? teams : null;
  });

  protected readonly scoringLabel = computed(() => {
    const points = receptionPoints(null, this.store.league());
    const name =
      points === 1 ? "PPR" : points === 0.5 ? "Half-PPR" : points === 0 ? "Standard" : null;
    return name ?? `${points} points per reception`;
  });

  protected readonly endedEarly = computed(
    () => this.store.currentPickNo() <= this.store.totalPicks(),
  );

  protected readonly isProspect = isProspect;

  protected isEstimate(row: DraftPlayerRow): boolean {
    return this.offersProspects() && this.store.settings().includeProspects && row.rookie;
  }

  protected setLeague(leagueId: string | null): void {
    this.store.setLeague(this.store.leagues().find((l) => l.league_id === leagueId) ?? null);
  }

  protected setRookieClass(rookieClass: number): void {
    this.store.updateSettings({ rookieClass });
  }

  protected setIncludeProspects(includeProspects: boolean): void {
    this.store.updateSettings({ includeProspects });
  }

  protected setTeams(teams: number): void {
    this.store.updateSettings({ teams });
  }

  protected setSlot(value: number | "random"): void {
    this.store.updateSettings({ userSlot: value === "random" ? null : value });
  }

  protected setRounds(raw: string): void {
    const rounds = Number(raw);
    if (Number.isFinite(rounds)) this.store.updateSettings({ rounds });
  }

  protected setFormat(format: MockFormat): void {
    this.store.updateSettings({ format });
  }

  protected setMode(mode: DraftMode): void {
    this.store.updateSettings({ mode });
  }

  protected setSpeed(speed: MockSpeed): void {
    this.store.updateSettings({ speed });
  }

  protected setLikeLeagueMates(likeLeagueMates: boolean): void {
    this.store.updateSettings({ likeLeagueMates });
  }

  protected start(): void {
    void this.store.start();
  }

  protected restart(): void {
    this.managerProfiles.openRosterId.set(null);
    this.store.restart();
  }

  protected onSearch(event: Event): void {
    this.store.setSearchQuery((event.target as HTMLInputElement).value);
  }

  protected playerName(playerId: string): string {
    return this.store.rowById().get(playerId)?.fullName ?? playerId;
  }

  protected playerPos(playerId: string): string {
    return this.store.rowById().get(playerId)?.position ?? "";
  }

  protected teamName(rosterId: number | null): string {
    return this.store.teamRosters().find((t) => t.rosterId === rosterId)?.name ?? "CPU";
  }
}
