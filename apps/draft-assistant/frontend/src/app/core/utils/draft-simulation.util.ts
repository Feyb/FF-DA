import { type ExpectedPick, type HazardFactors, pickHazards } from "./survival.util";

export interface McSimPlayer extends ExpectedPick, HazardFactors {
  playerId: string;
}

export interface McSimRequest {
  players: McSimPlayer[];
  pickNumbers: number[];
  targetPlayerIds: string[];
  trials: number;
}

export interface McSimResult {
  confidence: { playerId: string; survivalRate: number }[];
}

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

export function runSimulation(req: McSimRequest): McSimResult {
  const { players, pickNumbers, targetPlayerIds, trials } = req;

  // The same hazard as in survival.util.ts, so that the simulation and the formula agree.
  const byPlayer = players.map((p) => pickHazards(p, pickNumbers, p));
  const hazards = pickNumbers.map((_, pick) =>
    byPlayer.map((playerHazards) => playerHazards[pick]),
  );

  // Precompute id→index map once so inner loops avoid O(n) indexOf scans.
  const idToIdx = new Map<string, number>(players.map((p, i) => [p.playerId, i]));
  const targetIndices = targetPlayerIds.map((id) => idToIdx.get(id) ?? -1);

  const survived = new Map<string, number>(targetPlayerIds.map((id) => [id, 0]));

  for (let t = 0; t < trials; t++) {
    // Track available players using a boolean flag array (faster than Set removals).
    const available = Array.from<boolean>({ length: players.length }).fill(true);

    for (const hazardsNow of hazards) {
      const weights = hazardsNow.map((h, i) => (available[i] ? h : 0));

      const idx = weightedSampleIndex(weights);
      if (idx >= 0) available[idx] = false;
    }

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
