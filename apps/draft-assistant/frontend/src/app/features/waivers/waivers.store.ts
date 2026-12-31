import { computed, effect, inject } from "@angular/core";
import { receptionPoints } from "../draft/utils/draft-format.util";
import {
  patchState,
  signalStore,
  withComputed,
  withHooks,
  withMethods,
  withState,
} from "@ngrx/signals";
import { catchError, firstValueFrom, of } from "rxjs";
import { FantasyCalcService } from "../../core/adapters/fantasycalc/fantasycalc.service";
import { SleeperService } from "../../core/adapters/sleeper/sleeper.service";
import { FantasyCalcPlayer, LeagueRoster } from "../../core/models";
import { ConsensusAggregatorService } from "../../core/services/consensus-aggregator.service";
import { PlayerNormalizationService } from "../../core/services/player-normalization.service";
import { StorageService } from "../../core/services/storage.service";
import { AppStore } from "../../core/state/app.store";
import { toErrorMessage } from "../../core/utils/error.util";
import { togglePositionFilter } from "../../core/utils/position-filter.util";
import {
  buildConsensusInputs,
  buildWaiverSuggestions,
  DropSuggestion,
  fillLineup,
  filterFreeAgents,
  FreeAgentFilters,
  FreeAgentInput,
  isWaiverPosition,
  resolveWaiverBudget,
  rosteredPlayerIds,
  suggestDrop,
  ValuedPlayer,
  valueModeForLeague,
  WAIVER_POSITIONS,
  WAIVER_SOURCE_WEIGHTS,
  WaiverBudget,
  WaiverPosition,
  WaiverSuggestion,
  WaiverValueMode,
  weakestStarterByPosition,
} from "./waivers.util";

const STORAGE_KEY_FILTERS = "draftAssistant.waiverFilters";
/** Number of suggestions rendered after filtering (REQ-WW-02). */
export const WAIVER_DISPLAY_LIMIT = 50;

interface WaiversState extends FreeAgentFilters {
  loading: boolean;
  error: string | null;
  valueMode: WaiverValueMode;
  hasUserRoster: boolean;
  suggestions: WaiverSuggestion[];
  drop: DropSuggestion | null;
  dropName: string | null;
  budget: WaiverBudget | null;
  weakest: Record<WaiverPosition, number | null> | null;
}

const DEFAULT_FILTERS: FreeAgentFilters = {
  positions: [...WAIVER_POSITIONS],
  rookiesOnly: false,
  hideInjured: false,
};

