import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal } from "@angular/core";

import { FormsModule } from "@angular/forms";
import { ZardButtonComponent } from "@/shared/components/button";
import { ZardInputComponent } from "@/shared/components/input";
import { ZardInputGroupImports } from "@/shared/components/input-group";
import { ZardNativeSelectDirective } from "@/shared/components/native-select";
import { NgIcon } from "@ng-icons/core";
import { toSignal, toObservable } from "@angular/core/rxjs-interop";
import { switchMap } from "rxjs";
import { LoadingStateComponent } from "../../shared/components/loading-state";
import { ErrorStateComponent } from "../../shared/components/error-state";
import {
  PlayerRow,
  PlayersStore,
  PositionFilter,
  SortBy,
  SortDirection,
  ValueSource,
} from "./players.store";
import { TierSource } from "../../core/models";
import { SleeperPlayerStats } from "../../core/models";
import { resolveTier } from "../../core/utils/tier-resolution.util";
import { getTierColorClass } from "../../shared/pipes/tier-color.pipe";
import { PlayerDetailGridItem } from "../../shared/components/player-details-grid";
import { SleeperStatsService } from "../../core/adapters/sleeper/sleeper-stats.service";
import { AppStore } from "../../core/state/app.store";
import { PlayerCardComponent } from "../../shared/components/player-card";
import { CompareBarComponent } from "../compare/compare-bar/compare-bar.component";
import { CompareStore } from "../compare/compare.store";
import { ComparePlayerSnapshot, toCompareSnapshot } from "../compare/compare.util";
import { PlayerSeasonLine } from "../../shared/components/player-card/player-card.component";
import { PlayerStatsPanelComponent } from "../../shared/components/player-stats-panel/player-stats-panel.component";
import { PlayerStatsService } from "../../core/services/player-stats.service";
import { SeasonSummary } from "../../core/utils/fantasy-stats.util";

interface PlayersStoreView {
  selectedPositions: () => PositionFilter[];
  rookiesOnly: () => boolean;
  freeAgentsOnly: () => boolean;
  searchQuery: () => string;
  sortBy: () => SortBy;
  sortDirection: () => SortDirection;
  tierSource: () => TierSource;
  valueSource: () => ValueSource;
  ktcUnavailable: () => boolean;
  ktcStaleDays: () => number | null;
  ktcSyncedAt: () => string | null;
  loading: () => boolean;
  error: () => string | null;
  displayedRows: () => PlayerRow[];
  setRookiesOnly: (value: boolean) => void;
  setFreeAgentsOnly: (value: boolean) => void;
  setSearchQuery: (query: string) => void;
  setSortBy: (value: SortBy) => void;
  setSortDirection: (value: SortDirection) => void;
  setTierSource: (value: TierSource) => void;
  setValueSource: (value: ValueSource) => void;
  togglePosition: (position: PositionFilter) => void;
  loadPlayers: () => Promise<void>;
}

@Component({
  selector: "app-players",
  templateUrl: "./players.component.html",
  styleUrl: "./players.component.scss",
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [PlayersStore],
  imports: [
    FormsModule,
    NgIcon,
    ZardButtonComponent,
    ZardInputComponent,
    ZardInputGroupImports,
    ZardNativeSelectDirective,
    LoadingStateComponent,
    ErrorStateComponent,
    PlayerCardComponent,
    CompareBarComponent,
    PlayerStatsPanelComponent,
  ],
})
export class PlayersComponent {
  protected readonly store = inject(PlayersStore) as PlayersStoreView;
  private readonly appStore = inject(AppStore);
  private readonly statsService = inject(SleeperStatsService);
  protected readonly compareStore = inject(CompareStore);

  /** Fresh page data for the Compare view (REQ-PC-02). */
  protected readonly compareSnapshotFor = (playerId: string): ComparePlayerSnapshot | null => {
    const row = this.store.displayedRows().find((r) => r.playerId === playerId);
    return row ? toCompareSnapshot(row) : null;
  };

  protected toggleCompare(player: PlayerRow): void {
    this.compareStore.toggle(toCompareSnapshot(player));
  }

  protected readonly tierSources: Array<{ value: TierSource; label: string }> = [
    { value: "flock", label: "Flock" },
    { value: "average", label: "Avg KTC+Flock" },
    { value: "ktc", label: "KTC" },
  ];
  protected readonly valueSources: Array<{
    value: ValueSource;
    label: string;
  }> = [
    { value: "ktcValue", label: "KTC value" },
    { value: "averageRank", label: "Flock rank" },
  ];
  protected expandedPlayerId: string | null = null;
  protected readonly positions = ["QB", "RB", "WR", "TE"] as const;

  private static readonly PAGE_SIZE = 150;

  /** Rendered row count; resets whenever filters/sort change the result set. */
  private readonly rowLimit = linkedSignal(() => {
    this.store.displayedRows();
    return PlayersComponent.PAGE_SIZE;
  });

  // ── Fantasy season stats (live Sleeper, league scoring) ─────────────────────
  private readonly playerStats = inject(PlayerStatsService);
  protected readonly statsSeason = this.playerStats.primarySeason;
  protected readonly scoringLabel = this.playerStats.scoringLabel;

  private readonly seasonSummaries = toSignal(
    toObservable(this.statsSeason).pipe(
      switchMap((season) => this.playerStats.seasonSummaries(season)),
    ),
    { initialValue: new Map<string, SeasonSummary>() },
  );

  protected seasonLine(playerId: string): PlayerSeasonLine {
    const s = this.seasonSummaries().get(playerId);
    return s
      ? { ppg: s.ppg, points: s.points, finish: s.posFinish, gp: s.gp }
      : { ppg: null, points: null, finish: null, gp: null };
  }

