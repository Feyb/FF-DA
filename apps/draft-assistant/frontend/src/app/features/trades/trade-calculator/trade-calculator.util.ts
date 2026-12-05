/**
 * Pure Manual Trade Calculator helpers (REQ-TC-*). Reuses the trade-engine and
 * reason utils for every formula — this file only composes them.
 */
import type { TradeAsset, TradeTeamInput, TradeValueKey } from "../../../core/models/trade.models";
import {
  activeCount,
  applyTrade,
  computeLineup,
  consolidatedValue,
  FAIRNESS_BAND,
  fairnessPct,
  isFair,
  maxActiveRoster,
  relativeGain,
  respectsRosterLimit,
  teamScore,
} from "../trade-engine.util";
import { buildTradeReasons } from "../trade-reason.util";

/** Max assets per calculator side (REQ-TC-03). */
export const CALC_MAX_ASSETS = 6;
/** |fairness| ≤ this → "Fair" (same band as Trade Suggestions). */
export const VERDICT_FAIR_BAND = FAIRNESS_BAND;
/** |fairness| ≤ this → "Slightly favours …"; above → "Favours …". */
export const VERDICT_SLIGHT_BAND = 0.2;
/** Max "Balance it" candidates shown. */
export const BALANCE_CANDIDATE_LIMIT = 3;

export type CalcSide = "you" | "partner";

export interface TradeVerdict {
  level: "fair" | "slight" | "strong";
  /** Side that receives more adjusted value; null when exactly even. */
  favours: CalcSide | null;
  label: string;
}

/**
 * Verdict from the signed fairness (positive = the user receives more).
 * ≤ 10 % Fair, ≤ 20 % Slightly favours X, else Favours X.
 */
export function tradeVerdict(pct: number, partnerName: string): TradeVerdict {
  const abs = Math.abs(pct);
  const favours: CalcSide | null = pct > 0 ? "you" : pct < 0 ? "partner" : null;
  const who = favours === "you" ? "you" : partnerName;
  if (abs <= VERDICT_FAIR_BAND + 1e-9) return { level: "fair", favours, label: "Fair" };
  if (abs <= VERDICT_SLIGHT_BAND + 1e-9) {
    return { level: "slight", favours, label: `Slightly favours ${who}` };
  }
  return { level: "strong", favours, label: `Favours ${who}` };
}

/**
 * "Balance it": assets from `pool` that the side receiving more value could add
 * to what it sends (`adderValues`) so the trade lands in the fair band against
 * `receiverAdjusted`. Cheapest first, at most `limit`.
 */
export function findBalanceCandidates(input: {
  adderValues: readonly number[];
  receiverAdjusted: number;
  pool: readonly TradeAsset[];
  key: TradeValueKey;
  limit?: number;
}): TradeAsset[] {
  const { adderValues, receiverAdjusted, key } = input;
  return input.pool
    .filter((a) => a[key] > 0)
    .filter((a) => isFair(consolidatedValue([...adderValues, a[key]]), receiverAdjusted))
    .sort((a, b) => a[key] - b[key] || a.name.localeCompare(b.name))
    .slice(0, input.limit ?? BALANCE_CANDIDATE_LIMIT);
}

// ── URL / storage encoding ────────────────────────────────────────────────────

/** Serialised calculator selection (asset ids only). */
export interface CalcSelection {
  partnerRosterId: number;
  /** Asset ids the user sends. */
  give: string[];
  /** Asset ids the partner sends. */
  get: string[];
}

const ID_PATTERN = /^[A-Za-z0-9:_-]+$/;

/** `<partnerRosterId>~<giveIds,…>~<getIds,…>` — compact and URL-safe. */
export function encodeCalcSelection(sel: CalcSelection): string {
  return `${sel.partnerRosterId}~${sel.give.join(",")}~${sel.get.join(",")}`;
}

/** Inverse of `encodeCalcSelection`; null for malformed input. Ids deduped, capped at 6. */
export function decodeCalcSelection(raw: string | null | undefined): CalcSelection | null {
  if (!raw) return null;
  const parts = raw.split("~");
  if (parts.length !== 3) return null;
  const partnerRosterId = Number(parts[0]);
  if (!Number.isInteger(partnerRosterId) || partnerRosterId <= 0) return null;
  const ids = (s: string): string[] =>
    [...new Set(s.split(",").filter((id) => ID_PATTERN.test(id)))].slice(0, CALC_MAX_ASSETS);
  const give = ids(parts[1]);
  const get = ids(parts[2]).filter((id) => !give.includes(id));
  return { partnerRosterId, give, get };
}

/**
 * Resolve one side's ids: the side's own assets (players + owned picks) first,
 * then — players only — hypothetical "any player" assets from `anyPool`.
 * Unknown ids are dropped.
 */
export function resolveSideAssets(
  ids: readonly string[],
  own: readonly TradeAsset[],
  anyPool: readonly TradeAsset[],
): TradeAsset[] {
  const ownById = new Map(own.map((a) => [a.id, a]));
  const anyById = new Map(anyPool.filter((a) => a.kind === "player").map((a) => [a.id, a]));
  return ids
    .map((id) => ownById.get(id) ?? anyById.get(id))
    .filter((a): a is TradeAsset => !!a)
    .slice(0, CALC_MAX_ASSETS);
}