export const WaiversStore = signalStore(
  withState<WaiversState>({
    loading: false,
    error: null,
    valueMode: "redraft",
    hasUserRoster: false,
    suggestions: [],
    drop: null,
    dropName: null,
    budget: null,
    weakest: null,
    ...DEFAULT_FILTERS,
  }),
  withComputed((store) => ({
    displayed: computed(() =>
      filterFreeAgents(store.suggestions(), {
        positions: store.positions(),
        rookiesOnly: store.rookiesOnly(),
        hideInjured: store.hideInjured(),
      }).slice(0, WAIVER_DISPLAY_LIMIT),
    ),
  })),
  withMethods(
    (
      store,
      appStore = inject(AppStore),
      sleeper = inject(SleeperService),
      playerNorm = inject(PlayerNormalizationService),
      fcService = inject(FantasyCalcService),
      aggregator = inject(ConsensusAggregatorService),
      storage = inject(StorageService),
    ) => {
      const persistFilters = (): void => {
        storage.setItem(STORAGE_KEY_FILTERS, {
          positions: store.positions(),
          rookiesOnly: store.rookiesOnly(),
          hideInjured: store.hideInjured(),
        });
      };

      const load = async (): Promise<void> => {
        const league = appStore.selectedLeague();
        if (!league) {
          patchState(store, { loading: false, error: null, suggestions: [] });
          return;
        }
        patchState(store, { loading: true, error: null });

        try {
          const rosterPositions = league.roster_positions ?? [];
          const isSuperflex = rosterPositions.includes("SUPER_FLEX");
          const valueMode = valueModeForLeague(league.settings);

          const [rosters, rows, trending, fcDynasty] = await Promise.all([
            firstValueFrom(sleeper.getLeagueRosters(league.league_id)),
            playerNorm.buildPlayerRows({
              // "redraft" also for dynasty leagues: only that ADP list has this season's bye weeks.
              format: {
                isSuperflex,
                mode: "redraft",
                receptionPoints: receptionPoints(null, league),
              },
              season: Number(league.season),
              // "fc" = FantasyCalc redraft; "ffc" also supplies bye weeks.
              sources: valueMode === "dynasty" ? ["ktc", "flock", "ffc"] : ["fc", "ffc"],
            }),
            firstValueFrom(sleeper.getTrendingPlayers("add", 100).pipe(catchError(() => of([])))),
            valueMode === "dynasty"
              ? firstValueFrom(
                  fcService
                    .getValues(isSuperflex ? "superflex-dynasty" : "1qb-dynasty")
                    .pipe(catchError(() => of([] as FantasyCalcPlayer[]))),
                )
              : Promise.resolve([] as FantasyCalcPlayer[]),
          ]);

          const fcDynastyById = new Map<string, number>();
          for (const fc of fcDynasty) if (fc.sleeperId) fcDynastyById.set(fc.sleeperId, fc.value);

          const consensus = aggregator.aggregate(
            buildConsensusInputs(rows, valueMode, fcDynastyById),
            { weights: WAIVER_SOURCE_WEIGHTS[valueMode] },
          );
          const valueOf = (id: string): number => consensus.get(id)?.baseValue ?? 0;

          const rostered = rosteredPlayerIds(rosters);
          const freeAgents: FreeAgentInput[] = rows
            .filter(
              (r) => r.team !== null && !rostered.has(r.playerId) && isWaiverPosition(r.position),
            )
            .map((r) => ({
              playerId: r.playerId,
              fullName: r.fullName,
              position: r.position,
              team: r.team,
              age: r.age,
              rookie: r.rookie,
              injuryStatus: r.injuryStatus,
              byeWeek: r.byeWeek,
              value: valueOf(r.playerId),
            }));

          const userId = appStore.user()?.user_id ?? null;
          const myRoster: LeagueRoster | null =
            (userId && rosters.find((r) => r.owner_id === userId)) || null;

          let drop: DropSuggestion | null = null;
          let dropName: string | null = null;
          let budget: WaiverBudget | null = null;
          let weakest: Record<WaiverPosition, number | null> | null = null;
          if (myRoster) {
            const rowById = new Map(rows.map((r) => [r.playerId, r]));
            const excluded = new Set([...(myRoster.reserve ?? []), ...(myRoster.taxi ?? [])]);
            const active: ValuedPlayer[] = [...new Set(myRoster.players ?? [])]
              .filter((id) => !excluded.has(id))
              .map((id) => ({
                playerId: id,
                // Non-skill players (K/DEF) are absent from rows → position "OTHER".
                position: rowById.get(id)?.position ?? "OTHER",
                value: valueOf(id),
              }));
            weakest = weakestStarterByPosition(
              fillLineup(
                rosterPositions,
                active.filter((pl) => isWaiverPosition(pl.position)),
              ),
            );
            drop = suggestDrop(rosterPositions, active);
            dropName =
              drop.kind === "drop" ? (rowById.get(drop.player.playerId)?.fullName ?? null) : null;
            budget = resolveWaiverBudget(league.settings, myRoster.settings);
          }

          const trendingAdds = new Map(trending.map((t) => [t.player_id, t.count]));
          const suggestions = buildWaiverSuggestions({
            freeAgents,
            trendingAdds,
            weakest,
            drop,
            budget,
          });

          patchState(store, {
            loading: false,
            valueMode,
            hasUserRoster: !!myRoster,
            suggestions,
            drop,
            dropName,
            budget,
            weakest,
          });
        } catch (error: unknown) {
          patchState(store, {
            loading: false,
            error: toErrorMessage(error, "Failed to load waiver wire data."),
          });
        }
      };

      return {
        load,
        retry(): void {
          void load();
        },
        restoreFilters(): void {
          const saved = storage.getItem<Partial<FreeAgentFilters>>(STORAGE_KEY_FILTERS);
          if (!saved) return;
          const positions = (saved.positions ?? []).filter(isWaiverPosition);
          patchState(store, {
            positions: positions.length > 0 ? positions : [...WAIVER_POSITIONS],
            rookiesOnly: saved.rookiesOnly === true,
            hideInjured: saved.hideInjured === true,
          });
        },
        togglePosition(position: WaiverPosition): void {
          patchState(store, {
            positions: togglePositionFilter([...store.positions()], position),
          });
          persistFilters();
        },
        setRookiesOnly(rookiesOnly: boolean): void {
          patchState(store, { rookiesOnly });
          persistFilters();
        },
        setHideInjured(hideInjured: boolean): void {
          patchState(store, { hideInjured });
          persistFilters();
        },
      };
    },
  ),
  withHooks((store, appStore = inject(AppStore)) => {
    let previousLeagueId: string | null | undefined;
    return {
      onInit(): void {
        store.restoreFilters();
        effect(() => {
          const leagueId = appStore.selectedLeague()?.league_id ?? null;
          if (leagueId === previousLeagueId) return;
          previousLeagueId = leagueId;
          void store.load();
        });
      },
    };
  }),
);
