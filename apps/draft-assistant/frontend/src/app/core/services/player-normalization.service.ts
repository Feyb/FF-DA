import { Injectable, inject } from "@angular/core";
import { firstValueFrom, forkJoin, of } from "rxjs";
import { SleeperService } from "../adapters/sleeper/sleeper.service";
import { KtcRatingService } from "../adapters/ktc/ktc-rating.service";
import { FlockRatingService } from "../adapters/flock/flock-rating.service";
import { FantasyProsAdpService } from "../adapters/fantasypros/fantasypros-adp.service";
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
import { buildFullName } from "../utils/player-name.util";

type ActivePositions = readonly ("QB" | "RB" | "WR" | "TE")[];
const DEFAULT_ACTIVE_POSITIONS: ActivePositions = ["QB", "RB", "WR", "TE"];

/**
 * Identifies which external ranking source should be fetched and merged into
 * the normalised `DraftPlayerRow`.
 */
export type RankingSource = "ktc" | "flock" | "flockRookie" | "fpAdp" | "fc" | "ffc";

const ALL_SOURCES: readonly RankingSource[] = ["ktc", "flock", "flockRookie", "fpAdp", "fc", "ffc"];

/** The league shape that decides which list of each source is loaded (REQ-SRC-01). */
export interface LeagueFormat {
  isSuperflex: boolean;
  mode: DraftMode;
  /** Points per reception, for the redraft ADP list. Default: Half PPR. */
  receptionPoints?: number;
}

export interface BuildPlayerRowsInput {
  format: LeagueFormat;
  season: number;
  /** Defaults to all sources. Pass a subset to skip fetches the caller does not need. */
  sources?: readonly RankingSource[];
  /** Defaults to QB/RB/WR/TE. */
  positions?: ActivePositions;
}

/** The source entries that belong to one player. */
interface PlayerSources {
  ktc?: KtcPlayer;
  flock?: FlockPlayer;
  flockRookie?: FlockPlayer;
  fpAdp?: FantasyProsPlayer;
  fc?: FantasyCalcPlayer;
  ffc?: FfcAdpPlayer;
}

type UnrankedRow = Omit<DraftPlayerRow, "sleeperRank" | "adpDelta">;

function fullNameOf(source: SleeperCatalogPlayer): string {
  return source.full_name?.trim() || buildFullName(source.first_name ?? "", source.last_name ?? "");
}

/**
 * Owns the pipeline that turns the Sleeper player catalog into a
 * `DraftPlayerRow[]`. Internally fetches every ranking adapter required by the
 * caller's `SourceSet`, joins them to the catalog, normalises each player,
 * and computes `sleeperRank` plus `adpDelta`.
 *
 * Callers pass a `LeagueFormat` and the `RankingSource`s they care about; they
 * never see adapter Maps.
 */
@Injectable({ providedIn: "root" })
export class PlayerNormalizationService {
  private readonly sleeperService = inject(SleeperService);
  private readonly ktcService = inject(KtcRatingService);
  private readonly flockService = inject(FlockRatingService);
  private readonly fpAdpService = inject(FantasyProsAdpService);
  private readonly fcService = inject(FantasyCalcService);
  private readonly ffcService = inject(FfcAdpService);

  isActivePlayer(source: SleeperCatalogPlayer): boolean {
    if (source.active === false) return false;
    const status = source.status?.toLowerCase().trim();
    if (!status) return true;
    return status === "active";
  }

