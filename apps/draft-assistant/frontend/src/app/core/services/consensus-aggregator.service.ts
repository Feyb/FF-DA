import { Injectable } from "@angular/core";

export interface SourceObservation {
  source: string;
  rank?: number;
  value?: number;
}

export interface ConsensusInput {
  playerId: string;
  position: string;
  sources: SourceObservation[];
}

export interface ConsensusOutput {
  playerId: string;
  baseValue: number | null;
  divergence: number | null;
  contributingSources: number;
}

/**
 * Rank → value decay constant `k` in `value = exp(-(rank - 1) / k)`.
 * k = 100 mirrors the shape of KTC's overall dynasty value curve
 * (#12 ≈ 0.88, #50 ≈ 0.6, #100 ≈ 0.37, #200 ≈ 0.14 of the #1 asset).
 * Rookie-only rankings cover a much smaller pool, so they decay faster
 * (rookie #12 ≈ 0.64 ≈ overall #70 on the default curve).
 */
export const DEFAULT_RANK_DECAY = 100;
export const RANK_DECAY_BY_SOURCE: Readonly<Record<string, number>> = {
  flockRookie: 25,
  fpRookie: 25,
};

export interface AggregateOptions {
  /** A missing source does not count as zero: the remaining weights are renormalized. */
  weights: Record<string, number>;
  trimMinSources?: number;
  rankDecay?: Record<string, number>;
}

export function rankToValue(rank: number, decay = DEFAULT_RANK_DECAY): number {
  return Math.exp(-(Math.max(1, rank) - 1) / decay);
}

/**
 * Dropping the lowest and highest value defuses a single rogue source. The final rescale keeps
 * the ratios between players, because the draft score multiplies them. Divergence is measured
 * within a position, because how much rankers disagree is a positional question.
 */
@Injectable({ providedIn: "root" })
export class ConsensusAggregatorService {
  aggregate(inputs: ConsensusInput[], options: AggregateOptions): Map<string, ConsensusOutput> {
    const trimMin = options.trimMinSources ?? 4;
    const decayFor = (source: string): number =>
      options.rankDecay?.[source] ?? RANK_DECAY_BY_SOURCE[source] ?? DEFAULT_RANK_DECAY;
    const result = new Map<string, ConsensusOutput>();
    const rawOf = (obs: SourceObservation): number | undefined => {
      const raw = obs.rank ?? obs.value;
      return raw !== undefined && Number.isFinite(raw) ? raw : undefined;
    };

    const maxValueBySource = new Map<string, number>();
    const buckets = new Map<string, { kind: "rank" | "value"; values: number[] }>();
    const bucketKey = (source: string, position: string): string => `${source}|${position}`;

    for (const input of inputs) {
      for (const obs of input.sources) {
        const raw = rawOf(obs);
        if (raw === undefined) continue;
        if (obs.rank === undefined) {
          maxValueBySource.set(obs.source, Math.max(maxValueBySource.get(obs.source) ?? 0, raw));
        }
        const key = bucketKey(obs.source, input.position);
        let bucket = buckets.get(key);
        if (!bucket) {
          bucket = {
            kind: obs.rank !== undefined ? "rank" : "value",
            values: [],
          };
          buckets.set(key, bucket);
        }
        bucket.values.push(raw);
      }
    }

    const stats = new Map<string, { kind: "rank" | "value"; mean: number; sd: number }>();
    for (const [key, bucket] of buckets) {
      const n = bucket.values.length;
      const mean = bucket.values.reduce((s, v) => s + v, 0) / n;
      const variance = bucket.values.reduce((s, v) => s + (v - mean) ** 2, 0) / n;
      stats.set(key, { kind: bucket.kind, mean, sd: Math.sqrt(variance) });
    }

    interface RawAggregate {
      playerId: string;
      vStar: number | null;
      divergence: number | null;
      contributing: number;
    }
    const raws: RawAggregate[] = [];

    for (const input of inputs) {
      const entries: { v: number; weight: number }[] = [];
      const zs: number[] = [];

      for (const obs of input.sources) {
        const raw = rawOf(obs);
        if (raw === undefined) continue;
        const weight = options.weights[obs.source] ?? 0;
        if (weight <= 0) continue;

        let v: number;
        if (obs.rank !== undefined) {
          v = rankToValue(raw, decayFor(obs.source));
        } else {
          const max = maxValueBySource.get(obs.source) ?? 0;
          if (!(max > 0)) continue;
          v = Math.max(0, raw) / max;
        }
        entries.push({ v, weight });

        const stat = stats.get(bucketKey(obs.source, input.position));
        if (stat && stat.sd > 0) {
          const z = (raw - stat.mean) / stat.sd;
          zs.push(stat.kind === "rank" ? -z : z);
        }
      }

      if (entries.length === 0) {
        raws.push({
          playerId: input.playerId,
          vStar: null,
          divergence: null,
          contributing: 0,
        });
        continue;
      }

      let divergence: number | null = null;
      if (zs.length > 0) {
        const zMean = zs.reduce((s, v) => s + v, 0) / zs.length;
        divergence = Math.sqrt(zs.reduce((s, v) => s + (v - zMean) ** 2, 0) / zs.length);
      }

      let surviving = entries;
      if (entries.length >= trimMin) {
        surviving = [...entries].sort((a, b) => a.v - b.v).slice(1, -1);
      }

      const totalWeight = surviving.reduce((s, e) => s + e.weight, 0);
      const vStar = surviving.reduce((s, e) => s + (e.v * e.weight) / totalWeight, 0);
      raws.push({
        playerId: input.playerId,
        vStar,
        divergence,
        contributing: surviving.length,
      });
    }

    const vMax = Math.max(0, ...raws.map((r) => r.vStar ?? 0));
    for (const raw of raws) {
      const baseValue = raw.vStar === null ? null : vMax > 0 ? (raw.vStar / vMax) * 100 : 50;
      result.set(raw.playerId, {
        playerId: raw.playerId,
        baseValue,
        divergence: raw.divergence,
        contributingSources: raw.contributing,
      });
    }

    return result;
  }
}
