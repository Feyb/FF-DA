import { SleeperDraft, SleeperDraftPick } from "../../../core/models";
import {
  buildConsensusRanks,
  DraftGradeInput,
  GRADE_POSITIONS,
  GradePick,
  GradePlayer,
  GradePosition,
  GradeTeam,
} from "./draft-grade.util";

/** Minimal player shape the report needs from DraftPlayerRow. */
export interface ReportPlayerSource {
  playerId: string;
  fullName: string;
  position: string;
  rookie: boolean;
}

export interface DraftReportSourceData {
  draft: SleeperDraft;
  picks: readonly SleeperDraftPick[];
  rows: readonly ReportPlayerSource[];
  /** Consensus BaseValue per playerId (DraftStore.baseValueByPlayer). */
  valueByPlayer: ReadonlyMap<string, number | null>;
  rosterDisplayNames: Readonly<Record<string, string>>;
  rosterPositions: readonly string[];
  userRosterId: number | null;
  /** Rookie drafts rank against the rookie pool only. */
  rookiePool: boolean;
}

/** Team count from draft settings, falling back to slot_to_roster_id size. */
export function draftTeamsCount(draft: SleeperDraft | null): number {
  if (!draft) return 0;
  const raw = Number(draft.settings?.["teams"]);
  if (Number.isInteger(raw) && raw > 0) return raw;
  return Object.keys(draft.slot_to_roster_id ?? {}).length;
}

const pickTeamKey = (pick: SleeperDraftPick): string | null => {
  if (typeof pick.roster_id === "number") return `r${pick.roster_id}`;
  if (typeof pick.draft_slot === "number") return `s${pick.draft_slot}`;
  return null;
};

/**
 * Build the pure grading input from Sleeper draft state (REQ-DG-02).
 * Team keys: `r{roster_id}` when Sleeper reports roster ids, else `s{draft_slot}`
 * (direct-URL drafts without a league).
 */
export function buildDraftGradeInput(data: DraftReportSourceData): DraftGradeInput {
  const teamsCount = draftTeamsCount(data.draft);
  const teams = new Map<string, GradeTeam>();

  const addTeam = (key: string, rosterId: number | null, slot: number | null): void => {
    if (teams.has(key)) return;
    const name =
      (rosterId !== null ? data.rosterDisplayNames[String(rosterId)] : undefined) ??
      (rosterId !== null ? `Roster ${rosterId}` : `Slot ${slot ?? "?"}`);
    teams.set(key, {
      key,
      name,
      isUser: rosterId !== null && rosterId === data.userRosterId,
    });
  };

  const slotEntries = Object.entries(data.draft.slot_to_roster_id ?? {})
    .map(([slot, rosterId]) => [Number(slot), rosterId] as const)
    .filter(([slot, rosterId]) => Number.isFinite(slot) && typeof rosterId === "number")
    .sort((a, b) => a[0] - b[0]);
  for (const [slot, rosterId] of slotEntries) addTeam(`r${rosterId}`, rosterId, slot);

  const picks: GradePick[] = [];
  for (const pick of data.picks) {
    if (!pick.player_id) continue;
    const key = pickTeamKey(pick);
    if (key === null) continue;
    addTeam(
      key,
      typeof pick.roster_id === "number" ? pick.roster_id : null,
      pick.draft_slot ?? null,
    );
    picks.push({
      teamKey: key,
      playerId: pick.player_id,
      pickNo: pick.pick_no,
      round: pick.round,
      isKeeper: pick.is_keeper === true,
    });
  }

  const gradable = data.rows.filter((r): r is ReportPlayerSource & { position: GradePosition } =>
    (GRADE_POSITIONS as readonly string[]).includes(r.position),
  );
  const pool = (data.rookiePool ? gradable.filter((r) => r.rookie) : gradable).map((r) => ({
    playerId: r.playerId,
    value: data.valueByPlayer.get(r.playerId) ?? null,
  }));
  const ranks = buildConsensusRanks(pool);

  const players = new Map<string, GradePlayer>();
  for (const row of gradable) {
    players.set(row.playerId, {
      playerId: row.playerId,
      fullName: row.fullName,
      position: row.position,
      value: data.valueByPlayer.get(row.playerId) ?? null,
      consensusRank: ranks.get(row.playerId) ?? null,
    });
  }

  return {
    teams: [...teams.values()],
    picks,
    players,
    rosterPositions: data.rosterPositions,
    teamsCount,
  };
}
