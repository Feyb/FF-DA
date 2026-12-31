/** What the opened draft is about: scoring mode, superflex and points per reception (REQ-DM-*). */
import type { League, SleeperDraft } from "../../../core/models";
import { isSleeperRookieDraft } from "../../../core/adapters/sleeper/sleeper-draft.util";
import type { DraftMode } from "../config/mode-weights";

type LeagueShape = Pick<League, "settings" | "roster_positions" | "scoring_settings">;

const scoringType = (draft: SleeperDraft | null): string =>
  (draft?.metadata?.["scoring_type"] ?? "").toLowerCase();

/** Sleeper `settings.type`: 0 redraft, 1 keeper, 2 dynasty. Keeper leagues use dynasty values. */
export function modeForLeague(league: Pick<League, "settings">): DraftMode {
  const type = Number(league.settings?.["type"] ?? 0);
  return type === 1 || type === 2 ? "startup" : "redraft";
}

export function resolveDraftMode(
  draft: SleeperDraft | null,
  league: Pick<League, "settings"> | null,
): DraftMode {
  if (draft && isSleeperRookieDraft(draft)) return "rookie";
  if (league) return modeForLeague(league);
  const scoring = scoringType(draft);
  return scoring && !scoring.includes("dynasty") ? "redraft" : "startup";
}

export function isSuperflexDraft(draft: SleeperDraft | null, league: LeagueShape | null): boolean {
  if (league) return (league.roster_positions ?? []).includes("SUPER_FLEX");
  return (
    Number(draft?.settings?.["slots_super_flex"] ?? 0) > 0 || scoringType(draft).includes("2qb")
  );
}

/** Points per reception; Half PPR when neither the league nor the draft says. */
export function receptionPoints(draft: SleeperDraft | null, league: LeagueShape | null): number {
  if (league?.scoring_settings) return Number(league.scoring_settings["rec"] ?? 0);
  const scoring = scoringType(draft);
  if (scoring.includes("half")) return 0.5;
  if (scoring.includes("ppr")) return 1;
  if (scoring.includes("std")) return 0;
  return 0.5;
}
