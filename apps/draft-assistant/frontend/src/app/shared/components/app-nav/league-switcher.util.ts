import type { League } from "../../../core/models";

/**
 * Order leagues for the mobile league switcher: the selected league first,
 * then the rest alphabetically. The selected league is kept even if the
 * fetched list doesn't contain it (e.g. loaded by league ID).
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
