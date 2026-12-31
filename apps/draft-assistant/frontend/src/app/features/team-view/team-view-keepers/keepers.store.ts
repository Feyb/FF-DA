import { computed, effect, inject } from "@angular/core";
import { receptionPoints } from "../../draft/utils/draft-format.util";
import {
  patchState,
  signalStore,
  withComputed,
  withHooks,
  withMethods,
  withState,
} from "@ngrx/signals";
import { catchError, firstValueFrom, of } from "rxjs";
import { FantasyCalcService } from "../../../core/adapters/fantasycalc/fantasycalc.service";
import { SleeperService } from "../../../core/adapters/sleeper/sleeper.service";
import { FantasyCalcPlayer, League, SleeperDraft, SleeperDraftPick } from "../../../core/models";
import { ConsensusAggregatorService } from "../../../core/services/consensus-aggregator.service";
import { PlayerNormalizationService } from "../../../core/services/player-normalization.service";
import { StorageService } from "../../../core/services/storage.service";
import { AppStore } from "../../../core/state/app.store";
import { toErrorMessage } from "../../../core/utils/error.util";
import {
  buildConsensusInputs,
  valueModeForLeague,
  WAIVER_SOURCE_WEIGHTS,
  WaiverValueMode,
} from "../../waivers/waivers.util";
import {
  buildPickValueCurve,
  DEFAULT_KEEPER_RULES,
  draftedRoundsByPlayer,
  evaluateKeepers,
  KeeperCandidate,
  KeeperEvaluation,
  KeeperRules,
  resolveDraftRounds,
  resolveMaxKeepers,
  rosterPlayerIds,
  sanitizeKeeperRules,
  selectCompletedDraft,
  totalRecommendedSurplus,
} from "./keeper-value.util";

const storageKey = (leagueId: string): string => `draftAssistant.keepers.${leagueId}`;

export interface KeeperRosterInfo {
  rosterId: number;
  ownerId: string | null;
  ownerName: string;
}

export interface KeeperTeamResult extends KeeperRosterInfo {
  rows: KeeperEvaluation[];
  recommended: KeeperEvaluation[];
  totalSurplus: number;
}

interface KeepersState {
  loading: boolean;
  error: string | null;
  leagueId: string | null;
  valueMode: WaiverValueMode;
  /** Season of the draft that sets keeper costs (null = none found → all undrafted). */
  costDraftSeason: string | null;
  totalRounds: number;
  teams: number;
  rules: KeeperRules;
  rosters: KeeperRosterInfo[];
  candidatesByRoster: Record<number, KeeperCandidate[]>;
  draftedRounds: Map<string, number>;
  curve: number[];
}

const initialState = (): KeepersState => ({
  loading: false,
  error: null,
  leagueId: null,
  valueMode: "dynasty",
  costDraftSeason: null,
  totalRounds: 15,
  teams: 12,
  rules: { ...DEFAULT_KEEPER_RULES, overrides: {} },
  rosters: [],
  candidatesByRoster: {},
  draftedRounds: new Map(),
  curve: [],
});

