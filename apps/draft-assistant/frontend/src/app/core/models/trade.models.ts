/**
 * Trade Suggestions domain types (REQ-TR-*). Kept in their own file so the
 * trade-engine web worker can import them without pulling in Angular.
 */

export type TradeAssetKind = "player" | "pick";

/** Contend = win this season (lineup value); Rebuild = long-term, age-adjusted value. */
export type TradeDirection = "contend" | "rebuild";

/** Which Consensus Trade Value decides fairness (dynasty/keeper vs redraft leagues). */
export type TradeValueKey = "dynastyValue" | "redraftValue";

/**
 * A player or draft pick on the cross-positional Consensus Trade Value scale
 * (#1 asset of every source = 10000).
 */
export interface TradeAsset {
  /** Sleeper player id, or `pick:{season}:{round}:{originalRosterId}`. */
  id: string;
  kind: TradeAssetKind;
  name: string;
  /** QB/RB/WR/TE/… for players, "PICK" for picks. */
  position: string;
  age: number | null;
  dynastyValue: number;
  redraftValue: number;
  /** Pick season (picks only). */
  season?: string;
  /** Pick round (picks only). */
  round?: number;
}

/** A draft pick a roster currently owns (after applying Sleeper traded picks). */
export interface OwnedPick {
  season: string;
  round: number;
  originalRosterId: number;
}

/** One roster as seen by the trade engine. */
export interface TradeTeamInput {
  rosterId: number;
  ownerName: string;
  /** Every tradeable asset (players incl. IR/taxi, plus owned picks). */
  assets: TradeAsset[];
  /** Ids of players on IR or taxi (they do not count toward the active roster). */
  inactivePlayerIds: string[];
  /** Active players without a trade value (K, DEF, unranked); they take a roster spot too. */
  otherActivePlayers: number;
  direction: TradeDirection;
}

export interface TradeEngineRequest {
  user: TradeTeamInput;
  partners: TradeTeamInput[];
  rosterPositions: string[];
  fairnessKey: TradeValueKey;
}

export interface TradeSuggestion {
  /** Stable key: partner + sorted asset ids. */
  id: string;
  partnerRosterId: number;
  partnerName: string;
  give: TradeAsset[];
  get: TradeAsset[];
  /** Signed: positive = the user receives more (consolidation-adjusted) value. */
  fairnessPct: number;
  /** Relative team-score change for the user (0.05 = +5 %). */
  userGain: number;
  /** Relative team-score change for the partner. */
  partnerGain: number;
  /** 0.7 × userGain + 0.3 × partnerGain. */
  score: number;
  reasons: string[];
}

export type TradeEngineMessage =
  | { type: "progress"; done: number; total: number }
  | { type: "result"; trades: TradeSuggestion[] };
