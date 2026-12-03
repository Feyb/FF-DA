import { effect, inject } from "@angular/core";
import { patchState, signalStore, withHooks, withMethods, withState } from "@ngrx/signals";
import { firstValueFrom } from "rxjs";
import { KtcRatingService } from "../../core/adapters/ktc/ktc-rating.service";
import { NflverseService } from "../../core/adapters/nflverse/nflverse.service";
import { SleeperService } from "../../core/adapters/sleeper/sleeper.service";
import {
  DraftPlayerRow,
  DraftPick,
  KtcPlayer,
  LeagueRoster,
  LeagueStandingEntry,
  LeagueUser,
  LineupSuggestion,
  PlayerMatchup,
  SleeperCatalogPlayer,
  TeamViewPlayer,
  TeamViewRating,
  TeamViewRosterOption,
  TeamViewRosterSections,
  TeamViewStarterSlot,
} from "../../core/models";
import { LineupSuggestionService } from "../../core/services/lineup-suggestion.service";
import { PlayerNormalizationService } from "../../core/services/player-normalization.service";
import { AppStore } from "../../core/state/app.store";
import { toErrorMessage } from "../../core/utils/error.util";
import { toMapById } from "../../core/utils/array-mapping.util";
import { buildFullName } from "../../core/utils/player-name.util";

interface TeamViewState {
  loading: boolean;
  error: string | null;
  selectedLeagueId: string | null;
  availableRosters: TeamViewRosterOption[];
  selectedRosterId: number | null;
  sections: TeamViewRosterSections;
  rating: TeamViewRating | null;
  ratingWarning: string | null;
  leagueStandings: LeagueStandingEntry[];
  currentWeek: number | null;
  matchupsByPlayerId: Map<string, PlayerMatchup>;
  lineupSuggestions: LineupSuggestion[];
}

const emptySections = (): TeamViewRosterSections => ({
  starters: [],
  starterSlots: [],
  bench: [],
  taxi: [],
  ir: [],
  futurePicks: [],
});

