/**
 * Pure trade-engine functions (REQ-TR-04 … REQ-TR-08). Imported by the
 * trade-engine web worker and by unit tests — no Angular imports allowed here.
 */
import type {
  TradeAsset,
  TradeDirection,
  TradeEngineRequest,
  TradeSuggestion,
  TradeTeamInput,
  TradeValueKey,
} from "../../core/models/trade.models";
import { slotEligibility, solveLineup } from "../../core/utils/lineup-solver.util";
import { buildTradeReasons } from "./trade-reason.util";

// ── Tunables (spec §5/§6) ──────────────────────────────────────────────────────
export const FAIRNESS_BAND = 0.1;
export const CONSOLIDATION_EXPONENT = 1.5;
export const BENCH_DEPTH_WEIGHT = 0.15;
export const USER_GAIN_WEIGHT = 0.7;
export const PARTNER_GAIN_WEIGHT = 0.3;
export const POOL_SIZE = 15;
export const MAX_ASSETS_PER_SIDE = 3;
export const SUBSET_DEDUPE_RATIO = 0.95;
export const TOP_PER_PARTNER = 5;
export const TOP_OVERALL = 25;

// ── Lineup slots ───────────────────────────────────────────────────────────────
const FLEX_SLOTS = new Set(["REC_FLEX", "WRRB_FLEX", "FLEX", "SUPER_FLEX"]);

const SLOT_LABEL_PREFIX: Record<string, string> = {
  REC_FLEX: "REC FLEX",
  WRRB_FLEX: "W/R FLEX",
  FLEX: "FLEX",
  SUPER_FLEX: "SUPERFLEX",
};

export interface LineupSlot {
  /** Human label, e.g. "RB2", "FLEX", "SUPERFLEX2". */
  label: string;
  slot: string;
  asset: TradeAsset | null;
  value: number;
}

export interface LineupResult {
  slots: LineupSlot[];
  starterTotal: number;
  benchDepth: number;
  score: number;
}

interface SlotLayout {
  ordered: { slot: string; label: string }[];
  depthCount: number;
}

const layoutCache = new Map<string, SlotLayout>();

/** Starting slots ordered most-restrictive first, with labels (memoised per league shape). */
function slotLayout(rosterPositions: readonly string[]): SlotLayout {
  const key = rosterPositions.join(",");
  const cached = layoutCache.get(key);
  if (cached) return cached;
  const slots = rosterPositions.filter((s) => slotEligibility(s) !== null);
  const counters: Record<string, number> = {};
  const ordered = slots
    .map((slot, index) => ({ slot, index }))
    .sort(
      (a, b) =>
        slotEligibility(a.slot)!.length - slotEligibility(b.slot)!.length || a.index - b.index,
    )
    .map(({ slot }) => {
      counters[slot] = (counters[slot] ?? 0) + 1;
      const total = slots.filter((s) => s === slot).length;
      const prefix = SLOT_LABEL_PREFIX[slot] ?? slot;
      const label = total > 1 || !FLEX_SLOTS.has(slot) ? `${prefix}${counters[slot]}` : prefix;
      return { slot, label };
    });
  const layout = { ordered, depthCount: slots.filter((s) => FLEX_SLOTS.has(s)).length };
  layoutCache.set(key, layout);
  return layout;
}

/**
 * Fill the league's starting slots (QB, RB, WR, TE, FLEX, SUPER_FLEX, REC_FLEX,
 * WRRB_FLEX; K/DEF/BN/IDP ignored) with the best possible lineup. Score = starters + 0.15 × top-N bench, where N is
 * the number of flex-type slots.
 */
export function computeLineup(
  assets: readonly TradeAsset[],
  rosterPositions: readonly string[],
  valueKey: TradeValueKey,
): LineupResult {
  const layout = slotLayout(rosterPositions);
  const players = assets
    .filter((a) => a.kind === "player")
    .slice()
    .sort((a, b) => b[valueKey] - a[valueKey]);
  const picks = solveLineup(
    layout.ordered.map((s) => s.slot),
    players,
  );
  const used = new Set(picks.flatMap((p) => (p ? [p.id] : [])));
  const filled: LineupSlot[] = layout.ordered.map(({ slot, label }, i) => {
    const pick = picks[i];
    return { label, slot, asset: pick, value: pick ? pick[valueKey] : 0 };
  });

  const depthCount = layout.depthCount;
  const benchDepth = players
    .filter((p) => !used.has(p.id))
    .slice(0, depthCount)
    .reduce((sum, p) => sum + p[valueKey], 0);
  const starterTotal = filled.reduce((sum, s) => sum + s.value, 0);

  return {
    slots: filled,
    starterTotal,
    benchDepth,
    score: starterTotal + BENCH_DEPTH_WEIGHT * benchDepth,
  };
}

