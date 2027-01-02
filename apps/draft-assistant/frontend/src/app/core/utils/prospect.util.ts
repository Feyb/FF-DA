import { normalizeName } from "./name-normalization.util";

const PREFIX = "prospect:";

/** Stands in until Sleeper lists the player: docs/adr/0007-sleeper-id-is-the-player-key.md */
export function prospectId(name: string, position: string): string {
  return `${PREFIX}${position}:${normalizeName(name).replace(/\s+/g, "-")}`;
}

export const isProspect = (playerId: string): boolean => playerId.startsWith(PREFIX);
