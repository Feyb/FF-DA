import type { FantasyCalcPlayer } from "../models";

export type PickTier = "Early" | "Mid" | "Late";

const TIERED =
  /^(\d{4})\s+(?:(Early|Mid|Late)\s+)?(\d+)(?:st|nd|rd|th)\b(?:\s+\((Early|Mid|Late)\))?/i;
const SLOT = /^(\d{4})\s+(?:Pick|Round)\s+(\d+)\.(\d+)/i;

/** False when a part of the name would be lost, such as a tier in a new notation. */
export function isKnownPickName(name: string): boolean {
  const text = name.trim();
  return [TIERED, SLOT].some((pattern) => pattern.exec(text)?.[0] === text);
}

export interface ParsedFcPick {
  season: string;
  round: number;
  tier: PickTier | null;
}

/**
 * FantasyCalc names picks "2027 1st", "2027 1st (Early)", "2026 Early 1st" or "2026 Pick 1.05";
 * the generic id is `FP_{season}_{round}`.
 */
export function parseFcPickEntry(
  entry: Pick<FantasyCalcPlayer, "playerName" | "sleeperId">,
): ParsedFcPick | null {
  const name = entry.playerName.trim();
  const tiered = TIERED.exec(name);
  if (tiered) {
    const word = tiered[2] ?? tiered[4];
    const tier = word ? ((word[0].toUpperCase() + word.slice(1).toLowerCase()) as PickTier) : null;
    return { season: tiered[1], round: Number(tiered[3]), tier };
  }
  const slot = SLOT.exec(name);
  if (slot) {
    const pickNo = Number(slot[3]);
    const tier: PickTier = pickNo <= 4 ? "Early" : pickNo <= 8 ? "Mid" : "Late";
    return { season: slot[1], round: Number(slot[2]), tier };
  }
  const generic = /^FP_(\d{4})_(\d+)$/.exec(entry.sleeperId ?? "");
  if (generic) return { season: generic[1], round: Number(generic[2]), tier: null };
  return null;
}