export const TeamViewStore = signalStore(
  withState<TeamViewState>({
    loading: false,
    error: null,
    selectedLeagueId: null,
    availableRosters: [],
    selectedRosterId: null,
    sections: emptySections(),
    rating: null,
    ratingWarning: null,
    leagueStandings: [],
    currentWeek: null,
    matchupsByPlayerId: new Map(),
    lineupSuggestions: [],
  }),
  withMethods(
    (
      store,
      appStore = inject(AppStore),
      sleeperService = inject(SleeperService),
      ratingService = inject(KtcRatingService),
      nflverseService = inject(NflverseService),
      lineupSuggestionService = inject(LineupSuggestionService),
      playerNormalizationService = inject(PlayerNormalizationService),
    ) => {
      let rostersCache: LeagueRoster[] = [];
      let usersByIdCache: Record<string, LeagueUser> = {};
      let playersByIdCache: Record<string, SleeperCatalogPlayer> = {};
      let seasonCache = "";
      let ktcLookupCache: Map<string, KtcPlayer> = new Map();
      let normalizedPlayersByIdCache: Record<string, DraftPlayerRow> = {};

      const sortByValueDesc = (players: TeamViewPlayer[]): TeamViewPlayer[] =>
        [...players].sort((a, b) => {
          const aRank = a.ktcRank ?? Number.MAX_SAFE_INTEGER;
          const bRank = b.ktcRank ?? Number.MAX_SAFE_INTEGER;
          return aRank - bRank;
        });

      const buildRosterOptions = (
        rosters: LeagueRoster[],
        usersById: Record<string, LeagueUser>,
      ): TeamViewRosterOption[] =>
        rosters
          .map((roster) => {
            const owner = roster.owner_id ? usersById[roster.owner_id] : undefined;
            const ownerDisplayName = owner?.display_name ?? `Roster ${roster.roster_id}`;
            return {
              rosterId: roster.roster_id,
              ownerId: roster.owner_id,
              ownerDisplayName,
            };
          })
          .sort((a, b) => a.rosterId - b.rosterId);

      const toPlayer = (
        playerId: string,
        sleeperPlayer: SleeperCatalogPlayer | undefined,
      ): TeamViewPlayer => {
        const firstName = sleeperPlayer?.first_name ?? "";
        const lastName = sleeperPlayer?.last_name ?? "";
        const fullName =
          sleeperPlayer?.full_name?.trim() || buildFullName(firstName, lastName) || playerId;
        const position = sleeperPlayer?.position ?? "UNKNOWN";
        const age = sleeperPlayer?.age ?? null;
        const yearsExp = sleeperPlayer?.years_exp ?? null;
        const injuryStatus = sleeperPlayer?.injury_status ?? null;
        const normalizedPlayer = normalizedPlayersByIdCache[playerId];

        return {
          playerId,
          fullName,
          firstName,
          lastName,
          position,
          team: sleeperPlayer?.team ?? null,
          age,
          college: sleeperPlayer?.college ?? null,
          rookie: normalizedPlayer?.rookie ?? false,
          rookieYear: sleeperPlayer?.rookie_year ?? null,
          yearsExp,
          injuryStatus,
          ktcValue: normalizedPlayer?.ktcValue ?? null,
          ktcRank: normalizedPlayer?.ktcRank ?? null,
          ktcPositionalRank: normalizedPlayer?.ktcPositionalRank ?? null,
          ktcOverallTier: normalizedPlayer?.overallTier ?? null,
          ktcPositionalTier: normalizedPlayer?.positionalTier ?? null,
          sleeperRank: normalizedPlayer?.sleeperRank ?? null,
          flockAverageTier: normalizedPlayer?.flockAverageTier ?? null,
          flockAveragePositionalTier: normalizedPlayer?.flockAveragePositionalTier ?? null,
          flockAveragePositionalRank: normalizedPlayer?.flockAveragePositionalRank ?? null,
          averageRank: normalizedPlayer?.averageRank ?? null,
          combinedTier: normalizedPlayer?.combinedTier ?? null,
          combinedPositionalTier: normalizedPlayer?.combinedPositionalTier ?? null,
          adpRank: normalizedPlayer?.adpRank ?? null,
          adpDelta: normalizedPlayer?.adpDelta ?? null,
          valueGap: normalizedPlayer?.valueGap ?? null,
          fpAdpRank: normalizedPlayer?.fpAdpRank ?? null,
        };
      };

      const sortFuturePicks = (picks: DraftPick[]): DraftPick[] =>
        [...picks].sort((a, b) => {
          const seasonDelta = Number(a.season) - Number(b.season);
          if (seasonDelta !== 0) {
            return seasonDelta;
          }
          return a.round - b.round;
        });

      const settingNumber = (roster: LeagueRoster, key: string): number => {
        const raw = roster.settings?.[key];
        const value = typeof raw === "number" ? raw : Number(raw ?? 0);
        return Number.isFinite(value) ? value : 0;
      };

      const computeLeagueStandings = (): LeagueStandingEntry[] => {
        const entries = rostersCache.map((roster) => {
          const uniquePlayerIds = [...new Set(roster.players ?? [])];
          const players = uniquePlayerIds.map((id) => toPlayer(id, playersByIdCache[id]));
          const rating = ratingService.computeTeamRating(players, ktcLookupCache);
          const owner = roster.owner_id ? usersByIdCache[roster.owner_id] : undefined;
          return {
            rosterId: roster.roster_id,
            ownerDisplayName: owner?.display_name ?? `Roster ${roster.roster_id}`,
            ownerAvatar: owner?.avatar ?? null,
            wins: settingNumber(roster, "wins"),
            losses: settingNumber(roster, "losses"),
            ties: settingNumber(roster, "ties"),
            pointsFor: settingNumber(roster, "fpts") + settingNumber(roster, "fpts_decimal") / 100,
            combinedScore: rating.combinedScore,
            positionScores: rating.positionScores,
            rank: 0,
          };
        });
        return entries
          .sort((a, b) => b.combinedScore - a.combinedScore)
          .map((entry, i) => ({ ...entry, rank: i + 1 }));
      };

      const applyRosterSelection = (rosterId: number): TeamViewRosterSections | null => {
        const selectedRoster = rostersCache.find((roster) => roster.roster_id === rosterId);
        if (!selectedRoster) {
          patchState(store, {
            error: "Selected roster is no longer available.",
            sections: emptySections(),
            rating: null,
            ratingWarning: null,
            selectedRosterId: null,
            loading: false,
          });
          return null;
        }

        const isRealPlayerId = (id: string): boolean => !!id && id !== "0";
        const starterIds = (selectedRoster.starters ?? []).filter(isRealPlayerId);
        const starterSet = new Set(starterIds);
        const reserveSet = new Set(selectedRoster.reserve ?? []);
        const taxiSet = new Set(selectedRoster.taxi ?? []);
        const allPlayerIds = selectedRoster.players ?? [];

        const starters = sortByValueDesc(
          Array.from(starterSet).map((playerId) => toPlayer(playerId, playersByIdCache[playerId])),
        );

        // Lineup slots in league order (Sleeper: roster.starters aligns with non-BN roster_positions).
        const lineupSlots = (appStore.selectedLeague()?.roster_positions ?? []).filter(
          (slot) => slot !== "BN" && slot !== "IR" && slot !== "TAXI",
        );
        const rawStarters = selectedRoster.starters ?? [];
        const starterById = new Map(starters.map((p) => [p.playerId, p]));
        const slotCount = Math.max(lineupSlots.length, rawStarters.length);
        const starterSlots: TeamViewStarterSlot[] = Array.from({ length: slotCount }, (_, i) => {
          const id = rawStarters[i];
          const player = id && isRealPlayerId(id) ? (starterById.get(id) ?? null) : null;
          return { slot: lineupSlots[i] ?? player?.position ?? "—", player };
        });

        const taxi = sortByValueDesc(
          Array.from(taxiSet)
            .filter((playerId) => !starterSet.has(playerId))
            .map((playerId) => toPlayer(playerId, playersByIdCache[playerId])),
        );

        const ir = sortByValueDesc(
          Array.from(reserveSet).map((playerId) => toPlayer(playerId, playersByIdCache[playerId])),
        );

        const bench = sortByValueDesc(
          allPlayerIds
            .filter(
              (playerId) =>
                !starterSet.has(playerId) && !reserveSet.has(playerId) && !taxiSet.has(playerId),
            )
            .map((playerId) => toPlayer(playerId, playersByIdCache[playerId])),
        );

        const numericSeason = Number(seasonCache);
        const futurePicks = sortFuturePicks(
          (selectedRoster.picks ?? []).filter((pick) => Number(pick.season) >= numericSeason),
        );

        const allTeamPlayers = [...starters, ...bench, ...taxi, ...ir];
        const rating = ratingService.computeTeamRating(allTeamPlayers, ktcLookupCache);

        const sections: TeamViewRosterSections = {
          starters,
          starterSlots,
          bench,
          taxi,
          ir,
          futurePicks,
        };

        patchState(store, {
          sections,
          selectedRosterId: rosterId,
          rating,
          ratingWarning: rating.ktcUnavailable
            ? "KTC values are currently unavailable. Showing Sleeper-only fallback scoring."
            : null,
          loading: false,
          error: null,
        });

        return sections;
      };

      const resetForNoLeague = (): void => {
        rostersCache = [];
        usersByIdCache = {};
        playersByIdCache = {};
        seasonCache = "";
        ktcLookupCache = new Map();
        normalizedPlayersByIdCache = {};
        patchState(store, {
          loading: false,
          error: null,
          selectedLeagueId: null,
          availableRosters: [],
          selectedRosterId: null,
          sections: emptySections(),
          rating: null,
          ratingWarning: null,
          leagueStandings: [],
          currentWeek: null,
          matchupsByPlayerId: new Map(),
          lineupSuggestions: [],
        });
      };

      const loadMatchupData = async (sections: TeamViewRosterSections): Promise<void> => {
        try {
          const nflState = await firstValueFrom(sleeperService.getNflState());
          if (nflState.season_type !== "regular") return;
          const week = nflState.display_week ?? nflState.week;

          const [defenseStats, rawProjections] = await Promise.all([
            firstValueFrom(nflverseService.defenseStats$).catch(() => null),
            firstValueFrom(sleeperService.getWeeklyProjections(nflState.season, week)).catch(
              () => null,
            ),
          ]);

          const allPlayers = [...sections.starters, ...sections.bench];

          // Never show matchups from a stale data file (e.g. last season's schedule/ranks).
          const freshDefense =
            defenseStats && defenseStats.currentSeason === Number(nflState.season)
              ? defenseStats
              : null;
          const matchupsByPlayerId = freshDefense
            ? lineupSuggestionService.buildMatchupMap(allPlayers, week, freshDefense)
            : new Map();

          const ptsKey = projectionKey(appStore.selectedLeague()?.scoring_settings);
          let projections: Map<string, number> | null = null;
          if (rawProjections) {
            projections = new Map();
            for (const p of allPlayers) {
              const v = rawProjections[p.playerId]?.[ptsKey];
              if (typeof v === "number") projections.set(p.playerId, v);
            }
          }

          const lineupSuggestions = lineupSuggestionService.buildSuggestions(
            sections.starters,
            sections.bench,
            matchupsByPlayerId,
            projections,
          );

          patchState(store, { currentWeek: week, matchupsByPlayerId, lineupSuggestions });
        } catch {
          // Matchup data is supplementary — never surface errors to the user
        }
      };

      const loadForLeague = async (leagueId: string, season: string): Promise<void> => {
        patchState(store, {
          loading: true,
          error: null,
          selectedLeagueId: leagueId,
          selectedRosterId: null,
          sections: emptySections(),
          rating: null,
          ratingWarning: null,
        });

        try {
          const isSuperflex = (appStore.selectedLeague()?.roster_positions ?? []).includes(
            "SUPER_FLEX",
          );
          const [rosters, users, playersById, ktcPlayers, normalizedPlayers] = await Promise.all([
            firstValueFrom(sleeperService.getLeagueRosters(leagueId)),
            firstValueFrom(sleeperService.getLeagueUsers(leagueId)),
            firstValueFrom(sleeperService.getAllPlayers()),
            firstValueFrom(ratingService.fetchPlayers(isSuperflex)),
            playerNormalizationService.buildPlayerRows({
              format: { isSuperflex, isRookie: false },
              season: Number(season),
              sources: ["ktc", "flock", "fpAdp"],
            }),
          ]);

          rostersCache = rosters;
          usersByIdCache = toMapById(users, "user_id");
          playersByIdCache = playersById;
          ktcLookupCache = ratingService.buildNameLookup(ktcPlayers);
          seasonCache = season;

          normalizedPlayersByIdCache = Object.fromEntries(
            normalizedPlayers.map((player) => [player.playerId, player]),
          ) as Record<string, DraftPlayerRow>;

          const availableRosters = buildRosterOptions(rostersCache, usersByIdCache);
          const leagueStandings = computeLeagueStandings();
          patchState(store, { availableRosters, leagueStandings });

          const currentUser = appStore.user();
          if (!currentUser) {
            patchState(store, { loading: false });
            return;
          }

          const matchedRoster = rostersCache.find(
            (roster) => roster.owner_id === currentUser.user_id,
          );

          if (!matchedRoster) {
            patchState(store, {
              loading: false,
              error: "No roster matched the selected user. Please select a roster manually.",
            });
            return;
          }

          const sections = applyRosterSelection(matchedRoster.roster_id);
          if (sections) {
            void loadMatchupData(sections);
          }
        } catch (error: unknown) {
          patchState(store, {
            loading: false,
            error: toErrorMessage(error, "Failed to load team view data from Sleeper."),
          });
        }
      };

      const runLoadForSelectedLeague = async (): Promise<void> => {
        const selectedLeague = appStore.selectedLeague();
        if (!selectedLeague) {
          resetForNoLeague();
          return;
        }

        await loadForLeague(selectedLeague.league_id, selectedLeague.season);
      };

      return {
        async loadForSelectedLeague(): Promise<void> {
          await runLoadForSelectedLeague();
        },

        selectRoster(rosterId: number): void {
          patchState(store, { loading: true, error: null });
          const sections = applyRosterSelection(rosterId);
          if (sections) {
            void loadMatchupData(sections);
          }
        },

        retry(): void {
          void runLoadForSelectedLeague();
        },
      };
    },
  ),
  withHooks((store, appStore = inject(AppStore)) => {
    let previousLeagueId: string | null = null;
    const storeWithMethods = store as typeof store & {
      loadForSelectedLeague: () => Promise<void>;
    };

    return {
      onInit(): void {
        effect(() => {
          const leagueId = appStore.selectedLeague()?.league_id ?? null;
          if (leagueId === previousLeagueId) {
            return;
          }

          previousLeagueId = leagueId;
          void storeWithMethods.loadForSelectedLeague();
        });
      },
    };
  }),
);

/** Sleeper projection field matching the league's reception scoring. */
function projectionKey(
  scoring: Record<string, unknown> | undefined,
): "pts_ppr" | "pts_half_ppr" | "pts_std" {
  const rec = Number(scoring?.["rec"] ?? 0.5);
  if (rec >= 1) return "pts_ppr";
  if (rec <= 0) return "pts_std";
  return "pts_half_ppr";
}
