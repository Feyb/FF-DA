import { signal } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { StorageService } from "../../../core/services/storage.service";
import { AnthropicClientService } from "../../../core/services/ai/anthropic-client.service";
import { AiSettingsStore } from "../../../core/services/ai/ai-settings.store";
import { AiUsageStore } from "../../../core/services/ai/ai-usage.store";
import type { AiRequest, AiStreamEvent } from "../../../core/services/ai/ai.types";
import { AI_ERROR_MESSAGES } from "../../../core/services/ai/ai.types";
import type { DraftPlayerRow } from "../../../core/models";
import { DraftStore } from "../draft.store";
import { AiAssistantStore } from "./ai-assistant.store";

class ControlledStream {
  private queue: (AiStreamEvent | null)[] = [];
  private wake: (() => void) | null = null;

  constructor(readonly signal: AbortSignal) {
    signal.addEventListener("abort", () => {
      this.push({ type: "error", error: { kind: "aborted", message: AI_ERROR_MESSAGES.aborted } });
      this.end();
    });
  }

  push(event: AiStreamEvent): void {
    this.queue.push(event);
    this.wake?.();
  }

  end(): void {
    this.queue.push(null);
    this.wake?.();
  }

  async *iterate(): AsyncIterable<AiStreamEvent> {
    for (;;) {
      if (this.queue.length === 0) {
        await new Promise<void>((resolve) => (this.wake = resolve));
        this.wake = null;
        continue;
      }
      const next = this.queue.shift();
      if (next === null || next === undefined) return;
      yield next;
    }
  }
}

class FakeClient {
  readonly requests: AiRequest[] = [];
  readonly streams: ControlledStream[] = [];

  stream(request: AiRequest, signal: AbortSignal): AsyncIterable<AiStreamEvent> {
    this.requests.push(request);
    const stream = new ControlledStream(signal);
    this.streams.push(stream);
    return stream.iterate();
  }

  get last(): ControlledStream {
    return this.streams[this.streams.length - 1];
  }
}

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

const USAGE = {
  input_tokens: 100,
  output_tokens: 20,
  cache_read_input_tokens: 0,
  cache_creation_input_tokens: 0,
};

function row(id: string): DraftPlayerRow {
  return {
    playerId: id,
    fullName: `Player ${id}`,
    position: "RB",
    team: "DET",
    age: 23,
    combinedTier: 1,
    weightedCompositeScore: 90,
    pAvailAtNext: 0.2,
    injuryStatus: null,
  } as DraftPlayerRow;
}

