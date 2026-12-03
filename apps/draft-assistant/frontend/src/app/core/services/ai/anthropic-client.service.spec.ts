import { TestBed } from "@angular/core/testing";
import { APIConnectionError, APIError, APIUserAbortError } from "@anthropic-ai/sdk";
import { StorageService } from "../storage.service";
import { AiSettingsStore } from "./ai-settings.store";
import {
  ANTHROPIC_CLIENT_FACTORY,
  AnthropicClientService,
  AnthropicLike,
  mapAnthropicError,
} from "./anthropic-client.service";
import type { AiStreamEvent } from "./ai.types";

function apiError(status: number, type = "api_error"): APIError {
  return APIError.generate(
    status,
    { type: "error", error: { type, message: "boom" } },
    "boom",
    new Headers(),
  );
}

type Script = { error: unknown } | { deltas: string[] };

/** Fake SDK client: each call to messages.stream consumes the next script entry. */
function fakeClient(scripts: Script[]): AnthropicLike & { calls: Record<string, unknown>[] } {
  const calls: Record<string, unknown>[] = [];
  return {
    calls,
    messages: {
      stream(body: Record<string, unknown>) {
        calls.push(body);
        const script = scripts[Math.min(calls.length - 1, scripts.length - 1)];
        return {
          async *[Symbol.asyncIterator]() {
            if ("error" in script) throw script.error;
            for (const text of script.deltas) {
              yield { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } };
            }
          },
          finalMessage: async () => ({
            usage: {
              input_tokens: 10,
              output_tokens: 5,
              cache_read_input_tokens: 2,
              cache_creation_input_tokens: null,
            },
          }),
        } as unknown as ReturnType<AnthropicLike["messages"]["stream"]>;
      },
    },
  };
}

async function collect(iterable: AsyncIterable<AiStreamEvent>): Promise<AiStreamEvent[]> {
  const out: AiStreamEvent[] = [];
  for await (const event of iterable) out.push(event);
  return out;
}

describe("mapAnthropicError", () => {
  it("maps HTTP status codes to error kinds", () => {
    expect(mapAnthropicError(apiError(401)).kind).toBe("invalid_key");
    expect(mapAnthropicError(apiError(403)).kind).toBe("permission");
    expect(mapAnthropicError(apiError(429)).kind).toBe("rate_limit");
    expect(mapAnthropicError(apiError(529)).kind).toBe("overloaded");
    expect(mapAnthropicError(apiError(503)).kind).toBe("overloaded");
    expect(mapAnthropicError(apiError(500)).kind).toBe("unknown");
    expect(mapAnthropicError(apiError(400)).kind).toBe("unknown");
  });

  it("maps mid-stream SSE errors by type", () => {
    // Mirrors how the SDK's SSE decoder throws an `event: error` frame.
    const sse = new APIError(
      undefined,
      { type: "error", error: { type: "overloaded_error", message: "Overloaded" } },
      undefined,
      new Headers(),
      "overloaded_error",
    );
    expect(mapAnthropicError(sse).kind).toBe("overloaded");
  });

  it("maps network, abort and unknown errors", () => {
    expect(mapAnthropicError(new APIConnectionError({ message: undefined })).kind).toBe("network");
    expect(mapAnthropicError(new TypeError("Failed to fetch")).kind).toBe("network");
    expect(mapAnthropicError(new APIUserAbortError()).kind).toBe("aborted");
    const controller = new AbortController();
    controller.abort();
    expect(mapAnthropicError(apiError(500), controller.signal).kind).toBe("aborted");
    expect(mapAnthropicError(new Error("weird")).kind).toBe("unknown");
  });

  it("provides a short user-facing message", () => {
    expect(mapAnthropicError(apiError(401)).message.length).toBeGreaterThan(0);
  });
});

