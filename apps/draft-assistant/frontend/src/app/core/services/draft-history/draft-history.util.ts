import { isSleeperRookieDraft } from "../../adapters/sleeper/sleeper-draft.util";
import {
  isSuperflexDraft,
  modeForLeague,
  receptionPoints,
  resolveDraftMode,
} from "../../../features/draft/utils/draft-format.util";
import type { DraftMode } from "../../../features/draft/config/mode-weights";
import type { League, SleeperDraft, SleeperDraftPick } from "../../models";

export interface HistoryPick {
  pickNo: number;
  round: number;
  /** The Sleeper user who made the pick; null when Sleeper does not say. */
  managerId: string | null;
  playerId: string;
  position: string;
  /** Position, team and rookie status are those at the time of the draft. */
  team: string | null;
  rookie: boolean;
}

export interface HistoryDraft {
  draftId: string;
  leagueId: string | null;
  season: number;
  startTime: number;
  mode: DraftMode;
  /** Sleeper allowed nobody else, so this is a rookie draft in every league. */
  rookiesOnly: boolean;
  superflex: boolean;
  receptionPoints: number;
  teams: number;
  rounds: number;
  /** The picks of all managers in order, without kept players. */
  picks: HistoryPick[];
}

export interface CurrentDraft {
  mode: DraftMode;
  superflex: boolean;
  /** The user's league and its earlier seasons, because Sleeper gives each season a new ID. */
  ownLeagueIds: readonly string[];
  now: number;
}

const HALF_LIFE_MS = 2 * 365.25 * 86_400_000;
/** Too few rounds to fill a roster, so a dynasty draft this short only adds rookies. */
const MIN_STARTUP_ROUNDS = 10;

export const isHistoryDraft = (draft: SleeperDraft): boolean =>
  draft.status === "complete" && draft.type !== "auction";

export function toHistoryDraft(
  draft: SleeperDraft,
  picks: readonly SleeperDraftPick[],
): HistoryDraft {
  const season = Number(draft.season);
  const rounds = Number(draft.settings?.["rounds"] ?? 0);
  const mode = resolveDraftMode(draft, null);
  return {
    draftId: draft.draft_id,
    leagueId: draft.league_id || null,
    season,
    startTime: draft.start_time ?? Date.UTC(season, 7, 1),
    mode: mode === "startup" && rounds < MIN_STARTUP_ROUNDS ? "rookie" : mode,
    rookiesOnly: isSleeperRookieDraft(draft),
    superflex: isSuperflexDraft(draft, null),
    receptionPoints: receptionPoints(draft, null),
    teams: Number(draft.settings?.["teams"] ?? 0),
    rounds,
    picks: picks
      .filter((pick) => pick.player_id && !pick.is_keeper)
      .map((pick) => ({
        pickNo: pick.pick_no,
        round: pick.round,
        managerId: pick.picked_by || null,
        playerId: pick.player_id,
        position: pick.metadata?.["position"] ?? "",
        team: pick.metadata?.["team"] || null,
        rookie: pick.metadata?.["years_exp"] === "0",
      }))
      .sort((a, b) => a.pickNo - b.pickNo),
  };
}

/** The league knows more than the draft, and the opened draft takes its kind from there, too. */
export const withKindOfLeague = (
  draft: HistoryDraft,
  league: Pick<League, "settings">,
): HistoryDraft => ({ ...draft, mode: draft.rookiesOnly ? "rookie" : modeForLeague(league) });

export function draftWeight(draft: HistoryDraft, current: CurrentDraft): number {
  const age = Math.max(0, current.now - draft.startTime);
  const matches = [
    draft.mode === current.mode,
    draft.superflex === current.superflex,
    draft.leagueId !== null && current.ownLeagueIds.includes(draft.leagueId),
  ];
  return 0.5 ** (age / HALF_LIFE_MS) * 2 ** matches.filter(Boolean).length;
}
