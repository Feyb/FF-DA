import { ChangeDetectionStrategy, Component, computed, inject } from "@angular/core";

import { FormsModule } from "@angular/forms";
import { ZardInputComponent } from "@/shared/components/input";
import { ZardInputGroupImports } from "@/shared/components/input-group";
import { NgIcon } from "@ng-icons/core";
import { toSignal, toObservable } from "@angular/core/rxjs-interop";
import { switchMap } from "rxjs";
import { DraftPlayerRow, SleeperPlayerStats } from "../../../core/models";
import { DraftPlayerDisplayRow, DraftStore, rankForSortSource } from "../draft.store";
import {
  sortSourceRankLabel,
  sortSourceShortLabel,
  effGradeFromScore,
} from "../draft-display.util";
import { getTierColorClass } from "../../../shared/pipes/tier-color.pipe";
import { openPicksBefore } from "../utils/pick-order.util";
import { resolveDraftTier } from "../draft-ranking.util";
import { resolveTier } from "../../../core/utils/tier-resolution.util";
import { SleeperStatsService } from "../../../core/adapters/sleeper/sleeper-stats.service";
import { AppStore } from "../../../core/state/app.store";
import { PlayerCardComponent } from "../../../shared/components/player-card";
import { CompareStore } from "../../compare/compare.store";
import { toCompareSnapshot } from "../../compare/compare.util";

@Component({
  selector: "app-draft-player-list",
  templateUrl: "./draft-player-list.component.html",
  styleUrl: "./draft-player-list.component.scss",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, ZardInputComponent, ZardInputGroupImports, NgIcon, PlayerCardComponent],
})
export class DraftPlayerListComponent {
  protected readonly store = inject(DraftStore);
  private readonly appStore = inject(AppStore);
  private readonly statsService = inject(SleeperStatsService);
  protected readonly compareStore = inject(CompareStore);
  protected static readonly MAX_VISIBLE_PLAYERS = 120;

  private readonly seasonYear = computed(() => {
    const season = this.appStore.selectedLeague()?.season;
    return season ? Number(season) : new Date().getUTCFullYear() - 1;
  });

  protected readonly statsMap = toSignal(
    toObservable(this.seasonYear).pipe(switchMap((year) => this.statsService.fetchStats(year))),
    { initialValue: new Map<string, SleeperPlayerStats>() },
  );

  protected readonly visiblePlayerRows = computed(() =>
    this.store.allPlayerRows().slice(0, DraftPlayerListComponent.MAX_VISIBLE_PLAYERS),
  );
  protected readonly visibleUndraftedRows = computed(() =>
    this.visiblePlayerRows().filter((r) => !r.isDrafted),
  );
  protected readonly undraftedIndexMap = computed(() => {
    const map = new Map<string, number>();
    this.visibleUndraftedRows().forEach((r, i) => map.set(r.playerId, i));
    return map;
  });
  protected readonly userNextPickNumber = computed(() => this.store.userNextPickNumber());

  /** Board tier (one scale, monotonic) when available, else the legacy source tier. */
  protected rowBoardTier(row: DraftPlayerRow): number | null {
    const board = this.store.boardTierByPlayer();
    if (board.size > 0) return board.get(row.playerId)?.tier ?? null;
    return this.rowResolvedTier(row);
  }

  protected rowPosTierLabel(row: DraftPlayerRow): string | null {
    const info = this.store.boardTierByPlayer().get(row.playerId);
    return info ? `${row.position} T${info.posTier}` : null;
  }

  protected rowPosTierLast(row: DraftPlayerRow): boolean {
    return this.store.boardTierByPlayer().get(row.playerId)?.lastInPosTier ?? false;
  }

  protected rowResolvedTier(row: DraftPlayerRow): number | null {
    const resolved = resolveDraftTier(row, this.store.tierSource());
    return resolved === Number.MAX_SAFE_INTEGER ? null : resolved;
  }

