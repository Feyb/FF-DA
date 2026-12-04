import { DraftPlayerRow } from "../../core/models";
import { effGradeFromScore } from "../draft/draft-display.util";

/** Maximum number of players in a Compare selection (REQ-PC-03). */
export const COMPARE_MAX_PLAYERS = 4;
/** Minimum number of players needed to open the Compare view (REQ-PC-04). */
export const COMPARE_MIN_PLAYERS = 2;

/**
 * Frozen copy of one player's data taken when it is added to the Compare
 * selection. Every field except identity is optional because the Players page
 * only loads a subset of ranking sources while the Draft page loads all of them.
 */
export interface ComparePlayerSnapshot {
  playerId: string;
  fullName: string;
  position: string;
  team?: string | null;
  age?: number | null;
  byeWeek?: number | null;
  injuryStatus?: string | null;
  rookie?: boolean;
  ktcValue?: number | null;
  ktcRank?: number | null;
  ktcPositionalRank?: number | null;
  fantasyCalcValue?: number | null;
  fantasyCalcTrend30Day?: number | null;
  averageRank?: number | null;
  flockAveragePositionalRank?: number | null;
  flockRookieRank?: number | null;
  fpAdpRank?: number | null;
  adpMean?: number | null;
  sleeperRank?: number | null;
  overallTier?: number | null;
  positionalTier?: number | null;
  flockAverageTier?: number | null;
  flockAveragePositionalTier?: number | null;
  combinedTier?: number | null;
  combinedPositionalTier?: number | null;
  baseValue?: number | null;
  weightedCompositeScore?: number | null;
  /** EffScore z-composite (Draft page only). */
  effScore?: number | null;
  rookieScore?: number | null;
  schemeFit?: number | null;
  ras?: number | null;
  dominatorRating?: number | null;
  breakoutAge?: number | null;
}

/** Anything row-shaped that can be turned into a snapshot (PlayerRow, DraftPlayerRow…). */
export type CompareSourceRow = Pick<DraftPlayerRow, "playerId" | "fullName" | "position"> &
  Partial<DraftPlayerRow>;

const SNAPSHOT_KEYS: readonly (keyof ComparePlayerSnapshot)[] = [
  "team",
  "age",
  "byeWeek",
  "injuryStatus",
  "rookie",
  "ktcValue",
  "ktcRank",
  "ktcPositionalRank",
  "fantasyCalcValue",
  "fantasyCalcTrend30Day",
  "averageRank",
  "flockAveragePositionalRank",
  "flockRookieRank",
  "fpAdpRank",
  "adpMean",
  "sleeperRank",
  "overallTier",
  "positionalTier",
  "flockAverageTier",
  "flockAveragePositionalTier",
  "combinedTier",
  "combinedPositionalTier",
  "baseValue",
  "weightedCompositeScore",
  "rookieScore",
  "schemeFit",
  "ras",
  "dominatorRating",
  "breakoutAge",
];

/** Copies only the compare-relevant fields of a row (keeps persisted payload small). */
export function toCompareSnapshot(
  row: CompareSourceRow,
  extras: { effScore?: number | null } = {},
): ComparePlayerSnapshot {
  const snap: ComparePlayerSnapshot = {
    playerId: row.playerId,
    fullName: row.fullName,
    position: row.position,
  };
  const src = row as Record<string, unknown>;
  const out = snap as unknown as Record<string, unknown>;
  for (const key of SNAPSHOT_KEYS) {
    const v = src[key];
    if (v !== undefined) out[key] = v;
  }
  if (extras.effScore !== undefined) snap.effScore = extras.effScore;
  return snap;
}

/**
 * Merges fresher data into an existing snapshot. Non-null incoming values win;
 * null/undefined incoming values keep the existing value so that refreshing from
 * the Players page (fewer sources) doesn't erase Draft-page data.
 */
export function mergeSnapshot(
  existing: ComparePlayerSnapshot,
  incoming: ComparePlayerSnapshot,
): ComparePlayerSnapshot {
  const merged = { ...existing } as Record<string, unknown>;
  for (const [key, value] of Object.entries(incoming)) {
    if (value !== null && value !== undefined) merged[key] = value;
  }
  return merged as unknown as ComparePlayerSnapshot;
}

export interface SelectionToggleResult {
  next: ComparePlayerSnapshot[];
  /** Player removed because the selection was full (oldest first), if any. */
  dropped: ComparePlayerSnapshot | null;
}

/**
 * Toggles a player in the selection. Removing keeps order; adding appends and,
 * when the selection exceeds `max`, drops the oldest entry.
 */
export function toggleSelection(
  current: readonly ComparePlayerSnapshot[],
  player: ComparePlayerSnapshot,
  max = COMPARE_MAX_PLAYERS,
): SelectionToggleResult {
  if (current.some((p) => p.playerId === player.playerId)) {
    return { next: current.filter((p) => p.playerId !== player.playerId), dropped: null };
  }
  const appended = [...current, player];
  if (appended.length <= max) return { next: appended, dropped: null };
  const overflow = appended.length - max;
  return { next: appended.slice(overflow), dropped: appended[overflow - 1] ?? null };
}

