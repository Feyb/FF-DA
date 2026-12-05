import type { DraftMode } from "../../../features/draft/config/mode-weights";
import type { ExplanationSignals } from "../../../features/draft/score-explanation.util";

/** Models selectable in AI settings. */
export type AiModel = "claude-haiku-5-5" | "claude-sonnet-5-5";

export const AI_MODELS: readonly { value: AiModel; label: string }[] = [
  { value: "claude-haiku-5-5", label: "Haiku 5.5 — fast & cheap (default)" },
  { value: "claude-sonnet-5-5", label: "Sonnet 5.5 — smarter, ~20× cost" },
];

export const DEFAULT_AI_MODEL: AiModel = "claude-haiku-5-5";

// ── Anthropic request / stream ──────────────────────────────────────────────

export interface AiTextBlock {
  type: "text";
  text: string;
  cache_control?: { type: "ephemeral" };
}

export interface AiRequestMessage {
  role: "user" | "assistant";
  content: string | AiTextBlock[];
}

/** One request to the Messages API (model comes from AiSettingsStore). */
export interface AiRequest {
  system?: AiTextBlock[];
  messages: AiRequestMessage[];
  maxTokens: number;
  /** Overrides the model from settings (used by "Test key"). */
  model?: AiModel;
}

/** Token usage reported by the API on the final message. */
export interface AiUsage {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens: number;
  cache_creation_input_tokens: number;
}

export type AiErrorKind =
  | "invalid_key"
  | "permission"
  | "rate_limit"
  | "overloaded"
  | "network"
  | "aborted"
  | "unknown";

export interface AiError {
  kind: AiErrorKind;
  /** Short user-facing message. */
  message: string;
}

export const AI_ERROR_MESSAGES: Record<AiErrorKind, string> = {
  invalid_key: "Invalid API key — check it in AI settings.",
  permission: "This API key isn't allowed to use this model.",
  rate_limit: "Rate limit reached — wait a moment and try again.",
  overloaded: "Anthropic is overloaded right now — try again shortly.",
  network: "Network error — couldn't reach api.anthropic.com.",
  aborted: "Stopped.",
  unknown: "Something went wrong with the AI request.",
};

export type AiStreamEvent =
  | { type: "text"; delta: string }
  | { type: "done"; usage: AiUsage }
  | { type: "error"; error: AiError };

// ── Draft context ───────────────────────────────────────────────────────────

export interface AiPlayer {
  id: string;
  name: string;
  pos: string;
  team: string | null;
  age: number | null;
  tier: number | null;
  wcs: number | null;
  /** 1-based rank in the current recommendation order. */
  rank: number;
  pAvailAtNext: number | null;
  adp: number | null;
  injury: string | null;
  /** Existing generateExplanation() text. */
  ruleExplanation: string | null;
  /** Explanation signals with null/undefined fields dropped. */
  signals: Partial<ExplanationSignals>;
}

export interface AiRosterPlayer {
  id: string;
  name: string;
  pos: string;
  team: string | null;
  age: number | null;
}

export interface AiDraftContext {
  league: {
    name: string;
    teams: number;
    scoring: "half_ppr";
    passTd: 6;
    superflex: boolean;
    rosterPositions: string[];
    draftType: "startup" | "rookie" | "redraft";
    draftMode: DraftMode;
  };
  pick: {
    current: number;
    userNext: number | null;
    picksUntilUser: number | null;
    round: number;
  };
  myRoster: AiRosterPlayer[];
  needs: { pos: string; need: number }[];
  /** League-relative position strength (smart needs); rank 1 = strongest. */
  positionRanks?: { pos: string; rank: number; teams: number; isNeed: boolean }[];
  available: AiPlayer[];
  focusPlayerId?: string;
}