  protected rowOverallTier(row: DraftPlayerRow): number | null {
    const flockTier = row.flockAverageTier ?? row.flockRookieTier ?? null;
    return resolveTier(row.overallTier, flockTier, this.store.tierSource());
  }

  protected rowRank(row: DraftPlayerRow): number | null {
    const source = this.store.sortSource();
    if (source === "weightedComposite") {
      return this.store.rankingPlaceByPlayer().get(row.playerId) ?? null;
    }
    return rankForSortSource(row, source);
  }

  protected rowPositionalRank(row: DraftPlayerRow): number | null {
    switch (this.store.sortSource()) {
      case "ktcRank":
        return row.ktcPositionalRank ?? null;
      case "flockRank":
        return row.flockAveragePositionalRank ?? null;
      default:
        return null;
    }
  }

  protected effGradeForPlayer(row: DraftPlayerRow): string | null {
    return effGradeFromScore(this.store.effScoreByPlayer().get(row.playerId));
  }

  protected tierColorClass(row: DraftPlayerDisplayRow): string {
    if (row.isDrafted) return "";
    return getTierColorClass(this.rowBoardTier(row));
  }

  protected sortSourceRankLabel(): string {
    return sortSourceRankLabel(this.store.sortSource());
  }

  protected sortSourceShortLabel(): string {
    return sortSourceShortLabel(this.store.sortSource());
  }

  protected shouldShowTierDivider(
    undraftedRows: DraftPlayerDisplayRow[],
    undraftedIndex: number,
  ): boolean {
    if (undraftedIndex === 0) return true;
    const currentTier = undraftedRows[undraftedIndex]
      ? this.rowBoardTier(undraftedRows[undraftedIndex])
      : null;
    const previousTier = undraftedRows[undraftedIndex - 1]
      ? this.rowBoardTier(undraftedRows[undraftedIndex - 1])
      : null;
    return currentTier !== previousTier;
  }

  protected shouldShowNextPickDivider(
    undraftedRows: DraftPlayerDisplayRow[],
    undraftedIndex: number,
  ): boolean {
    const userNextPick = this.userNextPickNumber();
    if (!userNextPick || undraftedIndex === 0) return false;
    return undraftedIndex === openPicksBefore(this.store.picks(), userNextPick).length;
  }

  protected nextPickDividerLabel(): string {
    const userNextPick = this.userNextPickNumber();
    if (!userNextPick) return "Your next pick";

    const draft = this.store.selectedDraft();
    if (!draft?.settings?.["teams"]) return `Your next pick (#${userNextPick})`;

    const teams = draft.settings["teams"] as number;
    const round = Math.floor((userNextPick - 1) / teams) + 1;
    const pickInRound = ((userNextPick - 1) % teams) + 1;
    return `Your next pick (#${userNextPick} • R${round}.${String(pickInRound).padStart(String(teams).length, "0")})`;
  }

  protected tierDividerLabel(row: DraftPlayerRow): string {
    const tier = this.rowBoardTier(row);
    return tier === null ? "Un-tiered" : `Tier ${tier}`;
  }

  protected toggleCompare(row: DraftPlayerRow): void {
    const effScore = this.store.effScoreByPlayer().get(row.playerId) ?? null;
    this.compareStore.toggle(toCompareSnapshot(row, { effScore }));
  }

  /** On the user's avoid list while "Use my rankings" is on (REQ-MR-14). */
  protected isAvoided(playerId: string): boolean {
    return this.store.myRanking()?.avoidIds.has(playerId) ?? false;
  }

  protected toggleStar(playerId: string): void {
    this.store.toggleStar(playerId);
  }

  protected isStarred(playerId: string): boolean {
    return this.store.starredPlayerIds().includes(playerId);
  }

  protected toggleNeededPositionsOnly(): void {
    this.store.toggleNeededPositionsOnly();
  }
}