export function lineupScore(
  assets: readonly TradeAsset[],
  rosterPositions: readonly string[],
  valueKey: TradeValueKey,
): number {
  return computeLineup(assets, rosterPositions, valueKey).score;
}

/** Position → [age, factor] points; the factor changes evenly between them (REQ-TR-07). */
const AGE_FACTOR_POINTS: Readonly<Record<string, readonly (readonly [number, number])[]>> = {
  RB: [
    [24, 1.15],
    [26, 1],
    [29, 0.7],
  ],
  WR: [
    [25, 1.15],
    [28, 1],
    [31, 0.75],
  ],
  TE: [
    [25, 1.15],
    [28, 1],
    [31, 0.75],
  ],
  QB: [
    [27, 1.1],
    [32, 1],
    [36, 0.75],
  ],
};

/** Age multiplier for the Rebuild team score (spec §4). */
export function ageFactor(asset: TradeAsset): number {
  if (asset.kind === "pick") return 1.1;
  const points = AGE_FACTOR_POINTS[asset.position];
  const age = asset.age;
  if (!points || age === null || age === undefined) return 1;
  if (age <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [fromAge, from] = points[i - 1];
    const [toAge, to] = points[i];
    if (age <= toAge) return from + ((to - from) * (age - fromAge)) / (toAge - fromAge);
  }
  return points[points.length - 1][1];
}

/** Σ dynastyValue × ageFactor over every asset (players and picks). */
export function rebuildScore(assets: readonly TradeAsset[]): number {
  return assets.reduce((sum, a) => sum + a.dynastyValue * ageFactor(a), 0);
}

/** Team score: Contend = lineup on redraftValue (picks 0); Rebuild = age-adjusted dynasty sum. */
export function teamScore(
  assets: readonly TradeAsset[],
  direction: TradeDirection,
  rosterPositions: readonly string[],
): number {
  return direction === "contend"
    ? lineupScore(assets, rosterPositions, "redraftValue")
    : rebuildScore(assets);
}

/** Relative change; a zero baseline counts as +100 % if anything is gained. */
export function relativeGain(before: number, after: number): number {
  if (before <= 0) return after > 0 ? 1 : 0;
  return (after - before) / before;
}

// ── Fairness ───────────────────────────────────────────────────────────────────

/**
 * KTC-style consolidation premium: 10000 × (Σ (v/10000)^1.5)^(1/1.5).
 * Two 5000 assets ≈ 7937 — less than one 10000 asset.
 */
export function consolidatedValue(values: readonly number[]): number {
  const p = CONSOLIDATION_EXPONENT;
  const sum = values.reduce((acc, v) => acc + Math.pow(Math.max(v, 0) / 10000, p), 0);
  return 10000 * Math.pow(sum, 1 / p);
}

/** Signed fairness: positive = the user receives more adjusted value. */
export function fairnessPct(giveAdjusted: number, getAdjusted: number): number {
  const max = Math.max(giveAdjusted, getAdjusted);
  if (max <= 0) return 0;
  return (getAdjusted - giveAdjusted) / max;
}

export function isFair(giveAdjusted: number, getAdjusted: number): boolean {
  return Math.abs(fairnessPct(giveAdjusted, getAdjusted)) <= FAIRNESS_BAND + 1e-9;
}

// ── Roster limit ───────────────────────────────────────────────────────────────

/** Max active roster: starters and bench, without IR and taxi spots. */
export function maxActiveRoster(rosterPositions: readonly string[]): number {
  return rosterPositions.filter((slot) => slot !== "IR" && slot !== "TAXI").length;
}

/** Players on active roster spots: everyone but IR and taxi. Picks never count. */
export function activeCount(team: TradeTeamInput): number {
  const inactive = new Set(team.inactivePlayerIds);
  const withValue = team.assets.filter((a) => a.kind === "player" && !inactive.has(a.id)).length;
  return withValue + team.otherActivePlayers;
}

