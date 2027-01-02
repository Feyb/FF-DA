import type { DraftPlayerRow, FantasyCalcPlayer } from "../../core/models";
import { buildPickValueTable, resolvePickValue } from "../../core/services/trade-value.service";
import type { PickTier } from "../../core/utils/pick-name.util";

/** The middle of each third of a round in the 12-team leagues that FantasyCalc values. */
const TIER_MIDDLES: [PickTier, number][] = [
  ["Early", 2.5],
  ["Mid", 6.5],
  ["Late", 10.5],
];
const FC_TEAMS = 12;
const ROUNDS = 5;

/** The value of the nth pick of a rookie draft, or null when FantasyCalc has no picks of the class. */
function pickValueCurve(
  entries: readonly FantasyCalcPlayer[],
  rookieClass: number,
): ((pickNo: number) => number) | null {
  const table = buildPickValueTable(entries);
  const points = Array.from({ length: ROUNDS }, (_, r) =>
    TIER_MIDDLES.map(([tier, middle]) => ({
      pickNo: r * FC_TEAMS + middle,
      value: resolvePickValue(table, String(rookieClass), r + 1, tier),
    })),
  )
    .flat()
    .filter((point) => point.value > 0);
  if (points.length === 0) return null;
  return (pickNo) => {
    const next = points.findIndex((point) => point.pickNo >= pickNo);
    if (next === 0) return points[0].value;
    if (next < 0) return points[points.length - 1].value;
    const [a, b] = [points[next - 1], points[next]];
    const share = (pickNo - a.pickNo) / (b.pickNo - a.pickNo);
    return a.value * (b.value / a.value) ** share;
  };
}

/** Lists in which a prospect takes the place that his value has among the veterans. */
const LISTS = [
  "sleeperAdp",
  "ktcRank",
  "averageRank",
  "flockAverageTier",
  "fpAdpRank",
  "adpMean",
] as const satisfies (keyof DraftPlayerRow)[];

/**
 * Flock ranks prospects only against each other, so the nth prospect is worth the nth pick of his
 * class. Null when the picks have no value.
 */
export function placeProspects(
  rows: readonly DraftPlayerRow[],
  fantasyCalc: readonly FantasyCalcPlayer[],
  rookieClass: number,
): DraftPlayerRow[] | null {
  const valueOfPick = pickValueCurve(fantasyCalc, rookieClass);
  if (!valueOfPick) return null;
  const inClass = rows
    .filter((row) => row.rookie && row.flockRookieRank !== null)
    .sort((a, b) => a.flockRookieRank! - b.flockRookieRank!);
  const pickNoById = new Map(inClass.map((row, i) => [row.playerId, i + 1]));
  // Sleeper and the rankings may list some of the class already.
  const isUnvalued = (row: DraftPlayerRow): boolean =>
    row.fantasyCalcValue === null && pickNoById.has(row.playerId);
  const veterans = rows.filter((row) => !isUnvalued(row));
  const values = veterans.flatMap((row) => row.fantasyCalcValue ?? []);
  const places = LISTS.map(
    (list) => [list, veterans.flatMap((row) => row[list] ?? []).sort((a, b) => a - b)] as const,
  );
  const prospects = inClass.filter(isUnvalued).map((row): DraftPlayerRow => {
    const value = valueOfPick(pickNoById.get(row.playerId)!);
    const better = values.filter((v) => v > value).length;
    return {
      ...row,
      ...Object.fromEntries(
        places.map(([list, sorted]) => [list, sorted[Math.min(better, sorted.length - 1)] ?? null]),
      ),
      fantasyCalcValue: value,
      flockRookieRank: null,
      flockRookieTier: null,
    };
  });
  return [...veterans, ...prospects];
}
