import { Injectable, inject } from "@angular/core";
import { firstValueFrom, forkJoin, of } from "rxjs";
import { SleeperService } from "../adapters/sleeper/sleeper.service";
import { SleeperAdpList, SleeperAdpService } from "../adapters/sleeper/sleeper-adp.service";
import { KtcRatingService } from "../adapters/ktc/ktc-rating.service";
import { FlockRatingService } from "../adapters/flock/flock-rating.service";
import { FantasyProsList, FantasyProsService } from "../adapters/fantasypros/fantasypros.service";
import { FantasyCalcFormat, FantasyCalcService } from "../adapters/fantasycalc/fantasycalc.service";
import { FfcAdpFormat, FfcAdpService } from "../adapters/ffc/ffc-adp.service";
import {
  DraftPlayerRow,
  FantasyCalcPlayer,
  FantasyProsPlayer,
  FfcAdpPlayer,
  FlockPlayer,
  KtcPlayer,
  SleeperCatalogPlayer,
} from "../models";
import type { DraftMode } from "../../features/draft/config/mode-weights";
import { matchPlayers } from "../utils/player-match.util";
import { fullNameOf } from "../utils/player-name.util";
import { prospectId } from "../utils/prospect.util";
import { rookieYearOf } from "../utils/rookie-year.util";

type ActivePositions = readonly ("QB" | "RB" | "WR" | "TE")[];
const DEFAULT_ACTIVE_POSITIONS: ActivePositions = ["QB", "RB", "WR", "TE"];

export type RankingSource = "ktc" | "flock" | "flockRookie" | "fpAdp" | "fc" | "ffc" | "sleeperAdp";

const ALL_SOURCES: readonly RankingSource[] = [
  "ktc",
  "flock",
  "flockRookie",
  "fpAdp",
  "fc",
  "ffc",
  "sleeperAdp",
];

export interface LeagueFormat {
  isSuperflex: boolean;
  mode: DraftMode;
  receptionPoints?: number;
}

export interface BuildPlayerRowsInput {
  format: LeagueFormat;
  season: number;
  sources?: readonly RankingSource[];
  /** For a page that shows FP Rank beside dynasty values. The default is the mode of the format. */
  fpRankMode?: DraftMode;
  positions?: ActivePositions;
  /**
   * The rookies are the class of this draft year, with the prospects Sleeper does not list yet.
   * The default is the class of the season, without prospects.
   */
  rookieClass?: number;
}

interface PlayerSources {
  ktc?: KtcPlayer;
  flock?: FlockPlayer;
  flockRookie?: FlockPlayer;
  fpAdp?: FantasyProsPlayer;
  fc?: FantasyCalcPlayer;
  ffc?: FfcAdpPlayer;
  sleeperAdp?: number;
}

interface CatalogEntry {
  playerId: string;
  fullName: string;
  position: string;
  team: string | null;
  source: SleeperCatalogPlayer;
}

type UnrankedRow = Omit<DraftPlayerRow, "sleeperRank" | "adpDelta">;

@Injectable({ providedIn: "root" })
export class PlayerNormalizationService {
  private readonly sleeperService = inject(SleeperService);
  private readonly ktcService = inject(KtcRatingService);
  private readonly flockService = inject(FlockRatingService);
  private readonly fantasyProsService = inject(FantasyProsService);
  private readonly fcService = inject(FantasyCalcService);
  private readonly ffcService = inject(FfcAdpService);
  private readonly sleeperAdpService = inject(SleeperAdpService);

  /** Sleeper marks injured reserve as "Inactive" too, so only the team tells it from a career's end. */
  isActivePlayer(source: SleeperCatalogPlayer): boolean {
    if (source.active === false) return false;
    const status = source.status?.toLowerCase().trim();
    return !status || status === "active" || !!source.team;
  }