describe("AiAssistantStore", () => {
  let client: FakeClient;
  let store: InstanceType<typeof AiAssistantStore>;
  let selectedDraftId: ReturnType<typeof signal<string | null>>;

  beforeEach(() => {
    client = new FakeClient();
    selectedDraftId = signal<string | null>("draft-1");
    const rows = [row("1"), row("2")];
    const draftStoreFake = {
      selectedDraftId,
      selectedDraft: signal(null),
      enrichedRows: signal(rows),
      rows: signal(rows),
      nextPickNumber: signal(7),
      userNextPickNumber: signal(10),
      isUserOnClock: signal(false),
      myRosterRows: signal([]),
      positionalNeeds: signal([{ position: "RB", configured: 2, filled: 0, remaining: 2 }]),
      smartNeeds: signal({ active: false, needs: [], beforeDraft: [] }),
      recommendations: signal(rows.map((r) => ({ playerId: r.playerId }))),
      pickedPlayerIds: signal(new Set<string>()),
      rookiesOnly: signal(false),
      preparedBoard: signal({ adp: new Map([["1", 5]]) }),
      wcsSignalsByPlayer: signal(new Map()),
      wcsExplanationByPlayer: signal(new Map()),
      draftMode: signal("startup"),
      likelyPicks: signal([
        {
          pickNo: 7,
          round: 1,
          slot: 7,
          rosterId: 3,
          managerId: "user-id-3",
          isOnClock: true,
          draftCount: 4,
          players: [{ playerId: "2", chance: 0.3, reason: "Took him in 3 of 4 drafts" }],
        },
      ]),
      selectDetailPlayer: () => undefined,
    };
    const storage = jasmine.createSpyObj<StorageService>("StorageService", [
      "getItem",
      "setItem",
      "removeItem",
      "getRawItem",
      "setRawItem",
    ]);
    storage.getItem.and.returnValue(null);
    storage.getRawItem.and.returnValue(null);

    TestBed.configureTestingModule({
      providers: [
        { provide: StorageService, useValue: storage },
        { provide: AnthropicClientService, useValue: client },
        { provide: DraftStore, useValue: draftStoreFake },
        AiAssistantStore,
      ],
    });
    TestBed.inject(AiSettingsStore).setApiKey("sk-ant-test");
    store = TestBed.inject(AiAssistantStore);
  });

  it("send → streaming → done", async () => {
    const done = store.send("Who should I take next?");
    await tick();
    expect(store.isStreaming()).toBeTrue();
    expect(store.messages().map((m) => m.role)).toEqual(["user", "assistant"]);
    expect(store.messages()[1].status).toBe("streaming");
    expect(store.messages()[1].contextIds).toEqual(["1", "2"]);

    client.last.push({ type: "text", delta: "Take " });
    client.last.push({ type: "text", delta: "[[Player 1|1]]." });
    await tick();
    expect(store.messages()[1].text).toBe("Take [[Player 1|1]].");
    expect(store.isStreaming()).toBeTrue();

    client.last.push({ type: "done", usage: USAGE });
    client.last.end();
    await done;
    expect(store.messages()[1].status).toBe("done");
    expect(store.isStreaming()).toBeFalse();
    expect(TestBed.inject(AiUsageStore).session().requests).toBe(1);
  });

  it("builds the request: cached system prompt, context block + question, chat max_tokens", async () => {
    void store.send("Any fallers worth grabbing?");
    await tick();
    const request = client.requests[0];
    expect(request.maxTokens).toBe(800);
    expect(request.system?.[0].cache_control).toEqual({ type: "ephemeral" });
    const content = request.messages[0].content as { text: string }[];
    expect(content[0].text).toMatch(/^<draft_context>\{.*\}<\/draft_context>$/);
    expect(content[1].text).toBe("Any fallers worth grabbing?");
    client.last.end();
  });

  it("REQ-AI-23, REQ-AI-24: sends the likely picks and explains their chances", async () => {
    void store.send("Will he still be there?");
    await tick();
    const request = client.requests[0];
    const content = request.messages[0].content as { text: string }[];
    expect(content[0].text).toContain(
      '"likelyPicks":[{"pick":7,"slot":7,"drafts":4,"players":[{"id":"2","name":"Player 2","pos":"RB","chance":0.3}]}]',
    );
    expect(content[0].text).not.toContain("user-id-3");
    expect(request.system?.[0].text).toContain("likelyPicks");
    client.last.end();
  });

  it("uses the Why-this-pick template and 450 max_tokens", async () => {
    void store.explainPick("2", "Player 2");
    await tick();
    const request = client.requests[0];
    expect(request.maxTokens).toBe(450);
    const content = request.messages[0].content as { text: string }[];
    expect(content[1].text).toBe(
      "Why is [[Player 2|2]] recommended at pick 7? Compare briefly with the best alternative.",
    );
    expect(content[0].text).toContain('"focusPlayerId":"2"');
    client.last.end();
  });

  it("abort stops the stream and marks an empty reply as error", async () => {
    const done = store.send("Q");
    await tick();
    store.abort();
    await done;
    const reply = store.messages()[1];
    expect(reply.status).toBe("error");
    expect(reply.error?.kind).toBe("aborted");
    expect(store.isStreaming()).toBeFalse();
  });

  it("abort keeps partial text as a finished reply", async () => {
    const done = store.send("Q");
    await tick();
    client.last.push({ type: "text", delta: "Partial" });
    await tick();
    store.abort();
    await done;
    expect(store.messages()[1].status).toBe("done");
    expect(store.messages()[1].text).toBe("Partial");
  });

  it("maps stream errors onto the assistant message", async () => {
    const done = store.send("Q");
    await tick();
    client.last.push({
      type: "error",
      error: { kind: "rate_limit", message: AI_ERROR_MESSAGES.rate_limit },
    });
    client.last.end();
    await done;
    expect(store.messages()[1].status).toBe("error");
    expect(store.messages()[1].error).toEqual({
      kind: "rate_limit",
      message: AI_ERROR_MESSAGES.rate_limit,
    });
  });

  it("retry re-sends the failed question", async () => {
    const first = store.send("Retry me");
    await tick();
    client.last.push({ type: "error", error: { kind: "unknown", message: "x" } });
    client.last.end();
    await first;
    const failedId = store.messages()[1].id;

    const second = store.retry(failedId);
    await tick();
    expect(client.requests.length).toBe(2);
    expect(store.messages().length).toBe(2);
    expect(store.messages()[0].text).toBe("Retry me");
    client.last.push({ type: "done", usage: USAGE });
    client.last.end();
    await second;
    expect(store.messages()[1].status).toBe("done");
  });

  it("allows only one request in flight", async () => {
    void store.send("First");
    await tick();
    await store.send("Second");
    expect(client.requests.length).toBe(1);
    expect(store.messages().length).toBe(2);
    client.last.end();
  });

  it("caps history at the last 6 turns, context only on the newest user turn", async () => {
    for (let i = 1; i <= 5; i++) {
      const done = store.send(`Q${i}`);
      await tick();
      client.last.push({ type: "text", delta: `A${i}` });
      client.last.push({ type: "done", usage: USAGE });
      client.last.end();
      await done;
    }
    void store.send("Q6");
    await tick();
    const messages = client.requests.at(-1)!.messages;
    expect(messages.length).toBe(7);
    expect(messages.slice(0, 6).map((m) => m.content)).toEqual([
      "Q3",
      "A3",
      "Q4",
      "A4",
      "Q5",
      "A5",
    ]);
    expect(messages.slice(0, 6).every((m) => typeof m.content === "string")).toBeTrue();
    const newest = messages[6].content as { text: string }[];
    expect(newest[0].text).toContain("<draft_context>");
    client.last.end();
  });

  it("does nothing without a configured key", async () => {
    TestBed.inject(AiSettingsStore).forgetKey();
    await store.send("Q");
    expect(client.requests.length).toBe(0);
    expect(store.messages().length).toBe(0);
  });

  it("clear empties the conversation", async () => {
    const done = store.send("Q");
    await tick();
    client.last.push({ type: "done", usage: USAGE });
    client.last.end();
    await done;
    store.clear();
    expect(store.messages()).toEqual([]);
  });

  it("resets when the selected draft changes", async () => {
    const done = store.send("Q");
    await tick();
    client.last.push({ type: "done", usage: USAGE });
    client.last.end();
    await done;
    expect(store.messages().length).toBe(2);

    selectedDraftId.set("draft-2");
    TestBed.tick();
    expect(store.messages()).toEqual([]);
  });

  it("openPanel expands the panel and bumps the open request counter", () => {
    const before = store.openRequestSeq();
    store.openPanel();
    expect(store.panelExpanded()).toBeTrue();
    expect(store.openRequestSeq()).toBe(before + 1);
  });
});
