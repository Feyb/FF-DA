import { isKnownPickName } from "../../src/app/core/utils/pick-name.util.ts";

const POSITIONS = new Set(["QB", "RB", "WR", "TE"]);

/** sync-all.mjs looks for these words in the log. */
export const UNKNOWN_NAMES = "names the app does not know";

/** The list is still written: most of it is right, and an old list would not be better. */
export function warnUnknownNames(list, players) {
  const unknown = new Set();
  for (const { position, playerName } of players) {
    if (position === "PICK") {
      if (!isKnownPickName(playerName)) unknown.add(`pick "${playerName}"`);
    } else if (!POSITIONS.has(position)) unknown.add(`position "${position}"`);
  }
  if (!unknown.size) return;
  const shown = [...unknown].slice(0, 5).join(", ");
  console.warn(`${list}: ${unknown.size} ${UNKNOWN_NAMES}: ${shown}`);
}
