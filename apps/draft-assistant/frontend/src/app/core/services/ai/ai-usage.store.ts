import { computed, inject } from "@angular/core";
import {
  patchState,
  signalStore,
  withComputed,
  withHooks,
  withMethods,
  withState,
} from "@ngrx/signals";
import { StorageService } from "../storage.service";
import type { AiModel, AiUsage } from "./ai.types";

export const AI_USAGE_STORAGE_KEY = "ffda.ai.usage";

/** USD per 1M tokens. */
export interface AiModelPricing {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

/**
 * Price table (USD per 1M tokens). Haiku prices apply to prompts ≤ 100k tokens;
 * FF-DA prompts are always below that.
 * Verify against https://platform.claude.com/docs/en/about-claude/pricing when updating models.
 */
export const AI_PRICING: Record<AiModel, AiModelPricing> = {
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
  "claude-sonnet-5-5": { input: 2.0, output: 10.0, cacheRead: 0.1, cacheWrite: 2.5 },
};

export interface AiUsageTotals {
  requests: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costUsd: number;
}

export const EMPTY_AI_USAGE: AiUsageTotals = {
  requests: 0,
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  costUsd: 0,
};

/** Estimated cost in USD of one request. */
export function estimateAiCost(model: AiModel, usage: AiUsage): number {
  const price = AI_PRICING[model];
  return (
    (usage.input_tokens * price.input +
      usage.output_tokens * price.output +
      usage.cache_read_input_tokens * price.cacheRead +
      usage.cache_creation_input_tokens * price.cacheWrite) /
    1_000_000
  );
}

/** `$0.0000` format (4 decimals). */
export function formatAiCost(usd: number): string {
  return `$${usd.toFixed(4)}`;
}

function addUsage(totals: AiUsageTotals, usage: AiUsage, cost: number): AiUsageTotals {
  return {
    requests: totals.requests + 1,
    inputTokens: totals.inputTokens + usage.input_tokens,
    outputTokens: totals.outputTokens + usage.output_tokens,
    cacheReadTokens: totals.cacheReadTokens + usage.cache_read_input_tokens,
    cacheWriteTokens: totals.cacheWriteTokens + usage.cache_creation_input_tokens,
    costUsd: totals.costUsd + cost,
  };
}

function isTotals(value: unknown): value is AiUsageTotals {
  if (value === null || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (Object.keys(EMPTY_AI_USAGE) as (keyof AiUsageTotals)[]).every(
    (k) => typeof v[k] === "number",
  );
}

interface AiUsageState {
  /** Since page load (in memory). */
  session: AiUsageTotals;
  /** Persisted under `ffda.ai.usage`. */
  allTime: AiUsageTotals;
}

/** Cost visibility for BYOK usage: session + all-time token and cost totals. */
export const AiUsageStore = signalStore(
  { providedIn: "root" },
  withState<AiUsageState>({ session: EMPTY_AI_USAGE, allTime: EMPTY_AI_USAGE }),
  withComputed((store) => ({
    sessionCostLabel: computed(() => formatAiCost(store.session().costUsd)),
    allTimeCostLabel: computed(() => formatAiCost(store.allTime().costUsd)),
  })),
  withMethods((store, storage = inject(StorageService)) => ({
    /** Record the final usage of one request. */
    record(model: AiModel, usage: AiUsage): void {
      const cost = estimateAiCost(model, usage);
      const allTime = addUsage(store.allTime(), usage, cost);
      patchState(store, { session: addUsage(store.session(), usage, cost), allTime });
      storage.setItem(AI_USAGE_STORAGE_KEY, allTime);
    },
    /** Reset the persisted all-time totals (session totals are kept). */
    resetAllTime(): void {
      patchState(store, { allTime: EMPTY_AI_USAGE });
      storage.removeItem(AI_USAGE_STORAGE_KEY);
    },
  })),
  withHooks((store, storage = inject(StorageService)) => ({
    onInit(): void {
      const saved = storage.getItem<unknown>(AI_USAGE_STORAGE_KEY);
      if (isTotals(saved)) patchState(store, { allTime: saved });
    },
  })),
);
