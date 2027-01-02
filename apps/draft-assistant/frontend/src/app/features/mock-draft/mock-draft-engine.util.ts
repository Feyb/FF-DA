import type { DraftPlayerRow, League } from "../../core/models";
import { draftRounds } from "../../core/utils/pick-ownership.util";
import { nflSeason, rookieClass } from "../../core/utils/season.util";
import type { DraftMode } from "../draft/config/mode-weights";
import { roundForPick } from "../draft/utils/pick-order.util";
import { modeForLeague } from "../draft/utils/draft-format.util";

export type MockFormat = "1qb" | "sf";
export type MockSpeed = "instant" | "fast" | "normal";
export type MockPosition = "QB" | "RB" | "WR" | "TE";

export interface MockDraftSettings {
  teams: number;
  userSlot: number | null;
  rounds: number;
  format: MockFormat;
  mode: DraftMode;
  speed: MockSpeed;
  /** Has no effect without a selected league. */
  likeLeagueMates: boolean;
  /** The draft year of the players in a rookie mock. */
  rookieClass: number;
  /** Only in a startup mock, see `canIncludeProspects()`. */
  includeProspects: boolean;
}

/** What the mock takes from a league. */
export type MockLeagueShape = Partial<
  Pick<League, "settings" | "total_rosters" | "roster_positions">
>;

export interface MockPick {
  pickNo: number;
  round: number;
  slot: number;
  playerId: string;
  isUser: boolean;
}

export const MOCK_MIN_TEAMS = 4;
export const MOCK_MAX_TEAMS = 16;
export const MOCK_MIN_ROUNDS = 1;
export const MOCK_MAX_ROUNDS = 40;
export const MOCK_DEFAULT_TEAMS = 12;
export const MOCK_DEFAULT_ROUNDS = 15;
export const SPEED_DELAY_MS: Record<MockSpeed, number> = { instant: 0, fast: 120, normal: 600 };

const VALID_MODES: DraftMode[] = ["startup", "rookie", "redraft"];
const VALID_SPEEDS: MockSpeed[] = ["instant", "fast", "normal"];

/** The class of the next rookie draft: from September the coming one, before that the current one. */
export const defaultRookieClass = (): number => nflSeason() + 1;

/** The class of a year ago, or from May to August the one that Flock may already rank. */
export const rookieClassOptions = (): number[] => [rookieClass(), rookieClass() - 1];

/** From May to August the class has its real place in every ranking. */
export const canIncludeProspects = (): boolean => rookieClass() === defaultRookieClass();

export function modeForMock(league: MockLeagueShape | null): DraftMode {
  if (!league) return "startup";
  const settings = league.settings ?? {};
  // A running dynasty league has had its startup, so its next draft is for rookies.
  return Number(settings["type"]) === 2 ? "rookie" : modeForLeague({ settings });
}

export function roundsForMock(mode: DraftMode, league: MockLeagueShape | null): number {
  if (mode === "rookie") return draftRounds({ settings: league?.settings ?? {} });
  return (league?.roster_positions ?? []).filter((s) => s !== "IR").length || MOCK_DEFAULT_ROUNDS;
}