  async buildPlayerRows(input: BuildPlayerRowsInput): Promise<DraftPlayerRow[]> {
    const { format, season } = input;
    const sources = input.sources ?? ALL_SOURCES;
    const positions = input.positions ?? DEFAULT_ACTIVE_POSITIONS;
    const wants = (s: RankingSource): boolean => sources.includes(s);

    const fcFormat = pickFcFormat(format);
    const ffcFormat = pickFfcFormat(format);
    const sleeperAdpList = pickSleeperAdpList(format);

    const [
      playersById,
      ktcPlayers,
      flockPlayers,
      flockRookies,
      fantasyProsPlayers,
      fcPlayers,
      ffcPlayers,
      sleeperAdp,
    ] = await firstValueFrom(
      forkJoin([
        this.sleeperService.getAllPlayers(),
        wants("ktc") ? this.ktcService.fetchPlayers(format.isSuperflex) : of([] as KtcPlayer[]),
        wants("flock")
          ? this.flockService.fetchPlayers(format.isSuperflex)
          : of([] as FlockPlayer[]),
        wants("flockRookie")
          ? this.flockService.fetchRookies(format.isSuperflex)
          : of([] as FlockPlayer[]),
        wants("fpAdp")
          ? this.fantasyProsService.getRankings(
              pickFantasyProsList({ ...format, mode: input.fpRankMode ?? format.mode }),
            )
          : of([] as FantasyProsPlayer[]),
        wants("fc") ? this.fcService.getValues(fcFormat) : of([] as FantasyCalcPlayer[]),
        wants("ffc") && ffcFormat ? this.ffcService.getAdp(ffcFormat) : of([] as FfcAdpPlayer[]),
        wants("sleeperAdp") && sleeperAdpList
          ? this.sleeperAdpService.getAdp(season, sleeperAdpList)
          : of(new Map<string, number>()),
      ]),
    );

    const positionSet = new Set<string>(positions);
    const listed = Object.entries(playersById)
      .filter(([, source]) => this.isActivePlayer(source))
      .filter(([, source]) => positionSet.has(source.position ?? ""))
      .map(([playerId, source]) => ({
        playerId,
        fullName: fullNameOf(source),
        position: source.position ?? "",
        team: source.team ?? null,
        source,
      }))
      .filter((p) => p.fullName.length > 0);
    const rookieClass = input.rookieClass ?? season;
    const catalog =
      input.rookieClass === undefined
        ? listed
        : [
            ...listed,
            ...missingProspects(
              listed,
              flockRookies.filter(
                (p) => p.draftYear === rookieClass && positionSet.has(p.position),
              ),
              rookieClass,
            ),
          ];

    // Flock's playerId looks like a Sleeper ID but is a different number for newer players, so
    // it is joined by name.
    const ktc = matchPlayers(catalog, ktcPlayers);
    const flock = matchPlayers(catalog, flockPlayers);
    const flockRookie = matchPlayers(catalog, flockRookies);
    const fpAdp = matchPlayers(catalog, fantasyProsPlayers, (p) => p.sleeperId);
    const fc = matchPlayers(catalog, fcPlayers, (p) => p.sleeperId);
    const ffc = matchPlayers(catalog, ffcPlayers);

    // KTC marks the rookies of the season, but does not name the class.
    const isRookie = (source: SleeperCatalogPlayer, ktcPlayer: KtcPlayer | undefined): boolean =>
      (rookieClass === season ? ktcPlayer?.rookie : undefined) ??
      rookieYearOf(source) === rookieClass;

    return this.rankRows(
      catalog
        .map(({ playerId, fullName, source }) =>
          this.normalizePlayer(playerId, fullName, source, isRookie, {
            ktc: ktc.get(playerId),
            flock: flock.get(playerId),
            flockRookie: flockRookie.get(playerId),
            fpAdp: fpAdp.get(playerId),
            fc: fc.get(playerId),
            ffc: ffc.get(playerId),
            sleeperAdp: sleeperAdp.get(playerId),
          }),
        )
        .filter((row) => row.team !== null || row.rookie),
    );
  }