/**
 * Reject when the active count after the trade is above the max AND above the
 * current count (an already-full roster may still do even trades).
 */
export function respectsRosterLimit(
  currentActive: number,
  sent: readonly TradeAsset[],
  received: readonly TradeAsset[],
  inactivePlayerIds: ReadonlySet<string>,
  maxActive: number,
): boolean {
  const sentActive = sent.filter((a) => a.kind === "player" && !inactivePlayerIds.has(a.id)).length;
  const receivedPlayers = received.filter((a) => a.kind === "player").length;
  const after = currentActive - sentActive + receivedPlayers;
  return !(after > maxActive && after > currentActive);
}

// ── Generation ─────────────────────────────────────────────────────────────────

/** All subsets of size 1..maxSize (in index order). */
export function subsets<T>(items: readonly T[], maxSize: number): T[][] {
  const out: T[][] = [];
  const walk = (start: number, current: T[]): void => {
    for (let i = start; i < items.length; i++) {
      const next = [...current, items[i]];
      out.push(next);
      if (next.length < maxSize) walk(i + 1, next);
    }
  };
  walk(0, []);
  return out;
}

export function topPool(
  assets: readonly TradeAsset[],
  key: TradeValueKey,
  size = POOL_SIZE,
): TradeAsset[] {
  return assets
    .filter((a) => a[key] > 0)
    .slice()
    .sort((a, b) => b[key] - a[key])
    .slice(0, size);
}

export function tradeId(partnerRosterId: number, give: TradeAsset[], get: TradeAsset[]): string {
  const ids = (list: TradeAsset[]) =>
    list
      .map((a) => a.id)
      .sort()
      .join(",");
  return `${partnerRosterId}|${ids(give)}|${ids(get)}`;
}

/**
 * Drop a trade when a strict-subset trade with the same partner (subset on both
 * sides, at least one strictly smaller) scores ≥ 95 % of it — simpler wins.
 * Input must already pass every hard filter.
 */
export function dedupeSubsetTrades(trades: readonly TradeSuggestion[]): TradeSuggestion[] {
  const byId = new Map(trades.map((t) => [t.id, t]));
  return trades.filter((t) => {
    const giveSubs = subsets(t.give, t.give.length);
    const getSubs = subsets(t.get, t.get.length);
    for (const g of giveSubs) {
      for (const r of getSubs) {
        if (g.length === t.give.length && r.length === t.get.length) continue;
        const sub = byId.get(tradeId(t.partnerRosterId, g, r));
        if (sub && sub.score >= SUBSET_DEDUPE_RATIO * t.score) return false;
      }
    }
    return true;
  });
}

interface SideCombo {
  assets: TradeAsset[];
  adjusted: number;
}

/** Overall rank (1 = best) of every player in the league by the fairness key. */
export function buildLeagueRanks(
  teams: readonly TradeTeamInput[],
  key: TradeValueKey,
): Map<string, number> {
  const players = teams
    .flatMap((t) => t.assets)
    .filter((a) => a.kind === "player" && a[key] > 0)
    .sort((a, b) => b[key] - a[key]);
  return new Map(players.map((p, i) => [p.id, i + 1]));
}

/**
 * Every fair 1-for-1 … 3-for-3 trade with one partner where both teams gain,
 * ranked by score, subset-deduped, top 5.
 */