/** Validates a persisted selection; drops malformed entries and caps at `max`. */
export function sanitizeSelection(
  raw: unknown,
  max = COMPARE_MAX_PLAYERS,
): ComparePlayerSnapshot[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: ComparePlayerSnapshot[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const e = entry as Partial<ComparePlayerSnapshot>;
    if (typeof e.playerId !== "string" || typeof e.fullName !== "string") continue;
    if (typeof e.position !== "string" || seen.has(e.playerId)) continue;
    seen.add(e.playerId);
    out.push(e as ComparePlayerSnapshot);
  }
  return out.slice(-max);
}

// ── Row building ───────────────────────────────────────────────────────────────

/** Which direction is "best" for a numeric row; null = no highlight. */
export type CompareBetter = "higher" | "lower" | null;

export type CompareRowGroup = "Profile" | "Values & ranks" | "Tiers" | "ADP" | "Scores" | "Trends";

export interface CompareContext {
  /** Sleeper 24h trending adds keyed by player id (top-100 only). */
  trendingAdds?: ReadonlyMap<string, number>;
}

interface CompareRowDef {
  key: string;
  label: string;
  group: CompareRowGroup;
  better: CompareBetter;
  /** Rows marked alwaysShow are rendered even when every value is missing. */
  alwaysShow?: boolean;
  value: (p: ComparePlayerSnapshot, ctx: CompareContext) => number | string | null | undefined;
  format?: (v: number | string, p: ComparePlayerSnapshot) => string;
}

export interface CompareCell {
  display: string;
  best: boolean;
}

export interface CompareRow {
  key: string;
  label: string;
  group: CompareRowGroup;
  cells: CompareCell[];
}

export const COMPARE_EMPTY = "—";

const fmtRank = (v: number | string): string => `#${fmtNum(v)}`;
const fmtTier = (v: number | string): string => `T${fmtNum(v)}`;
const fmtPosRank = (v: number | string, p: ComparePlayerSnapshot): string =>
  `${p.position}${fmtNum(v)}`;
const fmtSigned = (v: number | string): string =>
  typeof v === "number" && v > 0 ? `+${fmtNum(v)}` : fmtNum(v);

/** Rounds to at most one decimal and adds thousands separators. */
export function fmtNum(v: number | string): string {
  if (typeof v !== "number") return v;
  const rounded = Math.round(v * 10) / 10;
  return rounded.toLocaleString("en-US", { maximumFractionDigits: 1 });
}