  private normalizePlayer(
    playerId: string,
    fullName: string,
    source: SleeperCatalogPlayer,
    isRookie: (source: SleeperCatalogPlayer, ktc: KtcPlayer | undefined) => boolean,
    sources: PlayerSources,
  ): UnrankedRow {
    const position = (source.position ?? "") as DraftPlayerRow["position"];
    const {
      ktc: ktcPlayer,
      flock: flockPlayer,
      flockRookie: flockRookiePlayer,
      fpAdp: fpAdpPlayer,
      fc: fcPlayer,
      ffc: ffcPlayer,
      sleeperAdp,
    } = sources;

    const ktcOverallTier = ktcPlayer?.overallTier ?? null;
    const ktcPositionalTier = ktcPlayer?.positionalTier ?? null;
    const ktcPositionalRank = ktcPlayer?.positionalRank ?? null;
    const flockTier = flockPlayer?.averageTier ?? null;
    const flockPositionalTier = flockPlayer?.averagePositionalTier ?? null;
    const flockPositionalRank = flockPlayer?.averagePositionalRank ?? null;
    const flockAverageRank = flockPlayer?.averageRank ?? null;
    const fpAdpRank = fpAdpPlayer?.rank ?? null;

    // Prospects are missing from Flock's veteran rankings, so their rookie tier stands in.
    const flockRookieTierVal = flockRookiePlayer?.averageTier ?? null;
    const effectiveFlockTier = flockTier ?? flockRookieTierVal;
    const combinedTier =
      ktcOverallTier !== null || effectiveFlockTier !== null
        ? (ktcOverallTier ?? 0) + (effectiveFlockTier ?? 0)
        : null;

    const flockRookiePositionalTierVal = flockRookiePlayer?.averagePositionalTier ?? null;
    const effectiveFlockPositionalTier = flockPositionalTier ?? flockRookiePositionalTierVal;
    const combinedPositionalTier =
      ktcPositionalTier !== null || effectiveFlockPositionalTier !== null
        ? (ktcPositionalTier ?? 0) + (effectiveFlockPositionalTier ?? 0)
        : null;

    // Flock's average rank stands in for Sleeper ADP.
    const adpRank = flockAverageRank;

    let valueGap: number | null = null;
    if (ktcOverallTier !== null && flockTier !== null) {
      valueGap = Math.abs(ktcOverallTier - flockTier);
    }

    return {
      playerId,
      fullName,
      position,
      team: source.team ?? null,
      age: source.age ?? null,
      yearsExp: source.years_exp ?? null,
      rookie: isRookie(source, ktcPlayer),
      ktcValue: ktcPlayer?.value ?? null,
      ktcRank: ktcPlayer?.rank ?? null,
      ktcPositionalRank,
      overallTier: ktcOverallTier,
      positionalTier: ktcPositionalTier,
      flockAverageTier: flockTier,
      flockAveragePositionalTier: flockPositionalTier,
      flockAveragePositionalRank: flockPositionalRank,
      averageRank: flockAverageRank,
      flockRookieRank: flockRookiePlayer?.averageRank ?? null,
      flockRookieTier: flockRookiePlayer?.averageTier ?? null,
      combinedTier,
      combinedPositionalTier,
      adpRank,
      valueGap,
      fpAdpRank,
      fpDetails: fpAdpPlayer
        ? {
            best: fpAdpPlayer.best,
            worst: fpAdpPlayer.worst,
            spread: fpAdpPlayer.spread,
            date: fpAdpPlayer.date,
          }
        : null,
      fantasyCalcValue: fcPlayer?.value ?? null,
      fantasyCalcTrend30Day: fcPlayer?.trend30Day ?? null,
      adpMean: ffcPlayer?.adp ?? null,
      adpStd: ffcPlayer?.stdev ?? null,
      sleeperAdp: sleeperAdp ?? null,
      byeWeek: ffcPlayer?.bye ?? null,
      baseValue: null,
      baseValueDivergence: null,
      pAvailAtNext: null,
      waitingBonus: null,
      rankingTier: null,
      weightedCompositeScore: null,
      injuryStatus: source.injury_status ?? null,
      rookieScore: null,
      schemeFit: null,
      dominatorRating: null,
      breakoutAge: null,
      ras: null,
    };
  }

