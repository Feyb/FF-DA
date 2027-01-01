import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  linkedSignal,
  signal,
} from "@angular/core";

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
import { PlayerRow, PlayersStore, ValueSource } from "./players.store";
import { SleeperPlayerStats, TierSource } from "../../core/models";
import { resolveTier } from "../../core/utils/tier-resolution.util";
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

@Component({
  selector: "app-players",
  templateUrl: "./players.component.html",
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
  protected readonly store = inject(PlayersStore);
  private readonly appStore = inject(AppStore);
  private readonly statsService = inject(SleeperStatsService);
  protected readonly compareStore = inject(CompareStore);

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
  protected readonly expandedPlayerId = signal<string | null>(null);
  protected readonly positions = ["QB", "RB", "WR", "TE"] as const;

  private static readonly PAGE_SIZE = 150;

  private readonly rowLimit = linkedSignal(() => {
    this.store.displayedRows();
    return PlayersComponent.PAGE_SIZE;
  });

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

  protected readonly hasLeague = computed(() => !!this.appStore.selectedLeague());

  private readonly seasonYear = computed(() => {
    const season = this.appStore.selectedLeague()?.season;
    return season ? Number(season) : new Date().getUTCFullYear() - 1;
  });

  protected readonly statsMap = toSignal(
    toObservable(this.seasonYear).pipe(switchMap((year) => this.statsService.fetchStats(year))),
    { initialValue: new Map<string, SleeperPlayerStats>() },
  );

  private readonly byKtc = computed(() => this.store.valueSource() === "ktcValue");
  protected readonly rankLabel = computed(() => (this.byKtc() ? "KTC" : "Flock"));

  protected rank(player: PlayerRow): number | null {
    return this.byKtc() ? player.ktcRank : player.averageRank;
  }

  protected positionalRank(player: PlayerRow): number | null {
    return (this.byKtc() ? player.ktcPositionalRank : player.flockAveragePositionalRank) ?? null;
  }

  protected toggleExpanded(playerId: string): void {
    this.expandedPlayerId.update((id) => (id === playerId ? null : playerId));
  }

  protected tier(player: PlayerRow): number | null {
    return resolveTier(player.overallTier, player.flockAverageTier, this.store.tierSource());
  }

  protected positionalTier(player: PlayerRow): number | null {
    return resolveTier(
      player.positionalTier,
      player.flockAveragePositionalTier,
      this.store.tierSource(),
    );
  }

  protected details(player: PlayerRow): { label: string; value: string | number }[] {
    return [
      { label: "Rookie", value: player.rookie ? "Yes" : "No" },
      { label: "Sleeper Rank", value: player.sleeperRank ?? "-" },
      { label: "Overall Tier", value: this.tier(player) ?? "-" },
      { label: "Positional Tier", value: this.positionalTier(player) ?? "-" },
      { label: "KTC Rank", value: player.ktcRank ?? "-" },
      this.byKtc()
        ? { label: "KTC Value", value: player.ktcValue ?? "-" }
        : { label: "Flock Average Rank", value: player.averageRank ?? "-" },
    ];
  }
}