export const KeepersStore = signalStore(
  withState<KeepersState>(initialState()),
  withComputed((store, appStore = inject(AppStore)) => {
    const maxKeepers = computed(() =>
      resolveMaxKeepers(appStore.selectedLeague()?.settings, store.rules().maxKeepers),
    );
    const leagueMaxKeepers = computed(() =>
      resolveMaxKeepers(appStore.selectedLeague()?.settings, null),
    );
    const teamResults = computed<KeeperTeamResult[]>(() => {
      const ctx = {
        draftedRounds: store.draftedRounds(),
        rules: store.rules(),
        totalRounds: store.totalRounds(),
        teams: store.teams(),
        curve: store.curve(),
        maxKeepers: maxKeepers(),
      };
      const byRoster = store.candidatesByRoster();
      return store.rosters().map((roster) => {
        const rows = evaluateKeepers(byRoster[roster.rosterId] ?? [], ctx);
        return {
          ...roster,
          rows,
          recommended: rows.filter((r) => r.recommended),
          totalSurplus: totalRecommendedSurplus(rows),
        };
      });
    });
    return { maxKeepers, leagueMaxKeepers, teamResults };
  }),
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
      let requestId = 0;

      const persistRules = (): void => {
        const leagueId = store.leagueId();
        if (leagueId) storage.setItem(storageKey(leagueId), store.rules());
      };

      const completedDraftOf = async (leagueId: string): Promise<SleeperDraft | null> => {
        const drafts = await firstValueFrom(
          sleeper.getLeagueDrafts(leagueId).pipe(catchError(() => of([] as SleeperDraft[]))),
        );
        return selectCompletedDraft(drafts ?? []);
      };

      /**
       * REQ-KP-03: this league's completed draft (in-season / after the draft), else last
       * season's via `previous_league_id` (renewed league before its draft).
       */
      const findCostDraft = async (league: League): Promise<SleeperDraft | null> => {
        const own = await completedDraftOf(league.league_id);
        if (own) return own;
        let previousId = league.previous_league_id;
        if (previousId === undefined) {
          // Older persisted league objects lack the field — re-read the league.
          const fresh = await firstValueFrom(
            sleeper.getLeagueById(league.league_id).pipe(catchError(() => of(null))),
          );
          previousId = fresh?.previous_league_id ?? null;
        }
        return previousId && previousId !== "0" ? completedDraftOf(previousId) : null;
      };

      const load = async (): Promise<void> => {
        const league = appStore.selectedLeague();
        const id = ++requestId;
        if (!league) {
          patchState(store, initialState());
          return;
        }
        patchState(store, {
          loading: true,
          error: null,
          leagueId: league.league_id,
          rules: sanitizeKeeperRules(storage.getItem(storageKey(league.league_id))),
        });

        try {
          const isSuperflex = (league.roster_positions ?? []).includes("SUPER_FLEX");
          const valueMode = valueModeForLeague(league.settings);
          const [rosters, users, rows, fcDynasty, costDraft] = await Promise.all([
            firstValueFrom(sleeper.getLeagueRosters(league.league_id)),
            firstValueFrom(sleeper.getLeagueUsers(league.league_id).pipe(catchError(() => of([])))),
            playerNorm.buildPlayerRows({
              format: {
                isSuperflex,
                mode: "redraft",
                receptionPoints: receptionPoints(null, league),
              },
              season: Number(league.season),
              sources: valueMode === "dynasty" ? ["ktc", "flock"] : ["fc", "ffc"],
            }),
            valueMode === "dynasty"
              ? firstValueFrom(
                  fcService
                    .getValues(isSuperflex ? "superflex-dynasty" : "1qb-dynasty")
                    .pipe(catchError(() => of([] as FantasyCalcPlayer[]))),
                )
              : Promise.resolve([] as FantasyCalcPlayer[]),
            findCostDraft(league),
          ]);
          const picks = costDraft
            ? await firstValueFrom(
                sleeper
                  .getDraftPicks(costDraft.draft_id)
                  .pipe(catchError(() => of([] as SleeperDraftPick[]))),
              )
            : [];
          if (id !== requestId) return;

          const fcDynastyById = new Map<string, number>();
          for (const fc of fcDynasty) if (fc.sleeperId) fcDynastyById.set(fc.sleeperId, fc.value);
          const consensus = aggregator.aggregate(
            buildConsensusInputs(rows, valueMode, fcDynastyById),
            { weights: WAIVER_SOURCE_WEIGHTS[valueMode] },
          );
          const valueOf = (pid: string): number => consensus.get(pid)?.baseValue ?? 0;
          const rowById = new Map(rows.map((r) => [r.playerId, r]));

          const usersById = new Map(users.map((u) => [u.user_id, u]));
          const rosterInfos: KeeperRosterInfo[] = [...rosters]
            .sort((a, b) => a.roster_id - b.roster_id)
            .map((r) => ({
              rosterId: r.roster_id,
              ownerId: r.owner_id,
              ownerName:
                (r.owner_id ? usersById.get(r.owner_id)?.display_name : undefined) ??
                `Roster ${r.roster_id}`,
            }));

          // REQ-KP-08: QB/RB/WR/TE on the roster (players ∪ IR ∪ taxi); K/DEF have no consensus value.
          const candidatesByRoster: Record<number, KeeperCandidate[]> = {};
          for (const roster of rosters) {
            candidatesByRoster[roster.roster_id] = rosterPlayerIds(roster)
              .map((pid) => rowById.get(pid))
              .filter((r) => r !== undefined)
              .map((r) => ({
                playerId: r.playerId,
                fullName: r.fullName,
                position: r.position,
                team: r.team,
                value: valueOf(r.playerId),
              }));
          }

          patchState(store, {
            loading: false,
            valueMode,
            costDraftSeason: costDraft ? (costDraft.season ?? "?") : null,
            totalRounds: resolveDraftRounds(costDraft, league.roster_positions),
            teams: Math.max(1, league.total_rosters || rosters.length || 12),
            rosters: rosterInfos,
            candidatesByRoster,
            draftedRounds: draftedRoundsByPlayer(picks),
            curve: buildPickValueCurve(rows.map((r) => valueOf(r.playerId))),
          });
        } catch (error: unknown) {
          if (id !== requestId) return;
          patchState(store, {
            loading: false,
            error: toErrorMessage(error, "Failed to load keeper data."),
          });
        }
      };

      const updateRules = (patch: Partial<KeeperRules>): void => {
        patchState(store, { rules: { ...store.rules(), ...patch } });
        persistRules();
      };

      return {
        load,
        retry(): void {
          void load();
        },
        setMaxKeepers(value: number | null): void {
          updateRules({ maxKeepers: value });
        },
        setRoundsEarlier(value: number): void {
          updateRules({ roundsEarlier: Math.max(0, Math.round(value) || 0) });
        },
        setUndraftedRound(value: number | null): void {
          updateRules({ undraftedRound: value });
        },
        /** Manual cost round for one player; null clears the override (REQ-KP-05). */
        setOverride(playerId: string, round: number | null): void {
          const overrides = { ...store.rules().overrides };
          if (round === null) delete overrides[playerId];
          else overrides[playerId] = Math.round(round);
          updateRules({ overrides });
        },
        resetRules(): void {
          updateRules({ ...DEFAULT_KEEPER_RULES, overrides: {} });
        },
      };
    },
  ),
  withHooks((store, appStore = inject(AppStore)) => ({
    onInit(): void {
      let previousLeagueId: string | null | undefined;
      effect(() => {
        const leagueId = appStore.selectedLeague()?.league_id ?? null;
        if (leagueId === previousLeagueId) return;
        previousLeagueId = leagueId;
        void store.load();
      });
    },
  })),
);
