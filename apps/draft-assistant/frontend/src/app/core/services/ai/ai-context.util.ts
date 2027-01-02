import type { DraftPlayerRow } from "../../models";
import type { DraftMode } from "../../../features/draft/config/mode-weights";
import type { ExplanationSignals } from "../../../features/draft/score-explanation.util";
import type { LikelyPicks } from "../../../features/draft/utils/likely-picks.util";
import type { AiDraftContext, AiLikelyPicks, AiPlayer, AiRosterPlayer } from "./ai.types";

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
  currentPick: number;
  userNextPick: number | null;
  userOnClock: boolean;
  myRoster: readonly DraftPlayerRow[];
  needs: readonly { position: string; remaining: number }[];
  positionRanks?: readonly {
    position: string;
    leagueRank: number;
    teams: number;
    isNeed: boolean;
  }[];
  recommendedIds: readonly string[];
  rowsById: ReadonlyMap<string, DraftPlayerRow>;
  /** From the ADP list that the survival odds use. */
  adpByPlayer: ReadonlyMap<string, number>;
  signalsByPlayer: ReadonlyMap<string, ExplanationSignals>;
  explanationsByPlayer: ReadonlyMap<string, string>;
  likelyPicks?: readonly LikelyPicks[];
  focusPlayerId?: string;
}

export function roundAi(value: number): number {
  return Math.round(value * 100) / 100;
}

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
    tier: row.rankingTier,
    wcs: row.weightedCompositeScore,
    rank,
    pAvailAtNext: row.pAvailAtNext,
    adp: input.adpByPlayer.get(row.playerId) ?? null,
    injury: row.injuryStatus,
    ruleExplanation: input.explanationsByPlayer.get(row.playerId) || null,
    signals: signals ? { ...signals } : {},
  };
}

function toAiLikelyPicks(
  { pickNo, slot, draftCount, players }: LikelyPicks,
  rowsById: AiDraftContextInput["rowsById"],
): AiLikelyPicks {
  return {
    pick: pickNo,
    slot,
    drafts: draftCount,
    players: players.flatMap(({ playerId, chance }) => {
      const row = rowsById.get(playerId);
      return row ? [{ id: playerId, name: row.fullName, pos: row.position, chance }] : [];
    }),
  };
}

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
    likelyPicks: input.likelyPicks?.length
      ? input.likelyPicks.map((pick) => toAiLikelyPicks(pick, input.rowsById))
      : undefined,
    focusPlayerId: focusId,
  };
  return compactAi(context);
}

export function serializeDraftContext(context: AiDraftContext): string {
  return JSON.stringify(context);
}

export function contextPlayerIds(context: AiDraftContext): string[] {
  const likely = (context.likelyPicks ?? []).flatMap((pick) => pick.players);
  return [
    ...new Set([...context.myRoster, ...context.available, ...likely].map((player) => player.id)),
  ];
}
