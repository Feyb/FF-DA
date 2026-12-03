import { TestBed } from "@angular/core/testing";
import { StorageService } from "../storage.service";
import {
  AI_USAGE_STORAGE_KEY,
  AiUsageStore,
  EMPTY_AI_USAGE,
  estimateAiCost,
  formatAiCost,
} from "./ai-usage.store";
import type { AiUsage } from "./ai.types";

const USAGE: AiUsage = {
  input_tokens: 1_000_000,
  output_tokens: 1_000_000,
  cache_read_input_tokens: 1_000_000,
  cache_creation_input_tokens: 1_000_000,
};

class MemoryStorage {
  readonly data = new Map<string, unknown>();
  getItem<T>(key: string): T | null {
    return (this.data.get(key) as T) ?? null;
  }
  setItem(key: string, value: unknown): void {
    this.data.set(key, JSON.parse(JSON.stringify(value)));
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
}

describe("estimateAiCost", () => {
  it("prices Haiku 5.5 incl. cache read/write", () => {
    // 0.10 + 0.50 + 0.01 + 0.125
    expect(estimateAiCost("claude-haiku-5-5", USAGE)).toBeCloseTo(0.735, 10);
  });

  it("prices Sonnet 5.5 incl. cache read/write", () => {
    // 2.00 + 10.00 + 0.10 + 2.50
    expect(estimateAiCost("claude-sonnet-5-5", USAGE)).toBeCloseTo(14.6, 10);
  });

  it("prices a typical small request", () => {
    const usage: AiUsage = {
      input_tokens: 3000,
      output_tokens: 300,
      cache_read_input_tokens: 400,
      cache_creation_input_tokens: 0,
    };
    // (3000*0.10 + 300*0.50 + 400*0.01) / 1e6
    expect(estimateAiCost("claude-haiku-5-5", usage)).toBeCloseTo(0.000454, 12);
  });

  it("formats cost with 4 decimals", () => {
    expect(formatAiCost(0.000454)).toBe("$0.0005");
    expect(formatAiCost(0)).toBe("$0.0000");
  });
});

describe("AiUsageStore", () => {
  let storage: MemoryStorage;

  function createStore(): InstanceType<typeof AiUsageStore> {
    TestBed.configureTestingModule({
      providers: [{ provide: StorageService, useValue: storage }],
    });
    return TestBed.inject(AiUsageStore);
  }

  beforeEach(() => {
    storage = new MemoryStorage();
  });

  it("accumulates session and all-time totals", () => {
    const store = createStore();
    store.record("claude-haiku-5-5", USAGE);
    store.record("claude-sonnet-5-5", USAGE);
    for (const totals of [store.session(), store.allTime()]) {
      expect(totals.requests).toBe(2);
      expect(totals.inputTokens).toBe(2_000_000);
      expect(totals.outputTokens).toBe(2_000_000);
      expect(totals.cacheReadTokens).toBe(2_000_000);
      expect(totals.cacheWriteTokens).toBe(2_000_000);
      expect(totals.costUsd).toBeCloseTo(15.335, 10);
    }
    expect(storage.getItem<{ requests: number }>(AI_USAGE_STORAGE_KEY)?.requests).toBe(2);
  });

  it("loads all-time from storage but starts the session at zero", () => {
    storage.setItem(AI_USAGE_STORAGE_KEY, { ...EMPTY_AI_USAGE, requests: 5, costUsd: 1.5 });
    const store = createStore();
    expect(store.allTime().requests).toBe(5);
    expect(store.session()).toEqual(EMPTY_AI_USAGE);
    store.record("claude-haiku-5-5", USAGE);
    expect(store.allTime().requests).toBe(6);
    expect(store.session().requests).toBe(1);
  });

  it("reset clears all-time only", () => {
    const store = createStore();
    store.record("claude-haiku-5-5", USAGE);
    store.resetAllTime();
    expect(store.allTime()).toEqual(EMPTY_AI_USAGE);
    expect(store.session().requests).toBe(1);
    expect(storage.getItem(AI_USAGE_STORAGE_KEY)).toBeNull();
  });
});
