import { Injectable } from "@angular/core";

/**
 * One ranking source's value for a single player. Either a `rank` (lower =
 * better) or a `value` (higher = better) — never both. The aggregator handles
 * the polarity flip for ranks internally.
 */
export interface SourceObservation {
  source: string;
  rank?: number;
  value?: number;
}

/**
 * Per-player input. BaseValue is computed on ONE cross-positional scale (ranks
 * are overall ranks, so an RB1 at overall #2 must outrank a TE at overall #110).
 * `position` is only used for the divergence signal.
 */
export interface ConsensusInput {
  playerId: string;
  position: string;
  sources: SourceObservation[];
}

/** Per-player output. */
export interface ConsensusOutput {
  playerId: string;
  /** 0-100 score relative to the best player in the pool (= 100); null if no source observed this player. */
  baseValue: number | null;
  /** sd of the per-source, within-position z-scores (σ units); surfaces ranker disagreement. */
  divergence: number | null;
  /** number of sources that contributed (post-trim). */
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
};

export interface AggregateOptions {
  /**
   * Per-source weights. Sources missing for a player are dropped and the
   * remaining weights are renormalized; missing sources do NOT contribute zero.
   */
  weights: Record<string, number>;
  /** Trim the min and max source value per player when at least this many sources observed them (default: 4). */
  trimMinSources?: number;
  /** Per-source override of the rank decay constant (falls back to RANK_DECAY_BY_SOURCE, then DEFAULT_RANK_DECAY). */
  rankDecay?: Record<string, number>;
}

/** Map one rank to the shared 0-1 value scale. */
export function rankToValue(rank: number, decay = DEFAULT_RANK_DECAY): number {
  return Math.exp(-(Math.max(1, rank) - 1) / decay);
}

/**
 * Aggregate multiple ranking/value sources into a single 0-100 BaseValue per
 * player on one cross-positional scale.
 *
 * Algorithm (WCS Stage 1):
 *   1. Convert every observation to a 0-1 value:
 *      - rank sources: exp(-(rank - 1) / k)   (steep at the top, like real trade value)
 *      - value sources: value / max value of that source
 *   2. For each player with >= trimMinSources observations, drop the min and
 *      max value to defuse a single rogue source.
 *   3. Weight-renormalized mean of the surviving values -> v*.
 *   4. BaseValue = 100 · v* / max(v*). Ratio-preserving (no min-max shift), so
 *      the downstream multipliers act on true relative value.
 *
 * Divergence is still measured as the sd of within-(source, position)
 * z-scores, since "how much do rankers disagree" is a positional question.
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

    // Stage 1a: per-source max (value sources) and per-(source, position) stats (divergence).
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

    // Stage 1b-3: per-player normalized values -> trimmed weighted mean.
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

    // Stage 4: ratio-preserving rescale, best player = 100.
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