const ROW_DEFS: readonly CompareRowDef[] = [
  // Profile
  {
    key: "position",
    label: "Position",
    group: "Profile",
    better: null,
    alwaysShow: true,
    value: (p) => p.position,
  },
  {
    key: "team",
    label: "Team",
    group: "Profile",
    better: null,
    alwaysShow: true,
    value: (p) => p.team ?? "FA",
  },
  {
    key: "age",
    label: "Age",
    group: "Profile",
    better: "lower",
    alwaysShow: true,
    value: (p) => p.age,
  },
  {
    key: "bye",
    label: "Bye week",
    group: "Profile",
    better: null,
    alwaysShow: true,
    value: (p) => p.byeWeek,
  },
  {
    key: "injury",
    label: "Injury",
    group: "Profile",
    better: null,
    alwaysShow: true,
    value: (p) => p.injuryStatus || "Healthy",
  },
  // Values & ranks
  {
    key: "ktcValue",
    label: "KTC value",
    group: "Values & ranks",
    better: "higher",
    value: (p) => p.ktcValue,
  },
  {
    key: "ktcRank",
    label: "KTC rank",
    group: "Values & ranks",
    better: "lower",
    value: (p) => p.ktcRank,
    format: fmtRank,
  },
  {
    key: "ktcPosRank",
    label: "KTC pos. rank",
    group: "Values & ranks",
    better: "lower",
    value: (p) => p.ktcPositionalRank,
    format: fmtPosRank,
  },
  {
    key: "fcValue",
    label: "FantasyCalc value",
    group: "Values & ranks",
    better: "higher",
    value: (p) => p.fantasyCalcValue,
  },
  {
    key: "flockRank",
    label: "Flock avg. rank",
    group: "Values & ranks",
    better: "lower",
    value: (p) => p.averageRank,
    format: fmtRank,
  },
  {
    key: "flockPosRank",
    label: "Flock pos. rank",
    group: "Values & ranks",
    better: "lower",
    value: (p) => p.flockAveragePositionalRank,
    format: fmtPosRank,
  },
  {
    key: "flockRookieRank",
    label: "Flock rookie rank",
    group: "Values & ranks",
    better: "lower",
    value: (p) => p.flockRookieRank,
    format: fmtRank,
  },
  {
    key: "sleeperRank",
    label: "Sleeper rank",
    group: "Values & ranks",
    better: "lower",
    value: (p) => p.sleeperRank,
    format: fmtRank,
  },
  {
    key: "baseValue",
    label: "Consensus value",
    group: "Values & ranks",
    better: "higher",
    value: (p) => p.baseValue,
  },
  // Tiers
  {
    key: "combinedTier",
    label: "Combined tier",
    group: "Tiers",
    better: "lower",
    value: (p) => p.combinedTier,
    format: fmtTier,
  },
  {
    key: "combinedPosTier",
    label: "Combined pos. tier",
    group: "Tiers",
    better: "lower",
    value: (p) => p.combinedPositionalTier,
    format: fmtTier,
  },
  {
    key: "ktcTier",
    label: "KTC tier",
    group: "Tiers",
    better: "lower",
    value: (p) => p.overallTier,
    format: fmtTier,
  },
  {
    key: "ktcPosTier",
    label: "KTC pos. tier",
    group: "Tiers",
    better: "lower",
    value: (p) => p.positionalTier,
    format: fmtTier,
  },
  {
    key: "flockTier",
    label: "Flock tier",
    group: "Tiers",
    better: "lower",
    value: (p) => p.flockAverageTier,
    format: fmtTier,
  },
  {
    key: "flockPosTier",
    label: "Flock pos. tier",
    group: "Tiers",
    better: "lower",
    value: (p) => p.flockAveragePositionalTier,
    format: fmtTier,
  },
  // ADP
  {
    key: "fpAdp",
    label: "FantasyPros ADP",
    group: "ADP",
    better: "lower",
    value: (p) => p.fpAdpRank,
    format: fmtRank,
  },
  { key: "ffcAdp", label: "FFC ADP", group: "ADP", better: "lower", value: (p) => p.adpMean },
  // Scores
  {
    key: "wcs",
    label: "WCS",
    group: "Scores",
    better: "higher",
    value: (p) => p.weightedCompositeScore,
  },
  {
    key: "eff",
    label: "Efficiency",
    group: "Scores",
    better: "higher",
    value: (p) => p.effScore,
    format: (v) => `${effGradeFromScore(v as number) ?? ""} (${fmtNum(v)})`,
  },
  {
    key: "rookieScore",
    label: "Rookie score",
    group: "Scores",
    better: "higher",
    value: (p) => p.rookieScore,
  },
  {
    key: "schemeFit",
    label: "Scheme fit",
    group: "Scores",
    better: "higher",
    value: (p) => p.schemeFit,
    format: fmtSigned,
  },
  { key: "ras", label: "RAS", group: "Scores", better: "higher", value: (p) => p.ras },
  {
    key: "dominator",
    label: "Dominator rating",
    group: "Scores",
    better: "higher",
    value: (p) => p.dominatorRating,
  },
  {
    key: "breakoutAge",
    label: "Breakout age",
    group: "Scores",
    better: "lower",
    value: (p) => p.breakoutAge,
  },
  // Trends
  {
    key: "trendingAdds",
    label: "Sleeper adds (24h)",
    group: "Trends",
    better: "higher",
    value: (p, ctx) => ctx.trendingAdds?.get(p.playerId),
  },
  {
    key: "fcTrend",
    label: "FantasyCalc 30d trend",
    group: "Trends",
    better: "higher",
    value: (p) => p.fantasyCalcTrend30Day,
    format: fmtSigned,
  },
];

/**
 * Indices of the best value(s) in a row. Returns an empty set when there is no
 * direction, fewer than two comparable values, or every value is equal.
 */
export function bestIndices(
  values: readonly (number | null)[],
  better: CompareBetter,
): Set<number> {
  const result = new Set<number>();
  if (!better) return result;
  const present = values.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  if (present.length < 2) return result;
  const target = better === "higher" ? Math.max(...present) : Math.min(...present);
  if (present.every((v) => v === target)) return result;
  values.forEach((v, i) => {
    if (v === target) result.add(i);
  });
  return result;
}

/** Builds the Compare table rows for the given players (one cell per player, same order). */
export function buildCompareRows(
  players: readonly ComparePlayerSnapshot[],
  ctx: CompareContext = {},
): CompareRow[] {
  const rows: CompareRow[] = [];
  for (const def of ROW_DEFS) {
    const raw = players.map((p) => {
      const v = def.value(p, ctx);
      return v === undefined || v === null || (typeof v === "number" && !Number.isFinite(v))
        ? null
        : v;
    });
    if (!def.alwaysShow && raw.every((v) => v === null)) continue;
    const best = bestIndices(
      raw.map((v) => (typeof v === "number" ? v : null)),
      def.better,
    );
    rows.push({
      key: def.key,
      label: def.label,
      group: def.group,
      cells: raw.map((v, i, all) => ({
        display: v === null ? COMPARE_EMPTY : def.format ? def.format(v, players[i]) : fmtNum(v),
        best: best.has(i) && all[i] !== null,
      })),
    });
  }
  return rows;
}
