import { ExpectedPick, pickHazard } from "./survival.util";

/** Monte Carlo draft simulation; runs in draft-mc.worker.ts. */

export interface McSimPlayer extends ExpectedPick {
  playerId: string;
  /** > 1 while the player's position is on a run. */
  hazardFactor: number;
}

export interface McSimRequest {
  players: McSimPlayer[];
  /** Overall numbers of the opponents' picks before the user's next pick. */
  pickNumbers: number[];
  targetPlayerIds: string[];
  trials: number;
}

export interface McSimResult {
  confidence: { playerId: string; survivalRate: number }[];
}

// ── Math helpers ─────────────────────────────────────────────────────────────

/** Returns the sampled index, or -1 when all weights are zero. */
function weightedSampleIndex(weights: number[]): number {
  let total = 0;
  for (const w of weights) total += w;
  if (total <= 0) return -1;
  let r = Math.random() * total;
  for (let i = 0; i < weights.length; i++) {
    r -= weights[i];
    if (r <= 0) return i;
  }
  return weights.length - 1;
}

// ── Simulation ────────────────────────────────────────────────────────────────

export function runSimulation(req: McSimRequest): McSimResult {
  const { players, pickNumbers, targetPlayerIds, trials } = req;

  // Every pick takes one player, sampled by the same hazard the formula uses (survival.util.ts).
  const hazards = pickNumbers.map((n) => players.map((p) => pickHazard(n, p) * p.hazardFactor));

  // Precompute id→index map once so inner loops avoid O(n) indexOf scans.
  const idToIdx = new Map<string, number>(players.map((p, i) => [p.playerId, i]));
  const targetIndices = targetPlayerIds.map((id) => idToIdx.get(id) ?? -1);

  const survived = new Map<string, number>(targetPlayerIds.map((id) => [id, 0]));

  for (let t = 0; t < trials; t++) {
    // Track available players using a boolean flag array (faster than Set removals).
    const available = Array.from<boolean>({ length: players.length }).fill(true);

    for (const pickHazards of hazards) {
      const weights = pickHazards.map((h, i) => (available[i] ? h : 0));

      const idx = weightedSampleIndex(weights);
      if (idx >= 0) available[idx] = false;
    }

    // Check which target players survived to the user's next pick.
    for (let i = 0; i < targetPlayerIds.length; i++) {
      const idx = targetIndices[i];
      if (idx < 0 || available[idx]) {
        const id = targetPlayerIds[i];
        survived.set(id, (survived.get(id) ?? 0) + 1);
      }
    }
  }

  const confidence = targetPlayerIds.map((playerId) => ({
    playerId,
    survivalRate: (survived.get(playerId) ?? 0) / trials,
  }));

  return { confidence };
}
