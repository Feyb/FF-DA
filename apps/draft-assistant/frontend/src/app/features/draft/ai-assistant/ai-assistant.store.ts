import { computed, effect, inject, untracked } from "@angular/core";
import {
  patchState,
  signalStore,
  withComputed,
  withHooks,
  withMethods,
  withState,
} from "@ngrx/signals";
import { AppStore } from "../../../core/state/app.store";
import { AnthropicClientService } from "../../../core/services/ai/anthropic-client.service";
import { AiSettingsStore } from "../../../core/services/ai/ai-settings.store";
import { AiUsageStore } from "../../../core/services/ai/ai-usage.store";
import {
  buildDraftContext,
  rankAiCandidates,
  contextPlayerIds,
  serializeDraftContext,
} from "../../../core/services/ai/ai-context.util";
import {
  buildRequestMessages,
  buildSystemBlocks,
  buildWhyThisPickQuestion,
  CHAT_MAX_TOKENS,
  WHY_THIS_PICK_MAX_TOKENS,
} from "../../../core/services/ai/ai-prompts";
import type { AiDraftContext, AiError } from "../../../core/services/ai/ai.types";
import {
  getSleeperDraftNameLabel,
  isSleeperRookieDraft,
} from "../../../core/adapters/sleeper/sleeper-draft.util";
import { DraftStore } from "../draft.store";

export interface AiMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  status: "streaming" | "done" | "error";
  error?: AiError;
  /** Ids of players in the Draft context sent with this request (Player reference guard). */
  contextIds: string[];
  /** User turns only: focus player for "Why this pick?" (used by Retry). */
  focusPlayerId?: string;
}

interface AiAssistantState {
  messages: AiMessage[];
  /** Desktop sidebar section expanded. */
  panelExpanded: boolean;
  /** Incremented on every openPanel() call so the page can open the mobile sheet. */
  openRequestSeq: number;
}

let messageSeq = 0;
function nextMessageId(): string {
  messageSeq += 1;
  return `ai-msg-${Date.now().toString(36)}-${messageSeq}`;
}

/**
 * Previous completed exchanges (user + assistant text only). Failed or
 * still-streaming exchanges are skipped.
 */
export function completedHistory(
  messages: readonly AiMessage[],
): { role: "user" | "assistant"; text: string }[] {
  const out: { role: "user" | "assistant"; text: string }[] = [];
  for (let i = 0; i < messages.length - 1; i++) {
    const user = messages[i];
    const reply = messages[i + 1];
    if (user.role !== "user" || reply.role !== "assistant") continue;
    if (reply.status !== "done" || reply.text.trim().length === 0) continue;
    out.push({ role: "user", text: user.text }, { role: "assistant", text: reply.text });
    i++;
  }
  return out;
}

