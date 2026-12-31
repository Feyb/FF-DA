/** In its own file, so that the trade engine worker can import it without Angular. */

export type TradeAssetKind = "player" | "pick";

export type TradeDirection = "contend" | "rebuild";

export type TradeValueKey = "dynastyValue" | "redraftValue";

export interface TradeAsset {
  id: string;
  kind: TradeAssetKind;
  name: string;
  position: string;
  age: number | null;
  dynastyValue: number;
  redraftValue: number;
  season?: string;
  round?: number;
}

export interface OwnedPick {
  season: string;
  round: number;
  originalRosterId: number;
}

export interface TradeTeamInput {
  rosterId: number;
  ownerName: string;
  assets: TradeAsset[];
  inactivePlayerIds: string[];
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
  id: string;
  partnerRosterId: number;
  partnerName: string;
  give: TradeAsset[];
  get: TradeAsset[];
  fairnessPct: number;
  userGain: number;
  partnerGain: number;
  score: number;
  reasons: string[];
}

export type TradeEngineMessage =
  | { type: "progress"; done: number; total: number }
  | { type: "result"; trades: TradeSuggestion[] };