  private rankRows(rawRows: UnrankedRow[]): DraftPlayerRow[] {
    const sorted = [...rawRows].sort(
      (a, b) => (a.ktcRank ?? Number.MAX_SAFE_INTEGER) - (b.ktcRank ?? Number.MAX_SAFE_INTEGER),
    );
    const rankMap = new Map(sorted.map((row, i) => [row.playerId, i + 1]));

    return rawRows.map((row) => {
      const sleeperRank = rankMap.get(row.playerId) ?? Number.MAX_SAFE_INTEGER;

      // The Flock rank is left out of the expert average; otherwise it would be on both sides of
      // the comparison.
      let adpDelta: number | null = null;
      if (row.adpRank !== null) {
        const expertRanks: number[] = [sleeperRank];
        if (row.ktcRank !== null) expertRanks.push(row.ktcRank);
        const expertAvg = expertRanks.reduce((s, v) => s + v, 0) / expertRanks.length;
        adpDelta = Math.round((row.adpRank - expertAvg) * 10) / 10;
      }

      return { ...row, sleeperRank, adpDelta };
    });
  }
}

/** A veteran can share the name of a prospect, so only players who may be of the class are compared. */
function missingProspects(
  listed: readonly CatalogEntry[],
  prospects: readonly FlockPlayer[],
  rookieClass: number,
): CatalogEntry[] {
  const newcomers = listed.filter(({ source }) => {
    const year = rookieYearOf(source);
    return year === rookieClass || (year === null && !source.years_exp);
  });
  const found = new Set(matchPlayers(newcomers, prospects).values());
  return prospects
    .filter((prospect) => !found.has(prospect))
    .map(({ playerName, position }) => ({
      playerId: prospectId(playerName, position),
      fullName: playerName,
      position,
      team: null,
      source: {
        full_name: playerName,
        position,
        team: null,
        years_exp: 0,
        metadata: { rookie_year: String(rookieClass) },
      } as SleeperCatalogPlayer,
    }));
}

// FantasyCalc has no rookie-only feed; its dynasty values include the rookies.
function pickFcFormat({ isSuperflex, mode }: LeagueFormat): FantasyCalcFormat {
  const qbs = isSuperflex ? "superflex" : "1qb";
  return mode === "redraft" ? `${qbs}-redraft` : `${qbs}-dynasty`;
}

function pickFantasyProsList({ isSuperflex, mode }: LeagueFormat): FantasyProsList {
  if (mode !== "startup") return mode;
  return isSuperflex ? "superflex" : "1qb";
}

const scoringOf = ({ receptionPoints = 0.5 }: LeagueFormat): "ppr" | "half_ppr" | "std" =>
  receptionPoints >= 0.75 ? "ppr" : receptionPoints >= 0.25 ? "half_ppr" : "std";

/** Null for rookie drafts: Sleeper's rookie list is empty, and its dynasty lists mix in veterans. */
export function pickSleeperAdpList(format: LeagueFormat): SleeperAdpList | null {
  if (format.mode === "rookie") return null;
  const scoring = format.isSuperflex ? "2qb" : scoringOf(format);
  return format.mode === "redraft" ? `adp_${scoring}` : `adp_dynasty_${scoring}`;
}

/** Null when no ADP list exists for the format; the draft page then uses the ranking order. */
function pickFfcFormat(format: LeagueFormat): FfcAdpFormat | null {
  if (format.mode !== "redraft") return null;
  if (format.isSuperflex) return "superflex";
  const scoring = scoringOf(format);
  return scoring === "ppr" ? "ppr" : scoring === "half_ppr" ? "half-ppr" : "standard";
}
