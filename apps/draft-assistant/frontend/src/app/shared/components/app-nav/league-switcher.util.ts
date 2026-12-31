import type { League } from "../../../core/models";

/**
 * The selected league stays even when the fetched list lacks it, e.g. when it was loaded by ID.
 */
export function sortLeaguesForSwitcher(
  leagues: readonly League[],
  selected: League | null,
): League[] {
  const others = leagues
    .filter((l) => l.league_id !== selected?.league_id)
    .sort((a, b) => a.name.localeCompare(b.name));
  return selected ? [selected, ...others] : others;
}
