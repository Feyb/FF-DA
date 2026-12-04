/**
 * Human-readable reasons for a trade suggestion (REQ-TR-09). Pure — imported by
 * the trade-engine worker. Lineups are passed in pre-computed so this file has
 * no dependency on the engine.
 */
import type { TradeAsset, TradeDirection, TradeSuggestion } from "../../core/models/trade.models";

/** Structural subset of the engine's LineupResult that reasons need. */
export interface ReasonLineup {
  slots: { label: string; slot: string; asset: TradeAsset | null; value: number }[];
}

export interface TradeReasonInput {
  trade: Pick<TradeSuggestion, "give" | "get" | "userGain">;
  userDirection: TradeDirection;
  userLineupBefore: ReasonLineup;
  userLineupAfter: ReasonLineup;
  partnerLineupBefore: ReasonLineup;
  partnerLineupAfter: ReasonLineup;
  /** Overall rank (1 = best) of league players by the fairness value. */
  leagueRanks: ReadonlyMap<string, number>;
}

export const MAX_REASONS = 3;

const RANK_BUCKETS = [12, 24, 36, 50, 100];

export function formatSigned(value: number): string {
  const rounded = Math.round(value);
  const abs = Math.abs(rounded).toLocaleString("en-US");
  return rounded >= 0 ? `+${abs}` : `-${abs}`;
}

interface SlotDelta {
  label: string;
  slot: string;
  before: TradeAsset | null;
  after: TradeAsset | null;
  delta: number;
}

/** The starting slot whose occupant changed with the biggest positive value gain. */
export function bestSlotUpgrade(before: ReasonLineup, after: ReasonLineup): SlotDelta | null {
  let best: SlotDelta | null = null;
  after.slots.forEach((slot, i) => {
    const prev = before.slots[i];
    if (!prev || prev.label !== slot.label) return;
    if (prev.asset?.id === slot.asset?.id) return;
    const delta = slot.value - prev.value;
    if (delta > 0 && (!best || delta > best.delta)) {
      best = { label: slot.label, slot: slot.slot, before: prev.asset, after: slot.asset, delta };
    }
  });
  return best;
}

/** Position word for a slot ("RB" for RB2, "FLEX" for flex slots, else the player's position). */
function needLabel(delta: SlotDelta): string {
  if (["QB", "RB", "WR", "TE"].includes(delta.slot)) return delta.slot;
  return delta.after?.position ?? delta.slot;
}

function rankBucket(rank: number | undefined): number | null {
  if (rank === undefined) return null;
  return RANK_BUCKETS.find((b) => rank <= b) ?? null;
}

function averageAge(assets: readonly TradeAsset[]): number | null {
  const ages = assets
    .filter((a) => a.kind === "player" && a.age !== null)
    .map((a) => a.age as number);
  if (ages.length === 0) return null;
  return ages.reduce((s, a) => s + a, 0) / ages.length;
}

/**
 * 1–3 reasons, in priority order:
 * 1. user's slot upgrade, 2. partner need, 3. consolidation/depth, 4. direction fit.
 */
export function buildTradeReasons(input: TradeReasonInput): string[] {
  const { trade } = input;
  const reasons: string[] = [];

  const upgrade = bestSlotUpgrade(input.userLineupBefore, input.userLineupAfter);
  if (upgrade) {
    const from = upgrade.before?.name ?? "empty";
    const to = upgrade.after?.name ?? "empty";
    reasons.push(
      `Upgrades your ${upgrade.label}: ${from} → ${to} (${formatSigned(upgrade.delta)})`,
    );
  }

  const need = bestSlotUpgrade(input.partnerLineupBefore, input.partnerLineupAfter);
  if (need) {
    const pos = needLabel(need);
    const article = pos === "RB" ? "an" : "a";
    reasons.push(
      `They need ${article} ${pos}: their ${need.label} improves by ${formatSigned(need.delta)}`,
    );
  }

  const giveCount = trade.give.length;
  const getCount = trade.get.length;
  if (giveCount > getCount) {
    if (getCount === 1) {
      const bucket = rankBucket(input.leagueRanks.get(trade.get[0].id));
      const what = bucket
        ? `top-${bucket} player`
        : trade.get[0].kind === "pick"
          ? "pick"
          : "player";
      reasons.push(`You consolidate ${giveCount} assets into 1 ${what}`);
    } else {
      reasons.push(`You consolidate ${giveCount} assets into ${getCount}`);
    }
  } else if (giveCount < getCount) {
    reasons.push(
      `You turn ${giveCount} asset${giveCount === 1 ? "" : "s"} into depth (${getCount} assets)`,
    );
  }

  if (input.userDirection === "rebuild") {
    const parts: string[] = [];
    const ageGive = averageAge(trade.give);
    const ageGet = averageAge(trade.get);
    if (ageGive !== null && ageGet !== null && ageGet < ageGive) {
      parts.push(`younger by ${(ageGive - ageGet).toFixed(1)} yrs on average`);
    }
    const firsts = trade.get.filter((a) => a.kind === "pick" && a.round === 1);
    if (firsts.length > 0) {
      parts.push(`adds a ${firsts[0].season} 1st`);
    }
    if (parts.length > 0) reasons.push(`Fits your rebuild: ${parts.join(" / ")}`);
  } else if (trade.userGain > 0) {
    reasons.push(
      `Fits your contend window: lineup value +${(trade.userGain * 100).toFixed(1)} % this season`,
    );
  }

  return reasons.slice(0, MAX_REASONS);
}
