/**
 * Draft context builder — pure functions that turn live DraftStore state into
 * the compact JSON "Draft context" sent with every AI request.
 */

import type { DraftPlayerRow } from "../../models";
import type { DraftMode } from "../../../features/draft/config/mode-weights";
import type { ExplanationSignals } from "../../../features/draft/score-explanation.util";
import type { AiDraftContext, AiPlayer, AiRosterPlayer } from "./ai.types";

/** Maximum number of recommended players included in `available`. */
export const AI_CONTEXT_MAX_AVAILABLE = 30;

export interface AiDraftContextInput {
  league: {
    name: string;
    teams: number;
    superflex: boolean;
    rosterPositions: string[];
    draftType: AiDraftContext["league"]["draftType"];
    draftMode: DraftMode;
  };
  /** Pick number currently on the clock (DraftStore.nextPickNumber()). */
  currentPick: number;
  /** User's next pick number (DraftStore.userNextPickNumber()). */
  userNextPick: number | null;
  /** True while the user is on the clock; userNextPick is then the following pick. */
  userOnClock: boolean;
  /** DraftStore.myRosterRows(). */
  myRoster: readonly DraftPlayerRow[];
  /** DraftStore.positionalNeeds(). */
  needs: readonly { position: string; remaining: number }[];
  /** DraftStore.smartNeeds().needs when smart needs are active. */
  positionRanks?: readonly {
    position: string;
    leagueRank: number;
    teams: number;
    isNeed: boolean;
  }[];
  /** Player ids in rank order (rankAiCandidates: recommendations, then WCS). */
  recommendedIds: readonly string[];
  /** Enriched rows by player id (for WCS, pAvail, ADP, …). */
  rowsById: ReadonlyMap<string, DraftPlayerRow>;
  /** DraftStore.wcsSignalsByPlayer(). */
  signalsByPlayer: ReadonlyMap<string, ExplanationSignals>;
  /** DraftStore.wcsExplanationByPlayer(). */
  explanationsByPlayer: ReadonlyMap<string, string>;
  /** Set for "Why this pick?". */
  focusPlayerId?: string;
}

/**
 * Candidate ids for the AI context, in rank order: the Best Available
 * recommendations first (so everything the user sees is included), then every
 * other undrafted player by Weighted Composite Score (desc). UI position
 * filters are ignored so the AI sees the whole board; rookies-only is kept.
 * The result is capped at AI_CONTEXT_MAX_AVAILABLE.
 */
export function rankAiCandidates(input: {
  recommendedIds: readonly string[];
  rows: readonly DraftPlayerRow[];
  pickedIds: ReadonlySet<string>;
  rookiesOnly: boolean;
}): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const id of input.recommendedIds) {
    if (out.length >= AI_CONTEXT_MAX_AVAILABLE) return out;
    if (seen.has(id) || input.pickedIds.has(id)) continue;
    out.push(id);
    seen.add(id);
  }
  const rest = input.rows
    .filter((r) => !seen.has(r.playerId) && !input.pickedIds.has(r.playerId))
    .filter((r) => !input.rookiesOnly || r.rookie)
    .sort(
      (a, b) =>
        (b.weightedCompositeScore ?? Number.NEGATIVE_INFINITY) -
        (a.weightedCompositeScore ?? Number.NEGATIVE_INFINITY),
    );
  for (const r of rest) {
    if (out.length >= AI_CONTEXT_MAX_AVAILABLE) break;
    out.push(r.playerId);
  }
  return out;
}

/** Round to 2 decimals. */
export function roundAi(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Recursively drop null/undefined fields and round numbers to 2 decimals.
 * Arrays keep their length (null array items are dropped too).
 */
export function compactAi<T>(value: T): T {
  if (typeof value === "number") {
    return (Number.isFinite(value) ? roundAi(value) : value) as T;
  }
  if (Array.isArray(value)) {
    return value.filter((v) => v !== null && v !== undefined).map((v) => compactAi(v)) as T;
  }
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === null || v === undefined) continue;
      out[key] = compactAi(v);
    }
    return out as T;
  }
  return value;
}

function toRosterPlayer(row: DraftPlayerRow): AiRosterPlayer {
  return { id: row.playerId, name: row.fullName, pos: row.position, team: row.team, age: row.age };
}

function toAiPlayer(row: DraftPlayerRow, rank: number, input: AiDraftContextInput): AiPlayer {
  const signals = input.signalsByPlayer.get(row.playerId);
  return {
    id: row.playerId,
    name: row.fullName,
    pos: row.position,
    team: row.team,
    age: row.age,
    tier: row.combinedTier,
    wcs: row.weightedCompositeScore,
    rank,
    pAvailAtNext: row.pAvailAtNext,
    adp: row.adpMean,
    injury: row.injuryStatus,
    ruleExplanation: input.explanationsByPlayer.get(row.playerId) || null,
    signals: signals ? { ...signals } : {},
  };
}

/**
 * Build the compact Draft context: top-30 recommendations (+ focus player if
 * outside the cut), roster, needs and pick state. Null/undefined fields are
 * dropped and numbers rounded to 2 decimals.
 */
export function buildDraftContext(input: AiDraftContextInput): AiDraftContext {
  const teams = input.league.teams > 0 ? input.league.teams : 1;
  const available: AiPlayer[] = [];
  const included = new Set<string>();

  input.recommendedIds.forEach((id, index) => {
    if (available.length >= AI_CONTEXT_MAX_AVAILABLE) return;
    const row = input.rowsById.get(id);
    if (!row || included.has(id)) return;
    available.push(toAiPlayer(row, index + 1, input));
    included.add(id);
  });

  const focusId = input.focusPlayerId;
  if (focusId && !included.has(focusId)) {
    const row = input.rowsById.get(focusId);
    if (row) {
      const recIndex = input.recommendedIds.indexOf(focusId);
      const rank = recIndex >= 0 ? recIndex + 1 : input.recommendedIds.length + 1;
      available.push(toAiPlayer(row, rank, input));
    }
  }

  const context: AiDraftContext = {
    league: {
      name: input.league.name,
      teams: input.league.teams,
      scoring: "half_ppr",
      passTd: 6,
      superflex: input.league.superflex,
      rosterPositions: [...input.league.rosterPositions],
      draftType: input.league.draftType,
      draftMode: input.league.draftMode,
    },
    pick: {
      current: input.currentPick,
      userNext: input.userNextPick,
      picksUntilUser: input.userOnClock
        ? 0
        : input.userNextPick !== null
          ? input.userNextPick - input.currentPick
          : null,
      round: Math.ceil(input.currentPick / teams),
    },
    myRoster: input.myRoster.map(toRosterPlayer),
    needs: input.needs.map((n) => ({ pos: n.position, need: n.remaining })),
    positionRanks: input.positionRanks?.map((n) => ({
      pos: n.position,
      rank: n.leagueRank,
      teams: n.teams,
      isNeed: n.isNeed,
    })),
    available,
    focusPlayerId: focusId,
  };
  return compactAi(context);
}

/** Serialize the context without pretty-printing. */
export function serializeDraftContext(context: AiDraftContext): string {
  return JSON.stringify(context);
}

/** Ids a Player reference may point to: roster + available players in the context. */
export function contextPlayerIds(context: AiDraftContext): string[] {
  return [...context.myRoster.map((p) => p.id), ...context.available.map((p) => p.id)];
}
