/** Framework-free, because the trade engine worker uses it too. */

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

export function slotEligibility(slot: string): readonly string[] | null {
  return SLOT_ELIGIBILITY[slot] ?? null;
}

type Eligible = readonly string[];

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
 * Taking the best players first, as long as all chosen players still fit into the slots, gives
 * the highest possible total. `players` must therefore be sorted best first.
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