/** Draft chat + "Why this pick?" state. Provided in DraftComponent, in-memory only. */
export const AiAssistantStore = signalStore(
  withState<AiAssistantState>({ messages: [], panelExpanded: false, openRequestSeq: 0 }),
  withComputed((store) => ({
    isStreaming: computed(() => store.messages().some((m) => m.status === "streaming")),
  })),
  withMethods(
    (
      store,
      draftStore = inject(DraftStore),
      appStore = inject(AppStore),
      client = inject(AnthropicClientService),
      settings = inject(AiSettingsStore),
      usage = inject(AiUsageStore),
    ) => {
      let controller: AbortController | null = null;

      const updateMessage = (id: string, patch: Partial<AiMessage>): void => {
        patchState(store, {
          messages: store.messages().map((m) => (m.id === id ? { ...m, ...patch } : m)),
        });
      };

      const appendText = (id: string, delta: string): void => {
        patchState(store, {
          messages: store.messages().map((m) => (m.id === id ? { ...m, text: m.text + delta } : m)),
        });
      };

      const buildContext = (focusPlayerId?: string): AiDraftContext => {
        const league = appStore.selectedLeague();
        const draft = draftStore.selectedDraft();
        const rosterPositions = league?.roster_positions ?? [];
        const teamsSetting = Number(draft?.settings?.["teams"]);
        const teams =
          Number.isFinite(teamsSetting) && teamsSetting > 0
            ? teamsSetting
            : (league?.total_rosters ?? 12);
        const leagueType = Number(league?.settings?.["type"]);
        const draftType =
          draft && isSleeperRookieDraft(draft)
            ? "rookie"
            : leagueType === 2
              ? "startup"
              : "redraft";
        const rows = draftStore.enrichedRows();
        return buildDraftContext({
          league: {
            name: league?.name ?? (draft ? getSleeperDraftNameLabel(draft) : "Unknown league"),
            teams,
            superflex: rosterPositions.includes("SUPER_FLEX"),
            rosterPositions,
            draftType,
            draftMode: draftStore.draftMode(),
          },
          currentPick: draftStore.nextPickNumber(),
          userNextPick: draftStore.userNextPickNumber(),
          userOnClock: draftStore.isUserOnClock(),
          myRoster: draftStore.myRosterRows(),
          needs: draftStore.positionalNeeds(),
          positionRanks: draftStore.smartNeeds().active ? draftStore.smartNeeds().needs : undefined,
          recommendedIds: rankAiCandidates({
            recommendedIds: draftStore.recommendations().map((r) => r.playerId),
            rows,
            pickedIds: draftStore.pickedPlayerIds(),
            rookiesOnly: draftStore.rookiesOnly(),
          }),
          rowsById: new Map(rows.map((r) => [r.playerId, r] as const)),
          signalsByPlayer: draftStore.wcsSignalsByPlayer(),
          explanationsByPlayer: draftStore.wcsExplanationByPlayer(),
          focusPlayerId,
        });
      };

      const send = async (question: string, focusPlayerId?: string): Promise<void> => {
        const text = question.trim();
        if (!text || store.isStreaming() || !settings.isConfigured()) return;

        const context = buildContext(focusPlayerId);
        const contextIds = contextPlayerIds(context);
        const history = completedHistory(store.messages());
        const model = settings.model();

        const userMessage: AiMessage = {
          id: nextMessageId(),
          role: "user",
          text,
          status: "done",
          contextIds,
          focusPlayerId,
        };
        const assistantId = nextMessageId();
        patchState(store, {
          messages: [
            ...store.messages(),
            userMessage,
            { id: assistantId, role: "assistant", text: "", status: "streaming", contextIds },
          ],
        });

        const ownController = new AbortController();
        controller = ownController;
        try {
          const events = client.stream(
            {
              system: buildSystemBlocks(),
              messages: buildRequestMessages(history, serializeDraftContext(context), text),
              maxTokens: focusPlayerId ? WHY_THIS_PICK_MAX_TOKENS : CHAT_MAX_TOKENS,
            },
            ownController.signal,
          );
          for await (const event of events) {
            if (event.type === "text") {
              appendText(assistantId, event.delta);
            } else if (event.type === "done") {
              usage.record(model, event.usage);
              updateMessage(assistantId, { status: "done" });
            } else {
              const current = store.messages().find((m) => m.id === assistantId);
              if (event.error.kind === "aborted" && current && current.text.trim().length > 0) {
                updateMessage(assistantId, { status: "done" });
              } else {
                updateMessage(assistantId, { status: "error", error: event.error });
              }
            }
          }
        } finally {
          // A stream that ended without done/error (should not happen) is closed out.
          const current = store.messages().find((m) => m.id === assistantId);
          if (current?.status === "streaming") updateMessage(assistantId, { status: "done" });
          if (controller === ownController) controller = null;
        }
      };

      const abort = (): void => {
        controller?.abort();
      };

      return {
        send,
        abort,
        /** "Why this pick?" for a recommended player. */
        explainPick(playerId: string, name: string): Promise<void> {
          return send(
            buildWhyThisPickQuestion(name, playerId, draftStore.nextPickNumber()),
            playerId,
          );
        },
        /** Re-send the question of a failed assistant message. */
        retry(assistantMessageId: string): Promise<void> {
          const messages = store.messages();
          const index = messages.findIndex((m) => m.id === assistantMessageId);
          const user = index > 0 ? messages[index - 1] : null;
          if (!user || user.role !== "user" || store.isStreaming()) return Promise.resolve();
          patchState(store, {
            messages: messages.filter((_, i) => i !== index && i !== index - 1),
          });
          return send(user.text, user.focusPlayerId);
        },
        clear(): void {
          abort();
          patchState(store, { messages: [] });
        },
        /** Expand the desktop section / open the mobile sheet. */
        openPanel(): void {
          patchState(store, { panelExpanded: true, openRequestSeq: store.openRequestSeq() + 1 });
        },
        setPanelExpanded(panelExpanded: boolean): void {
          patchState(store, { panelExpanded });
        },
      };
    },
  ),
  withHooks((store, draftStore = inject(DraftStore)) => {
    let previousDraftId: string | null | undefined;
    return {
      onInit(): void {
        // Reset the conversation when the selected draft changes.
        effect(() => {
          const draftId = draftStore.selectedDraftId();
          if (previousDraftId !== undefined && draftId !== previousDraftId) {
            untracked(() => store.clear());
          }
          previousDraftId = draftId;
        });
      },
      onDestroy(): void {
        store.abort();
      },
    };
  }),
);
