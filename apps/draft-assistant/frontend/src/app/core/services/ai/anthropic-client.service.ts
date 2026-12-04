import { Injectable, InjectionToken, inject } from "@angular/core";
import { AiSettingsStore } from "./ai-settings.store";
import {
  AI_ERROR_MESSAGES,
  AiError,
  AiErrorKind,
  AiRequest,
  AiStreamEvent,
  AiUsage,
} from "./ai.types";

/** Delay before the single automatic retry on `overloaded`. */
export const OVERLOADED_RETRY_DELAY_MS = 2000;

/** Minimal surface of the SDK client used here (lets tests inject a fake). */
export interface AnthropicLike {
  messages: {
    stream(
      body: Record<string, unknown>,
      options?: { signal?: AbortSignal },
    ): AsyncIterable<unknown> & { finalMessage(): Promise<{ usage?: Partial<AiUsage> | null }> };
  };
}

export type AnthropicFactory = (apiKey: string) => Promise<AnthropicLike>;

/**
 * Creates the SDK client. Browser-direct with the user's own key (BYOK).
 * The SDK is imported lazily so it stays out of the initial bundle.
 */
export const ANTHROPIC_CLIENT_FACTORY = new InjectionToken<AnthropicFactory>(
  "ANTHROPIC_CLIENT_FACTORY",
  {
    providedIn: "root",
    factory: () => async (apiKey: string) => {
      const { default: Anthropic } = await import("@anthropic-ai/sdk");
      return new Anthropic({
        apiKey,
        dangerouslyAllowBrowser: true,
        // Retries are handled here: one retry on `overloaded` only.
        maxRetries: 0,
      }) as unknown as AnthropicLike;
    },
  },
);

function aiError(kind: AiErrorKind): AiError {
  return { kind, message: AI_ERROR_MESSAGES[kind] };
}

interface SdkErrorShape {
  name?: unknown;
  status?: unknown;
  type?: unknown;
}

/**
 * Map an SDK / fetch error to an AiError kind. Duck-typed on the SDK's stable
 * `name` / `status` / `type` fields so the SDK itself can stay lazily loaded.
 */
export function mapAnthropicError(error: unknown, signal?: AbortSignal): AiError {
  if (signal?.aborted) return aiError("aborted");
  const e = (error !== null && typeof error === "object" ? error : {}) as SdkErrorShape;
  if (e.name === "APIUserAbortError" || e.name === "AbortError") return aiError("aborted");
  if (e.name === "APIConnectionError" || e.name === "APIConnectionTimeoutError") {
    return aiError("network");
  }
  switch (e.status) {
    case 401:
      return aiError("invalid_key");
    case 403:
      return aiError("permission");
    case 429:
      return aiError("rate_limit");
    case 503:
    case 529:
      return aiError("overloaded");
  }
  // Mid-stream SSE errors carry no HTTP status, only the error type.
  switch (e.type) {
    case "authentication_error":
      return aiError("invalid_key");
    case "permission_error":
      return aiError("permission");
    case "rate_limit_error":
      return aiError("rate_limit");
    case "overloaded_error":
      return aiError("overloaded");
  }
  if (error instanceof TypeError) return aiError("network");
  return aiError("unknown");
}

function toUsage(usage: Partial<AiUsage> | null | undefined): AiUsage {
  return {
    input_tokens: usage?.input_tokens ?? 0,
    output_tokens: usage?.output_tokens ?? 0,
    cache_read_input_tokens: usage?.cache_read_input_tokens ?? 0,
    cache_creation_input_tokens: usage?.cache_creation_input_tokens ?? 0,
  };
}

function isTextDelta(event: unknown): event is { delta: { type: "text_delta"; text: string } } {
  if (event === null || typeof event !== "object") return false;
  const e = event as { type?: unknown; delta?: { type?: unknown; text?: unknown } };
  return (
    e.type === "content_block_delta" &&
    e.delta?.type === "text_delta" &&
    typeof e.delta.text === "string"
  );
}

function delay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(done, ms);
    function done(): void {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    }
    signal.addEventListener("abort", done);
  });
}

/** Thin streaming wrapper around the Anthropic SDK, called directly from the browser. */
@Injectable({ providedIn: "root" })
export class AnthropicClientService {
  private readonly settings = inject(AiSettingsStore);
  private readonly factory = inject(ANTHROPIC_CLIENT_FACTORY);

  /** Overridable in tests. */
  retryDelayMs = OVERLOADED_RETRY_DELAY_MS;

  private client: Promise<AnthropicLike> | null = null;
  private clientKey: string | null = null;

  /** Lazily create the client; recreate when the key changes. */
  private getClient(): Promise<AnthropicLike> | null {
    const apiKey = this.settings.apiKey();
    if (!apiKey) {
      this.client = null;
      this.clientKey = null;
      return null;
    }
    if (!this.client || this.clientKey !== apiKey) {
      this.client = this.factory(apiKey);
      this.clientKey = apiKey;
    }
    return this.client;
  }

  async *stream(request: AiRequest, signal: AbortSignal): AsyncIterable<AiStreamEvent> {
    const clientPromise = this.getClient();
    if (!clientPromise) {
      yield { type: "error", error: aiError("invalid_key") };
      return;
    }
    let client: AnthropicLike;
    try {
      client = await clientPromise;
    } catch (error) {
      // e.g. the lazy SDK chunk failed to load (offline).
      this.client = null;
      yield { type: "error", error: mapAnthropicError(error, signal) };
      return;
    }

    const body: Record<string, unknown> = {
      model: request.model ?? this.settings.model(),
      max_tokens: request.maxTokens,
      messages: request.messages,
    };
    if (request.system) body["system"] = request.system;

    for (let attempt = 0; ; attempt++) {
      let emittedText = false;
      try {
        const stream = client.messages.stream(body, { signal });
        for await (const event of stream) {
          if (isTextDelta(event)) {
            emittedText = true;
            yield { type: "text", delta: event.delta.text };
          }
        }
        const final = await stream.finalMessage();
        yield { type: "done", usage: toUsage(final.usage) };
        return;
      } catch (error) {
        const mapped = mapAnthropicError(error, signal);
        if (mapped.kind === "overloaded" && attempt === 0 && !emittedText) {
          await delay(this.retryDelayMs, signal);
          if (!signal.aborted) continue;
          yield { type: "error", error: aiError("aborted") };
          return;
        }
        yield { type: "error", error: mapped };
        return;
      }
    }
  }
}