// ── Evaluation ────────────────────────────────────────────────────────────────

export interface CalcTradeInput {
  /** User team (direction = the user's Contend/Rebuild choice). */
  user: TradeTeamInput;
  /** Partner team (direction inferred from standings). */
  partner: TradeTeamInput;
  give: readonly TradeAsset[];
  get: readonly TradeAsset[];
  rosterPositions: readonly string[];
  fairnessKey: TradeValueKey;
  leagueRanks: ReadonlyMap<string, number>;
}

export interface CalcSideScore {
  before: number;
  after: number;
  gain: number;
}

export interface CalcTradeResult {
  giveRaw: number;
  getRaw: number;
  giveAdjusted: number;
  getAdjusted: number;
  /** Signed: positive = the user receives more adjusted value. */
  fairnessPct: number;
  verdict: TradeVerdict;
  user: CalcSideScore;
  partner: CalcSideScore;
  reasons: string[];
  /** Null when the trade is already fair. */
  balance: { adder: CalcSide; candidates: TradeAsset[] } | null;
  /** Sides whose active roster would exceed the league limit (REQ-TR-08 rule). */
  rosterLimitExceeded: CalcSide[];
}

/** Team plus any hypothetical assets it sends (so it "owns" them before the trade). */
function withSent(team: TradeTeamInput, sent: readonly TradeAsset[]): TradeTeamInput {
  const ids = new Set(team.assets.map((a) => a.id));
  const extra = sent.filter((a) => !ids.has(a.id));
  return extra.length === 0 ? team : { ...team, assets: [...team.assets, ...extra] };
}

/** Full calculator result for a manual trade; null while both sides are empty. */
export function evaluateCalcTrade(input: CalcTradeInput): CalcTradeResult | null {
  const { give, get, rosterPositions, fairnessKey: key } = input;
  if (give.length === 0 && get.length === 0) return null;

  const user = withSent(input.user, give);
  const partner = withSent(input.partner, get);
  const giveValues = give.map((a) => a[key]);
  const getValues = get.map((a) => a[key]);
  const giveAdjusted = consolidatedValue(giveValues);
  const getAdjusted = consolidatedValue(getValues);
  const pct = fairnessPct(giveAdjusted, getAdjusted);

  const userAfterAssets = applyTrade(user.assets, give, get);
  const partnerAfterAssets = applyTrade(partner.assets, get, give);
  const score = (team: TradeTeamInput, after: TradeAsset[]): CalcSideScore => {
    const before = teamScore(team.assets, team.direction, rosterPositions);
    const afterScore = teamScore(after, team.direction, rosterPositions);
    return { before, after: afterScore, gain: relativeGain(before, afterScore) };
  };
  const userScore = score(user, userAfterAssets);
  const partnerScore = score(partner, partnerAfterAssets);

  const reasons = buildTradeReasons({
    trade: { give: [...give], get: [...get], userGain: userScore.gain },
    userDirection: user.direction,
    userLineupBefore: computeLineup(user.assets, rosterPositions, "redraftValue"),
    userLineupAfter: computeLineup(userAfterAssets, rosterPositions, "redraftValue"),
    partnerLineupBefore: computeLineup(partner.assets, rosterPositions, "redraftValue"),
    partnerLineupAfter: computeLineup(partnerAfterAssets, rosterPositions, "redraftValue"),
    leagueRanks: input.leagueRanks,
  });

  let balance: CalcTradeResult["balance"] = null;
  if (!isFair(giveAdjusted, getAdjusted)) {
    // The side receiving more adds one of its own (real) roster assets.
    const adder: CalcSide = pct > 0 ? "you" : "partner";
    const adderTeam = adder === "you" ? input.user : input.partner;
    const adderSends = adder === "you" ? give : get;
    const inTrade = new Set([...give, ...get].map((a) => a.id));
    balance = {
      adder,
      candidates:
        adderSends.length >= CALC_MAX_ASSETS
          ? []
          : findBalanceCandidates({
              adderValues: adder === "you" ? giveValues : getValues,
              receiverAdjusted: adder === "you" ? getAdjusted : giveAdjusted,
              pool: adderTeam.assets.filter((a) => !inTrade.has(a.id)),
              key,
            }),
    };
  }

  const maxActive = maxActiveRoster(rosterPositions);
  const rosterLimitExceeded: CalcSide[] = [];
  if (
    !respectsRosterLimit(activeCount(user), give, get, new Set(user.inactivePlayerIds), maxActive)
  ) {
    rosterLimitExceeded.push("you");
  }
  if (
    !respectsRosterLimit(
      activeCount(partner),
      get,
      give,
      new Set(partner.inactivePlayerIds),
      maxActive,
    )
  ) {
    rosterLimitExceeded.push("partner");
  }

  return {
    giveRaw: giveValues.reduce((s, v) => s + v, 0),
    getRaw: getValues.reduce((s, v) => s + v, 0),
    giveAdjusted,
    getAdjusted,
    fairnessPct: pct,
    verdict: tradeVerdict(pct, input.partner.ownerName),
    user: userScore,
    partner: partnerScore,
    reasons,
    balance,
    rosterLimitExceeded,
  };
}
