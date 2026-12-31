import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from "@angular/core";
import { NgTemplateOutlet } from "@angular/common";
import { NgIcon } from "@ng-icons/core";
import { firstValueFrom } from "rxjs";
import { ZardNativeSelectDirective } from "@/shared/components/native-select";
import { NflverseService } from "../../../core/adapters/nflverse/nflverse.service";
import { SleeperService } from "../../../core/adapters/sleeper/sleeper.service";
import {
  LeagueStandingEntry,
  NflDefenseStatsAsset,
  NflState,
  SleeperCatalogPlayer,
  SleeperMatchupEntry,
  SleeperWeeklyProjection,
} from "../../../core/models";
import { StartSitScoreSource } from "../../../core/services/lineup-suggestion.service";
import { AppStore } from "../../../core/state/app.store";
import {
  EdgeGroupSummary,
  MatchupPhase,
  MatchupPlayerLine,
  MatchupSideTotals,
  MatchupSlotRow,
  alignStarters,
  edgeSummary,
  findOpponentEntry,
  matchupPhase,
  pairSlots,
  scoreMatchupPlayer,
  sideTotals,
  winProbability,
} from "../../../core/utils/matchup.util";
import { StartSitPlan } from "../../../core/utils/start-sit.util";
import { buildFullName } from "../../../core/utils/player-name.util";
import { projectedPoints, toScoringSettings } from "../../../core/utils/fantasy-stats.util";
import { START_SIT_MAX_WEEK } from "../team-view.store";

interface MatchupTeam {
  rosterId: number;
  name: string;
  avatarUrl: string | null;
  totals: MatchupSideTotals;
}

interface MatchupView {
  week: number;
  phase: MatchupPhase;
  mine: MatchupTeam;
  theirs: MatchupTeam;
  /** P(my team wins), 0–1. */
  winProbability: number;
  rows: MatchupSlotRow[];
  edges: EdgeGroupSummary[];
  /** False when the projection request failed (projections shown as 0). */
  hasProjections: boolean;
}

type EmptyReason = "offseason" | "no-opponent" | "error" | null;

/**
 * REQ-MU-01..08: Weekly Matchup Preview (Team view section, lazy via @defer).
 * Loads its own week data (Sleeper matchups + projections); all maths in matchup.util.
 */
@Component({
  selector: "app-team-view-matchup",
  templateUrl: "./team-view-matchup.component.html",
  styleUrl: "./team-view-matchup.component.scss",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgIcon, NgTemplateOutlet, ZardNativeSelectDirective],
})
export class TeamViewMatchupComponent {
  private readonly sleeper = inject(SleeperService);
  private readonly nflverse = inject(NflverseService);
  private readonly appStore = inject(AppStore);

  readonly rosterId = input<number | null>(null);
  /** League standings — source of team names and avatars. */
  readonly standings = input<LeagueStandingEntry[]>([]);
  /** Existing Start/Sit optimizer output (REQ-MU-07 hint). */
  readonly startSitPlan = input<StartSitPlan | null>(null);
  readonly startSitSource = input<StartSitScoreSource | null>(null);
  readonly startSitWeek = input<number | null>(null);

  protected readonly weeks = Array.from({ length: START_SIT_MAX_WEEK }, (_, i) => i + 1);
  protected readonly nflState = signal<NflState | null>(null);
  protected readonly stateLoaded = signal(false);
  protected readonly selectedWeek = signal<number | null>(null);
  protected readonly loading = signal(false);
  protected readonly view = signal<MatchupView | null>(null);
  protected readonly emptyReason = signal<EmptyReason>(null);

  protected readonly inSeason = computed(() => {
    const type = this.nflState()?.season_type;
    return type === "regular" || type === "post";
  });

  protected readonly currentWeek = computed(() => {
    const s = this.nflState();
    return s ? clampWeek(s.display_week ?? s.week) : null;
  });

  /** Optimal lineup projects higher than the current starters for this week. */
  protected readonly optimizerGain = computed(() => {
    const plan = this.startSitPlan();
    const v = this.view();
    if (!plan || !v || v.phase === "final") return 0;
    if (this.startSitSource() !== "projections" || this.startSitWeek() !== v.week) return 0;
    return plan.gain > 0 ? plan.gain : 0;
  });

  private requestId = 0;

  constructor() {
    const destroyRef = inject(DestroyRef);
    destroyRef.onDestroy(() => this.requestId++);

    void this.loadNflState();

    effect(() => {
      const leagueId = this.appStore.selectedLeague()?.league_id ?? null;
      const rosterId = this.rosterId();
      const week = this.selectedWeek();
      const state = this.nflState();
      if (!leagueId || rosterId == null || week == null || !state || !this.inSeason()) return;
      untracked(() => void this.loadWeek(leagueId, rosterId, week, state));
    });
  }

  protected onWeekSelect(event: Event): void {
    const week = Number((event.target as HTMLSelectElement | null)?.value);
    if (Number.isInteger(week) && week >= 1 && week <= START_SIT_MAX_WEEK) {
      this.selectedWeek.set(week);
    }
  }

