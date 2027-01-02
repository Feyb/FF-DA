/** Free of Angular, so that the pick prediction can run anywhere. */
import { slotEligibility } from "../../../core/utils/lineup-solver.util";

interface StarterFill {
  openFlex: Map<string, number>;
  flexUse: Map<string, Record<string, number>>;
}

/** Narrow flex spots are filled first; a superflex spot goes to an extra QB before others. */
export function fillFlexSpots(
  configuredByPos: Record<string, number>,
  filledByPos: Record<string, number>,
): StarterFill {
  const surplus: Record<string, number> = {};
  for (const pos of ["QB", "RB", "WR", "TE"]) {
    surplus[pos] = Math.max(0, (filledByPos[pos] ?? 0) - (configuredByPos[pos] ?? 0));
  }
  const flexSlots = Object.keys(configuredByPos)
    .filter((slot) => (slotEligibility(slot)?.length ?? 0) > 1)
    .sort((a, b) => slotEligibility(a)!.length - slotEligibility(b)!.length);
  const openFlex = new Map<string, number>();
  const flexUse = new Map<string, Record<string, number>>();
  for (const slot of flexSlots) {
    const use: Record<string, number> = {};
    let open = configuredByPos[slot];
    while (open > 0) {
      const pos = [...slotEligibility(slot)!]
        .filter((p) => surplus[p] > 0)
        .sort((a, b) => (b === "QB" ? 1 : 0) - (a === "QB" ? 1 : 0) || surplus[b] - surplus[a])[0];
      if (!pos) break;
      surplus[pos]--;
      use[pos] = (use[pos] ?? 0) + 1;
      open--;
    }
    openFlex.set(slot, open);
    flexUse.set(slot, use);
  }
  return { openFlex, flexUse };
}

export interface PositionStarterNeed {
  open: number;
  capacity: number;
  extra: number;
}

export function positionStarterNeeds(
  configuredByPos: Record<string, number>,
  filledByPos: Record<string, number>,
): Record<"QB" | "RB" | "WR" | "TE", PositionStarterNeed> {
  const { openFlex, flexUse } = fillFlexSpots(configuredByPos, filledByPos);
  const needFor = (pos: string): PositionStarterNeed => {
    const configured = configuredByPos[pos] ?? 0;
    const filled = filledByPos[pos] ?? 0;
    let open = Math.max(0, configured - filled);
    let capacity = configured;
    let usable = configured;
    for (const [slot, openSpots] of openFlex) {
      if (!slotEligibility(slot)!.includes(pos)) continue;
      open += openSpots;
      capacity += configuredByPos[slot];
      usable += openSpots + (flexUse.get(slot)?.[pos] ?? 0);
    }
    return { open, capacity, extra: Math.max(0, filled - (usable + 1)) };
  };
  return { QB: needFor("QB"), RB: needFor("RB"), WR: needFor("WR"), TE: needFor("TE") };
}
