import type { SleeperCatalogPlayer } from "../models";

/** Sleeper sends the year as text, and "0", "" or nothing for a player whose class it does not know. */
export function rookieYearOf(source: SleeperCatalogPlayer): number | null {
  return Number(source.metadata?.rookie_year) || null;
}