/** Simulating the same pick again after an undo must give the same result. */
export function mixSeed(seed: number, n: number): number {
  let h = (seed ^ Math.imul(n + 1, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === "number" && Number.isFinite(value) ? Math.round(value) : fallback;
  return Math.max(min, Math.min(max, n));
}

export function normalizeSettings(
  partial: Partial<MockDraftSettings> | null | undefined,
  defaults: MockDraftSettings,
): MockDraftSettings {
  const p = partial ?? {};
  const teams = clampInt(p.teams, MOCK_MIN_TEAMS, MOCK_MAX_TEAMS, defaults.teams);
  const userSlot =
    p.userSlot === null
      ? null
      : p.userSlot === undefined
        ? defaults.userSlot === null
          ? null
          : clampInt(defaults.userSlot, 1, teams, 1)
        : clampInt(p.userSlot, 1, teams, 1);
  return {
    teams,
    userSlot,
    rounds: clampInt(p.rounds, MOCK_MIN_ROUNDS, MOCK_MAX_ROUNDS, defaults.rounds),
    format: p.format === "1qb" || p.format === "sf" ? p.format : defaults.format,
    mode: VALID_MODES.includes(p.mode as DraftMode) ? (p.mode as DraftMode) : defaults.mode,
    speed: VALID_SPEEDS.includes(p.speed as MockSpeed) ? (p.speed as MockSpeed) : defaults.speed,
    likeLeagueMates:
      typeof p.likeLeagueMates === "boolean" ? p.likeLeagueMates : defaults.likeLeagueMates,
    rookieClass: p.rookieClass ?? defaults.rookieClass,
    includeProspects: p.includeProspects ?? defaults.includeProspects,
  };
}

export function defaultSettingsFromLeague(league: MockLeagueShape | null): MockDraftSettings {
  const mode = modeForMock(league);
  return {
    teams: clampInt(league?.total_rosters, MOCK_MIN_TEAMS, MOCK_MAX_TEAMS, MOCK_DEFAULT_TEAMS),
    userSlot: null,
    rounds: clampInt(
      roundsForMock(mode, league),
      MOCK_MIN_ROUNDS,
      MOCK_MAX_ROUNDS,
      MOCK_DEFAULT_ROUNDS,
    ),
    format: league?.roster_positions?.includes("SUPER_FLEX") ? "sf" : "1qb",
    mode,
    speed: "fast",
    likeLeagueMates: true,
    rookieClass: defaultRookieClass(),
    includeProspects: false,
  };
}

export function isSnakeMode(mode: DraftMode): boolean {
  return mode !== "rookie";
}

export function slotForPick(pickNo: number, teams: number, snake: boolean): number {
  const round = roundForPick(pickNo, teams);
  const pickInRound = ((pickNo - 1) % teams) + 1;
  return snake && round % 2 === 0 ? teams - pickInRound + 1 : pickInRound;
}

export function nextPickForSlot(
  fromPickNo: number,
  slot: number,
  teams: number,
  snake: boolean,
  totalPicks: number,
): number | null {
  for (let n = Math.max(1, fromPickNo); n <= totalPicks; n++) {
    if (slotForPick(n, teams, snake) === slot) return n;
  }
  return null;
}

export function marketKey(
  row: DraftPlayerRow,
  mode: DraftMode,
  redraftRank: number | null = null,
): number | null {
  const chain =
    mode === "rookie"
      ? [row.flockRookieRank, row.fpAdpRank, row.ktcRank, row.averageRank]
      : mode === "redraft"
        ? // KTC and Flock are dynasty rankings and do not count here.
          [row.adpMean, redraftRank]
        : [row.fpAdpRank, row.ktcRank, row.averageRank, row.adpMean];
  for (const v of chain) {
    if (v !== null && v !== undefined && Number.isFinite(v)) return v;
  }
  return null;
}

const last = (value: number | null): number => value ?? Number.MAX_SAFE_INTEGER;

/** Players without Sleeper ADP come after all others; without any Sleeper ADP the key decides. */
export function buildMarketPool(
  rows: readonly DraftPlayerRow[],
  mode: DraftMode,
): DraftPlayerRow[] {
  const redraftRank = new Map(
    rows
      .filter((r) => r.fantasyCalcValue !== null)
      .sort((a, b) => b.fantasyCalcValue! - a.fantasyCalcValue!)
      .map((r, i) => [r.playerId, i + 1]),
  );
  return rows
    .filter((r) => mode !== "rookie" || r.rookie)
    .map((r) => ({ row: r, key: marketKey(r, mode, redraftRank.get(r.playerId) ?? null) }))
    .filter(({ row, key }) => row.sleeperAdp !== null || key !== null)
    .sort(
      (a, b) =>
        last(a.row.sleeperAdp) - last(b.row.sleeperAdp) ||
        last(a.key) - last(b.key) ||
        a.row.sleeperRank - b.row.sleeperRank,
    )
    .map((x) => x.row);
}

export function starterTemplate(format: MockFormat, leagueRosterPositions?: string[]): string[] {
  const league = (leagueRosterPositions ?? []).filter((s) => s !== "BN" && s !== "IR");
  const leagueIsSf = league.includes("SUPER_FLEX");
  if (league.length > 0 && leagueIsSf === (format === "sf")) return league;
  const base = ["QB", "RB", "RB", "WR", "WR", "WR", "TE", "FLEX", "FLEX"];
  return format === "sf" ? [...base, "SUPER_FLEX"] : base;
}

export function undoLastUserPick(picks: readonly MockPick[]): MockPick[] {
  for (let i = picks.length - 1; i >= 0; i--) {
    if (picks[i].isUser) return picks.slice(0, i);
  }
  return [...picks];
}