export function generateTradesForPartner(
  user: TradeTeamInput,
  partner: TradeTeamInput,
  rosterPositions: readonly string[],
  fairnessKey: TradeValueKey,
  leagueRanks: ReadonlyMap<string, number> = new Map(),
): TradeSuggestion[] {
  const maxActive = maxActiveRoster(rosterPositions);
  const userInactive = new Set(user.inactivePlayerIds);
  const partnerInactive = new Set(partner.inactivePlayerIds);
  const userActive = activeCount(user);
  const partnerActive = activeCount(partner);
  const userBefore = teamScore(user.assets, user.direction, rosterPositions);
  const partnerBefore = teamScore(partner.assets, partner.direction, rosterPositions);

  const toCombos = (pool: TradeAsset[]): SideCombo[] =>
    subsets(pool, MAX_ASSETS_PER_SIDE)
      .map((assets) => ({
        assets,
        adjusted: consolidatedValue(assets.map((a) => a[fairnessKey])),
      }))
      .sort((a, b) => a.adjusted - b.adjusted);

  const giveCombos = toCombos(topPool(user.assets, fairnessKey));
  const getCombos = toCombos(topPool(partner.assets, fairnessKey));
  const getAdjusted = getCombos.map((c) => c.adjusted);

  const valid: TradeSuggestion[] = [];
  for (const give of giveCombos) {
    // Fair band: |get − give| ≤ 0.1 × max(get, give)  ⇔  get ∈ [0.9·give, give/0.9]
    const lo = give.adjusted * (1 - FAIRNESS_BAND) - 1e-6;
    const hi = give.adjusted / (1 - FAIRNESS_BAND) + 1e-6;
    for (let i = lowerBound(getAdjusted, lo); i < getCombos.length; i++) {
      const get = getCombos[i];
      if (get.adjusted > hi) break;
      if (!isFair(give.adjusted, get.adjusted)) continue;
      if (
        !respectsRosterLimit(userActive, give.assets, get.assets, userInactive, maxActive) ||
        !respectsRosterLimit(partnerActive, get.assets, give.assets, partnerInactive, maxActive)
      ) {
        continue;
      }

      const userAfterAssets = applyTrade(user.assets, give.assets, get.assets);
      const partnerAfterAssets = applyTrade(partner.assets, get.assets, give.assets);
      const userGain = relativeGain(
        userBefore,
        teamScore(userAfterAssets, user.direction, rosterPositions),
      );
      if (userGain <= 0) continue;
      const partnerGain = relativeGain(
        partnerBefore,
        teamScore(partnerAfterAssets, partner.direction, rosterPositions),
      );
      if (partnerGain <= 0) continue;

      valid.push({
        id: tradeId(partner.rosterId, give.assets, get.assets),
        partnerRosterId: partner.rosterId,
        partnerName: partner.ownerName,
        give: give.assets,
        get: get.assets,
        fairnessPct: fairnessPct(give.adjusted, get.adjusted),
        userGain,
        partnerGain,
        score: USER_GAIN_WEIGHT * userGain + PARTNER_GAIN_WEIGHT * partnerGain,
        reasons: [],
      });
    }
  }

  return dedupeSubsetTrades(valid)
    .sort((a, b) => b.score - a.score)
    .slice(0, TOP_PER_PARTNER)
    .map((t) => ({
      ...t,
      reasons: buildTradeReasons({
        trade: t,
        userDirection: user.direction,
        userLineupBefore: computeLineup(user.assets, rosterPositions, "redraftValue"),
        userLineupAfter: computeLineup(
          applyTrade(user.assets, t.give, t.get),
          rosterPositions,
          "redraftValue",
        ),
        partnerLineupBefore: computeLineup(partner.assets, rosterPositions, "redraftValue"),
        partnerLineupAfter: computeLineup(
          applyTrade(partner.assets, t.get, t.give),
          rosterPositions,
          "redraftValue",
        ),
        leagueRanks,
      }),
    }));
}

/** Top 25 overall from the per-partner lists. */
export function selectTopOverall(
  trades: readonly TradeSuggestion[],
  limit = TOP_OVERALL,
): TradeSuggestion[] {
  return [...trades].sort((a, b) => b.score - a.score).slice(0, limit);
}

/** Runs the whole engine; `onProgress` is called after each partner. */
export function runTradeEngine(
  req: TradeEngineRequest,
  onProgress?: (done: number, total: number) => void,
): TradeSuggestion[] {
  const ranks = buildLeagueRanks([req.user, ...req.partners], req.fairnessKey);
  const all: TradeSuggestion[] = [];
  req.partners.forEach((partner, i) => {
    all.push(
      ...generateTradesForPartner(req.user, partner, req.rosterPositions, req.fairnessKey, ranks),
    );
    onProgress?.(i + 1, req.partners.length);
  });
  return all.sort((a, b) => b.score - a.score);
}

/** Roster assets after sending `sent` and receiving `received`. */
export function applyTrade(
  assets: readonly TradeAsset[],
  sent: readonly TradeAsset[],
  received: readonly TradeAsset[],
): TradeAsset[] {
  const sentIds = new Set(sent.map((a) => a.id));
  return [...assets.filter((a) => !sentIds.has(a.id)), ...received];
}

function lowerBound(sorted: readonly number[], target: number): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