  protected scrollToStartSit(): void {
    document.getElementById("start-sit")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  protected fmt(value: number | null | undefined): string {
    return value == null ? "—" : value.toFixed(1);
  }

  protected pct(p: number): number {
    return Math.round(p * 100);
  }

  protected signed(value: number): string {
    return `${value > 0 ? "+" : ""}${value.toFixed(1)}`;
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

  protected flagLabel(player: MatchupPlayerLine | null): string | null {
    if (!player?.zeroReason) return null;
    return player.zeroReason === "bye" ? "BYE" : (player.injuryStatus ?? "OUT").toUpperCase();
  }

  /** Main number per player: actual once the week started, else the projection. */
  protected mainPoints(player: MatchupPlayerLine, phase: MatchupPhase): string {
    return this.fmt(phase === "pre" ? player.projected : player.actual);
  }

  private async loadNflState(): Promise<void> {
    try {
      const state = await firstValueFrom(this.sleeper.getNflState());
      this.nflState.set(state);
      if (state.season_type === "regular" || state.season_type === "post") {
        this.selectedWeek.set(clampWeek(state.display_week ?? state.week));
      } else {
        this.emptyReason.set("offseason");
      }
    } catch {
      this.emptyReason.set("error");
    } finally {
      this.stateLoaded.set(true);
    }
  }

  private async loadWeek(
    leagueId: string,
    rosterId: number,
    week: number,
    state: NflState,
  ): Promise<void> {
    const requestId = ++this.requestId;
    this.loading.set(true);
    try {
      const season = String(state.season);
      const [entries, projections, players, defense] = await Promise.all([
        firstValueFrom(this.sleeper.getLeagueMatchups(leagueId, week)),
        firstValueFrom(this.sleeper.getWeeklyProjections(season, week)).catch(() => null),
        firstValueFrom(this.sleeper.getAllPlayers()).catch(
          (): Record<string, SleeperCatalogPlayer> => ({}),
        ),
        firstValueFrom(this.nflverse.defenseStats$).catch(() => null),
      ]);
      if (requestId !== this.requestId) return;

      const view = this.buildView(
        entries ?? [],
        rosterId,
        week,
        state,
        projections,
        players,
        defense && defense.currentSeason === Number(season) ? defense : null,
      );
      this.view.set(view);
      this.emptyReason.set(view ? null : "no-opponent");
    } catch {
      if (requestId !== this.requestId) return;
      this.view.set(null);
      this.emptyReason.set("error");
    } finally {
      if (requestId === this.requestId) this.loading.set(false);
    }
  }

  private buildView(
    entries: readonly SleeperMatchupEntry[],
    rosterId: number,
    week: number,
    state: NflState,
    projections: Record<string, SleeperWeeklyProjection> | null,
    players: Record<string, SleeperCatalogPlayer>,
    defense: NflDefenseStatsAsset | null,
  ): MatchupView | null {
    const pair = findOpponentEntry(entries, rosterId);
    if (!pair) return null;

    const league = this.appStore.selectedLeague();
    const scoring = toScoringSettings(league?.scoring_settings);
    const rosterPositions = league?.roster_positions ?? [];
    const phase = matchupPhase(
      week,
      clampWeek(state.display_week ?? state.week),
      state.season_type,
      entries,
    );

    const lines = (entry: SleeperMatchupEntry): (MatchupPlayerLine | null)[] =>
      alignStarters(rosterPositions, entry.starters).ids.map((id) => {
        if (!id) return null;
        const p = players[id];
        const team = p?.team ?? null;
        const projection = projectedPoints(projections?.[id], scoring, p?.position);
        return scoreMatchupPlayer(
          {
            playerId: id,
            fullName:
              p?.full_name?.trim() || buildFullName(p?.first_name ?? "", p?.last_name ?? "") || id,
            position: p?.position ?? "UNKNOWN",
            team,
            injuryStatus: p?.injury_status ?? null,
            onBye: !!team && (defense?.byeWeeks[team]?.includes(String(week)) ?? false),
            projection,
            actual: entry.players_points?.[id] ?? null,
          },
          phase,
        );
      });

    const myLines = lines(pair.mine);
    const theirLines = lines(pair.theirs);
    const { slots } = alignStarters(rosterPositions, null);
    const rows = pairSlots(slots, myLines, theirLines);
    const mine = this.team(pair.mine, sideTotals(myLines, phase, pair.mine.points));
    const theirs = this.team(pair.theirs, sideTotals(theirLines, phase, pair.theirs.points));

    return {
      week,
      phase,
      mine,
      theirs,
      winProbability: winProbability(
        mine.totals.mean,
        mine.totals.sd,
        theirs.totals.mean,
        theirs.totals.sd,
      ),
      rows,
      edges: edgeSummary(rows),
      hasProjections: !!projections,
    };
  }

  private team(entry: SleeperMatchupEntry, totals: MatchupSideTotals): MatchupTeam {
    const standing = this.standings().find((s) => s.rosterId === entry.roster_id);
    return {
      rosterId: entry.roster_id,
      name: standing?.ownerDisplayName ?? `Roster ${entry.roster_id}`,
      avatarUrl: standing?.ownerAvatar
        ? `https://sleepercdn.com/avatars/thumbs/${standing.ownerAvatar}`
        : null,
      totals,
    };
  }
}

function clampWeek(week: number): number {
  return Math.min(Math.max(Number(week) || 1, 1), START_SIT_MAX_WEEK);
}
