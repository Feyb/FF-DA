/**
 * The exact lineup solver shared by Start/Sit, trades, waivers and draft grades
 * (REQ-LU-01 to REQ-LU-03). Framework-free: also used by the trade engine worker.
 */

/** Slot → eligible positions. Other slots (K, DEF, IDP_*, BN, …) are not filled. */
const SLOT_ELIGIBILITY: Readonly<Record<string, readonly string[]>> = {
  QB: ["QB"],
  RB: ["RB"],
  WR: ["WR"],
  TE: ["TE"],
  WRRB_FLEX: ["RB", "WR"],
  REC_FLEX: ["WR", "TE"],
  FLEX: ["RB", "WR", "TE"],
  SUPER_FLEX: ["QB", "RB", "WR", "TE"],
};

/** Eligible positions for a slot, or null if the slot is not filled (K, DEF, IDP…). */
export function slotEligibility(slot: string): readonly string[] | null {
  return SLOT_ELIGIBILITY[slot] ?? null;
}

type Eligible = readonly string[];

/** Finds a slot for `position`, moving placed positions if needed. `owner[slot]` = index placed there. */
function place(
  index: number,
  positions: readonly string[],
  slots: readonly Eligible[],
  owner: (number | undefined)[],
  visited: Set<number>,
): boolean {
  for (let s = 0; s < slots.length; s++) {
    if (visited.has(s) || !slots[s].includes(positions[index])) continue;
    visited.add(s);
    const current = owner[s];
    if (current === undefined || place(current, positions, slots, owner, visited)) {
      owner[s] = index;
      return true;
    }
  }
  return false;
}

function allFit(positions: readonly string[], slots: readonly Eligible[]): boolean {
  const owner: (number | undefined)[] = [];
  return positions.every((_, i) => place(i, positions, slots, owner, new Set()));
}

/**
 * Best lineup, aligned with `slots`. `players` must be sorted best first, with values of
 * 0 or more; the order also decides between equal values.
 *
 * A player joins the lineup when all chosen players still fit into the slots. Taking them
 * best first gives the highest possible total. The chosen players then fill the narrowest
 * slots first, best player first.
 */
export function solveLineup<T extends { position: string }>(
  slots: readonly string[],
  players: readonly T[],
): (T | null)[] {
  const order = slots
    .map((slot, index) => ({ index, eligible: slotEligibility(slot) }))
    .filter((s): s is { index: number; eligible: Eligible } => s.eligible !== null)
    .sort((a, b) => a.eligible.length - b.eligible.length || a.index - b.index);
  const eligible = order.map((s) => s.eligible);

  let chosen: T[] = [];
  const positions: string[] = [];
  const owner: (number | undefined)[] = [];
  for (const player of players) {
    if (chosen.length === order.length) break;
    positions.push(player.position);
    if (place(positions.length - 1, positions, eligible, owner, new Set())) chosen.push(player);
    else positions.pop();
  }

  // Only W/R and W/T flex slots overlap without one containing the other. Without that pair
  // the best eligible player always leaves room for the rest.
  const overlapping = slots.includes("WRRB_FLEX") && slots.includes("REC_FLEX");
  const result: (T | null)[] = slots.map(() => null);
  order.forEach(({ index, eligible: accepted }, i) => {
    const player = chosen.find((p) => {
      if (!accepted.includes(p.position)) return false;
      if (!overlapping) return true;
      const rest = chosen.filter((c) => c !== p).map((c) => c.position);
      return allFit(rest, eligible.slice(i + 1));
    });
    if (!player) return;
    result[index] = player;
    chosen = chosen.filter((c) => c !== player);
  });
  return result;
}
