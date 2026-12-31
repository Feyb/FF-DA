import { normalizeName } from "./name-normalization.util";

export interface CatalogPlayer {
  playerId: string;
  fullName: string;
  position: string;
  team: string | null;
}

export interface SourcePlayer {
  playerName: string;
  position?: string | null;
  team?: string | null;
}

/** Team codes used by ranking sources that differ from Sleeper's. */
const TEAM_ALIASES: Readonly<Record<string, string>> = {
  GBP: "GB",
  JAC: "JAX",
  KCC: "KC",
  LVR: "LV",
  NEP: "NE",
  NOS: "NO",
  SFO: "SF",
  TBB: "TB",
  WSH: "WAS",
};
const teamCode = (team: string | null | undefined): string | null =>
  team ? (TEAM_ALIASES[team] ?? team) : null;

/** How well a catalog player with the same cleaned name fits a source entry; 0 = not the same player. */
function fitScore(player: CatalogPlayer, entry: SourcePlayer): number {
  const samePosition = !entry.position || entry.position === player.position;
  const sameTeam = !!entry.team && teamCode(entry.team) === teamCode(player.team);
  if (!samePosition && !sameTeam) return 0;
  const sameSpelling = entry.playerName.toLowerCase() === player.fullName.toLowerCase();
  return (
    (samePosition ? 8 : 0) + (sameTeam ? 4 : 0) + (sameSpelling ? 2 : 0) + (player.team ? 1 : 0)
  );
}

/**
 * Joins a ranking source to the Sleeper catalog and returns playerId → entry
 * (REQ-MATCH-01 to REQ-MATCH-04). An entry goes to at most one player: by Sleeper
 * ID when the source has one, otherwise by name without suffix, with position and
 * team separating players who share a name. An ambiguous entry is left out,
 * because a missing value is better than another player's value.
 */
export function matchPlayers<T extends SourcePlayer>(
  catalog: readonly CatalogPlayer[],
  source: readonly T[],
  sleeperIdOf: (entry: T) => string | null | undefined = () => null,
): Map<string, T> {
  const catalogIds = new Set(catalog.map((p) => p.playerId));
  const byName = new Map<string, CatalogPlayer[]>();
  for (const p of catalog) {
    const key = normalizeName(p.fullName);
    const list = byName.get(key);
    if (list) list.push(p);
    else byName.set(key, [p]);
  }

  const out = new Map<string, T>();
  const byFit: { entry: T; playerId: string; score: number }[] = [];
  for (const entry of source) {
    const id = sleeperIdOf(entry);
    if (id) {
      if (catalogIds.has(id) && !out.has(id)) out.set(id, entry);
      continue;
    }
    const fits = (byName.get(normalizeName(entry.playerName)) ?? [])
      .map((p) => ({ entry, playerId: p.playerId, score: fitScore(p, entry) }))
      .filter((f) => f.score > 0)
      .sort((a, b) => b.score - a.score);
    if (fits.length === 0 || fits[0].score === fits[1]?.score) continue;
    byFit.push(fits[0]);
  }
  // The best fit wins when two entries point at the same player.
  byFit.sort((a, b) => b.score - a.score);
  for (const { entry, playerId } of byFit) if (!out.has(playerId)) out.set(playerId, entry);
  return out;
}
