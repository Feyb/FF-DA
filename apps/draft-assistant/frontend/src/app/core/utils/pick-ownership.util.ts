import type { DraftPick, League, SleeperTradedPick } from "../models";
import type { OwnedPick } from "../models/trade.models";

/**
 * Seasons whose picks are tradeable: three seasons starting with the current
 * league season while its draft hasn't happened (pre_draft/drafting), otherwise
 * starting next season.
 */
export function pickSeasons(league: Pick<League, "season" | "status">): string[] {
  const base = Number(league.season);
  const start = league.status === "pre_draft" || league.status === "drafting" ? base : base + 1;
  return [start, start + 1, start + 2].map(String);
}

/** Rookie-draft rounds from `league.settings.draft_rounds` (default 4). */
export function draftRounds(league: Pick<League, "settings">): number {
  const n = Number(league.settings?.["draft_rounds"]);
  return Number.isFinite(n) && n > 0 ? n : 4;
}

/**
 * Who owns every pick: each roster starts with its own picks, then Sleeper's
 * league traded_picks move ownership (`roster_id` = original, `owner_id` = holder).
 */
export function buildOwnedPicks(
  rosterIds: readonly number[],
  tradedPicks: readonly SleeperTradedPick[],
  seasons: readonly string[],
  rounds: number,
): Map<number, OwnedPick[]> {
  const ownerOf = new Map<string, number>();
  for (const t of tradedPicks) {
    ownerOf.set(`${t.season}:${t.round}:${t.roster_id}`, t.owner_id);
  }
  const owned = new Map<number, OwnedPick[]>(rosterIds.map((id) => [id, []]));
  for (const season of seasons) {
    for (let round = 1; round <= rounds; round++) {
      for (const original of rosterIds) {
        const owner = ownerOf.get(`${season}:${round}:${original}`) ?? original;
        owned.get(owner)?.push({ season, round, originalRosterId: original });
      }
    }
  }
  return owned;
}

/**
 * Future picks held by one roster, as Sleeper-style `DraftPick`s
 * (`roster_id` = current holder, `original_roster_id` = original owner).
 * Sleeper's `/league/{id}/rosters` does not return picks, so ownership is
 * rebuilt from the league's traded_picks.
 */
export function futurePicksForRoster(
  league: Pick<League, "season" | "status" | "settings">,
  rosterIds: readonly number[],
  tradedPicks: readonly SleeperTradedPick[],
  rosterId: number,
): DraftPick[] {
  const owned = buildOwnedPicks(rosterIds, tradedPicks, pickSeasons(league), draftRounds(league));
  return (owned.get(rosterId) ?? []).map((pick) => ({
    season: pick.season,
    round: pick.round,
    roster_id: rosterId,
    original_roster_id: pick.originalRosterId,
  }));
}