  /** Store order, re-sorted by PPG / season points when one of those sorts is picked. */
  protected readonly sortedRows = computed(() => {
    const rows = this.store.displayedRows();
    const sortBy = this.store.sortBy();
    if (sortBy !== "ppg" && sortBy !== "seasonPoints") return rows;
    const summaries = this.seasonSummaries();
    const dir = this.store.sortDirection() === "asc" ? 1 : -1;
    const key = (id: string): number | null => {
      const s = summaries.get(id);
      if (!s) return null;
      return sortBy === "ppg" ? (s.ppgRank !== null ? s.ppg : null) : s.points;
    };
    // Players without stats (or too few games for a PPG rank) always sink to the bottom.
    return [...rows].sort((a, b) => {
      const ka = key(a.playerId);
      const kb = key(b.playerId);
      if (ka === null && kb === null) return 0;
      if (ka === null) return 1;
      if (kb === null) return -1;
      return (ka - kb) * dir;
    });
  });

  protected readonly visibleRows = computed(() => this.sortedRows().slice(0, this.rowLimit()));

  protected readonly nextBatchSize = computed(() =>
    Math.min(PlayersComponent.PAGE_SIZE, this.sortedRows().length - this.rowLimit()),
  );

  protected showMore(): void {
    this.rowLimit.update((n) => n + PlayersComponent.PAGE_SIZE);
  }

  protected positionalRank(player: PlayerRow): number | null {
    return this.store.valueSource() === "ktcValue"
      ? (player.ktcPositionalRank ?? null)
      : (player.flockAveragePositionalRank ?? null);
  }

  protected readonly hasLeague = computed(() => !!this.appStore.selectedLeague());

  private readonly seasonYear = computed(() => {
    const season = this.appStore.selectedLeague()?.season;
    return season ? Number(season) : new Date().getUTCFullYear() - 1;
  });

  protected readonly statsMap = toSignal(
    toObservable(this.seasonYear).pipe(switchMap((year) => this.statsService.fetchStats(year))),
    { initialValue: new Map<string, SleeperPlayerStats>() },
  );

  protected playerCardRank(player: PlayerRow): number | null {
    return this.store.valueSource() === "ktcValue" ? player.ktcRank : player.averageRank;
  }

  protected playerCardRankLabel(): string {
    return this.store.valueSource() === "ktcValue" ? "KTC" : "Flock";
  }

  protected togglePosition(position: "QB" | "RB" | "WR" | "TE"): void {
    this.store.togglePosition(position);
  }

  protected retryLoad(): void {
    this.store.loadPlayers();
  }

  protected toggleExpanded(playerId: string): void {
    this.expandedPlayerId = this.expandedPlayerId === playerId ? null : playerId;
  }

  protected isExpanded(playerId: string): boolean {
    return this.expandedPlayerId === playerId;
  }

  protected tierColorClass(player: PlayerRow): string {
    const tier = this.resolveTierValue(player, this.store.tierSource(), true);
    return getTierColorClass(tier);
  }

  protected selectedTierValue(player: PlayerRow, positional: boolean): number | null {
    return this.resolveTierValue(player, this.store.tierSource(), positional);
  }

  protected secondaryTierText(player: PlayerRow, positional: boolean): string {
    const source = this.store.tierSource();
    if (source === "average") {
      return `Flock: ${this.formatTier(this.resolveTierValue(player, "flock", positional))}, KTC: ${this.formatTier(this.resolveTierValue(player, "ktc", positional))}`;
    }

    if (source === "flock") {
      return `KTC: ${this.formatTier(this.resolveTierValue(player, "ktc", positional))}, Avg: ${this.formatTier(this.resolveTierValue(player, "average", positional))}`;
    }

    return `Flock: ${this.formatTier(this.resolveTierValue(player, "flock", positional))}, Avg: ${this.formatTier(this.resolveTierValue(player, "average", positional))}`;
  }

  protected selectedValue(player: PlayerRow): number | null {
    const source = this.store.valueSource();
    return source === "ktcValue" ? player.ktcValue : player.averageRank;
  }

  protected selectedValueLabel(): string {
    return this.store.valueSource() === "ktcValue" ? "KTC Value" : "Flock Average Rank";
  }

  protected playerDetailItems(player: PlayerRow): PlayerDetailGridItem[] {
    return [
      { label: "Rookie", value: player.rookie ? "Yes" : "No" },
      { label: "Sleeper Rank", value: this.formatNullable(player.sleeperRank) },
      {
        label: "Overall Tier",
        value: this.formatNullable(this.selectedTierValue(player, false)),
        subtext: `(${this.secondaryTierText(player, false)})`,
      },
      {
        label: "Positional Tier",
        value: this.formatNullable(this.selectedTierValue(player, true)),
        subtext: `(${this.secondaryTierText(player, true)})`,
      },
      { label: "KTC Rank", value: this.formatNullable(player.ktcRank) },
      {
        label: this.selectedValueLabel(),
        value: this.formatNullable(this.selectedValue(player)),
      },
    ];
  }

  private resolveTierValue(
    player: PlayerRow,
    source: TierSource,
    positional: boolean,
  ): number | null {
    const ktcTier = positional ? player.positionalTier : player.overallTier;
    const flockTier = positional ? player.flockAveragePositionalTier : player.flockAverageTier;
    return resolveTier(ktcTier, flockTier, source);
  }

  private formatTier(value: number | null): string {
    return value === null ? "-" : String(value);
  }

  private formatNullable(value: number | null | undefined): string {
    return value === null || value === undefined ? "-" : String(value);
  }
}