  async buildPlayerRows(input: BuildPlayerRowsInput): Promise<DraftPlayerRow[]> {
    const { format, season } = input;
    const sources = input.sources ?? ALL_SOURCES;
    const positions = input.positions ?? DEFAULT_ACTIVE_POSITIONS;
    const wants = (s: RankingSource): boolean => sources.includes(s);

    const fcFormat = pickFcFormat(format);
    const ffcFormat = pickFfcFormat(format);

    const [
      playersById,
      ktcPlayers,
      flockPlayers,
      flockRookies,
      fpAdpPlayers,
      fcPlayers,
      ffcPlayers,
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
          ? format.isSuperflex
            ? this.fpAdpService.getSuperflexADPRankings()
            : this.fpAdpService.get1QBADPRankings()
          : of([] as FantasyProsPlayer[]),
        wants("fc") ? this.fcService.getValues(fcFormat) : of([] as FantasyCalcPlayer[]),
        wants("ffc") && ffcFormat ? this.ffcService.getAdp(ffcFormat) : of([] as FfcAdpPlayer[]),
      ]),
    );

    const positionSet = new Set<string>(positions);
    const catalog = Object.entries(playersById)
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

    // Flock's playerId looks like a Sleeper ID but is a different number for newer
    // players, so only FantasyCalc is joined by ID (REQ-MATCH-01).
    const ktc = matchPlayers(catalog, ktcPlayers);
    const flock = matchPlayers(catalog, flockPlayers);
    const flockRookie = matchPlayers(catalog, flockRookies);
    const fpAdp = matchPlayers(catalog, fpAdpPlayers);
    const fc = matchPlayers(catalog, fcPlayers, (p) => p.sleeperId);
    const ffc = matchPlayers(catalog, ffcPlayers);

    return this.rankRows(
      catalog
        .map(({ playerId, fullName, source }) =>
          this.normalizePlayer(playerId, fullName, source, season, {
            ktc: ktc.get(playerId),
            flock: flock.get(playerId),
            flockRookie: flockRookie.get(playerId),
            fpAdp: fpAdp.get(playerId),
            fc: fc.get(playerId),
            ffc: ffc.get(playerId),
          }),
        )
        .filter((row) => row.team !== null || row.rookie),
    );
  }

  private normalizePlayer(
    playerId: string,
    fullName: string,
    source: SleeperCatalogPlayer,
    currentSeason: number,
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
    } = sources;

    const ktcOverallTier = ktcPlayer?.overallTier ?? null;
    const ktcPositionalTier = ktcPlayer?.positionalTier ?? null;
    const ktcPositionalRank = ktcPlayer?.positionalRank ?? null;
    const flockTier = flockPlayer?.averageTier ?? null;
    const flockPositionalTier = flockPlayer?.averagePositionalTier ?? null;
    const flockPositionalRank = flockPlayer?.averagePositionalRank ?? null;
    const flockAverageRank = flockPlayer?.averageRank ?? null;
    const fpAdpRank = fpAdpPlayer?.adpRank ?? null;

    // SRS §3.1: combinedTier = sum of all available source tiers (lower = better).
    // For prospects absent from veteran Flock rankings, fall back to rookie Flock tier.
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

    // ADP: use flockAverageRank as proxy for Sleeper ADP (REQ-DS-05 / REQ-ADP-01).
    const adpRank = flockAverageRank;

    // valueGap = |ktcOverallTier – flockAverageTier| (REQ-VG-01).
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
      rookie: ktcPlayer?.rookie ?? source.rookie_year === currentSeason,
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
      fantasyCalcValue: fcPlayer?.value ?? null,
      fantasyCalcTrend30Day: fcPlayer?.trend30Day ?? null,
      adpMean: ffcPlayer?.adp ?? null,
      adpStd: ffcPlayer?.stdev ?? null,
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
      landingVacatedTargetPct: null,
    };
  }

  /** Assigns `sleeperRank` via KTC rank, then `adpDelta` (REQ-ADP-02). */
  private rankRows(rawRows: UnrankedRow[]): DraftPlayerRow[] {
    const sorted = [...rawRows].sort(
      (a, b) => (a.ktcRank ?? Number.MAX_SAFE_INTEGER) - (b.ktcRank ?? Number.MAX_SAFE_INTEGER),
    );
    const rankMap = new Map(sorted.map((row, i) => [row.playerId, i + 1]));

    return rawRows.map((row) => {
      const sleeperRank = rankMap.get(row.playerId) ?? Number.MAX_SAFE_INTEGER;

      // REQ-ADP-02: adpDelta = adpRank (flockAverageRank) minus average expert consensus (sleeperRank + ktcRank) / 2.
      // flockAverageRank is intentionally excluded from the denominator to avoid including
      // the ADP reference value on both sides of the comparison (circular logic).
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

// FantasyCalc has no rookie-only feed; its dynasty values include the rookies.
function pickFcFormat({ isSuperflex, mode }: LeagueFormat): FantasyCalcFormat {
  const qbs = isSuperflex ? "superflex" : "1qb";
  return mode === "redraft" ? `${qbs}-redraft` : `${qbs}-dynasty`;
}

/** Null when no ADP list exists for the format; the draft page then uses the ranking order. */
function pickFfcFormat(format: LeagueFormat): FfcAdpFormat | null {
  if (format.mode === "redraft") {
    if (format.isSuperflex) return "superflex";
    const rec = format.receptionPoints ?? 0.5;
    return rec >= 0.75 ? "ppr" : rec >= 0.25 ? "half-ppr" : "standard";
  }
  // The dynasty and rookie lists are 1QB lists and would place quarterbacks far too late.
  if (format.isSuperflex) return null;
  return format.mode === "rookie" ? "rookie" : "dynasty";
}