describe("AnthropicClientService", () => {
  let factorySpy: jasmine.Spy;
  let client: ReturnType<typeof fakeClient>;

  function setup(scripts: Script[], apiKey: string | null = "sk-ant-test"): AnthropicClientService {
    client = fakeClient(scripts);
    factorySpy = jasmine.createSpy("factory").and.callFake(async () => client);
    const storage = jasmine.createSpyObj<StorageService>("StorageService", [
      "getItem",
      "setItem",
      "removeItem",
    ]);
    storage.getItem.and.returnValue(null);
    TestBed.configureTestingModule({
      providers: [
        { provide: StorageService, useValue: storage },
        { provide: ANTHROPIC_CLIENT_FACTORY, useValue: factorySpy },
      ],
    });
    TestBed.inject(AiSettingsStore).setApiKey(apiKey);
    const service = TestBed.inject(AnthropicClientService);
    service.retryDelayMs = 0;
    return service;
  }

  it("streams text deltas then done with usage", async () => {
    const service = setup([{ deltas: ["Hel", "lo"] }]);
    const events = await collect(
      service.stream(
        { messages: [{ role: "user", content: "hi" }], maxTokens: 50 },
        new AbortController().signal,
      ),
    );
    expect(events).toEqual([
      { type: "text", delta: "Hel" },
      { type: "text", delta: "lo" },
      {
        type: "done",
        usage: {
          input_tokens: 10,
          output_tokens: 5,
          cache_read_input_tokens: 2,
          cache_creation_input_tokens: 0,
        },
      },
    ]);
    expect(client.calls[0]["model"]).toBe("claude-haiku-5-5");
    expect(client.calls[0]["max_tokens"]).toBe(50);
  });

  it("reports invalid_key without a key and never creates a client", async () => {
    const service = setup([{ deltas: [] }], null);
    const events = await collect(
      service.stream({ messages: [], maxTokens: 1 }, new AbortController().signal),
    );
    expect(events).toEqual([
      { type: "error", error: jasmine.objectContaining({ kind: "invalid_key" }) },
    ]);
    expect(factorySpy).not.toHaveBeenCalled();
  });

  it("recreates the client when the key changes", async () => {
    const service = setup([{ deltas: ["a"] }]);
    const signal = new AbortController().signal;
    await collect(service.stream({ messages: [], maxTokens: 1 }, signal));
    await collect(service.stream({ messages: [], maxTokens: 1 }, signal));
    expect(factorySpy).toHaveBeenCalledTimes(1);
    TestBed.inject(AiSettingsStore).setApiKey("sk-ant-other");
    await collect(service.stream({ messages: [], maxTokens: 1 }, signal));
    expect(factorySpy).toHaveBeenCalledTimes(2);
    expect(factorySpy.calls.mostRecent().args[0]).toBe("sk-ant-other");
  });

  it("retries once on overloaded and then succeeds", async () => {
    const service = setup([{ error: apiError(529) }, { deltas: ["ok"] }]);
    const events = await collect(
      service.stream({ messages: [], maxTokens: 1 }, new AbortController().signal),
    );
    expect(client.calls.length).toBe(2);
    expect(events[0]).toEqual({ type: "text", delta: "ok" });
    expect(events.at(-1)?.type).toBe("done");
  });

  it("gives up after one retry on overloaded", async () => {
    const service = setup([{ error: apiError(529) }, { error: apiError(529) }]);
    const events = await collect(
      service.stream({ messages: [], maxTokens: 1 }, new AbortController().signal),
    );
    expect(client.calls.length).toBe(2);
    expect(events).toEqual([
      { type: "error", error: jasmine.objectContaining({ kind: "overloaded" }) },
    ]);
  });

  for (const [status, kind] of [
    [401, "invalid_key"],
    [403, "permission"],
    [429, "rate_limit"],
    [500, "unknown"],
  ] as const) {
    it(`does not retry on ${status} (${kind})`, async () => {
      const service = setup([{ error: apiError(status) }, { deltas: ["never"] }]);
      const events = await collect(
        service.stream({ messages: [], maxTokens: 1 }, new AbortController().signal),
      );
      expect(client.calls.length).toBe(1);
      expect(events).toEqual([{ type: "error", error: jasmine.objectContaining({ kind }) }]);
    });
  }

  it("waits the configured delay before the retry", async () => {
    const service = setup([{ error: apiError(529) }, { deltas: ["ok"] }]);
    service.retryDelayMs = 30;
    const started = performance.now();
    await collect(service.stream({ messages: [], maxTokens: 1 }, new AbortController().signal));
    expect(performance.now() - started).toBeGreaterThanOrEqual(25);
  });

  it("defaults the retry delay to 2 s", () => {
    TestBed.configureTestingModule({});
    expect(TestBed.inject(AnthropicClientService).retryDelayMs).toBe(2000);
  });
});
