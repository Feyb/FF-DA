import { inject } from "@angular/core";
import { patchState, signalStore, withMethods, withState } from "@ngrx/signals";
import { AnthropicClientService } from "../../core/services/ai/anthropic-client.service";
import {
  buildNewsSummaryMessages,
  buildNewsSummarySystemBlocks,
  NEWS_SUMMARY_MAX_TOKENS,
} from "../../core/services/ai/ai-prompts";
import { AiSettingsStore } from "../../core/services/ai/ai-settings.store";
import { AiUsageStore } from "../../core/services/ai/ai-usage.store";
import { PlayerCatalogService } from "../../core/services/player-catalog.service";
import { NewsFollowStore } from "../../core/state/news-follow.store";
import { NewsStore } from "../../core/state/news.store";
import { buildNewsSummaryContext } from "./news-summary.util";

export type NewsSummaryStatus = "idle" | "streaming" | "done" | "error";

interface NewsSummaryState {
  status: NewsSummaryStatus;
  text: string;
  error: string | null;
  /** Player ids sent in the context (for chip rendering). */
  contextIds: string[];
  generatedAt: number | null;
}

/** "Summarize my news" — one streamed Claude answer over the followed-news context. */
export const NewsSummaryStore = signalStore(
  withState<NewsSummaryState>({
    status: "idle",
    text: "",
    error: null,
    contextIds: [],
    generatedAt: null,
  }),
  withMethods(
    (
      store,
      client = inject(AnthropicClientService),
      settings = inject(AiSettingsStore),
      usage = inject(AiUsageStore),
      news = inject(NewsStore),
      follow = inject(NewsFollowStore),
      catalog = inject(PlayerCatalogService),
    ) => {
      let controller: AbortController | null = null;

      return {
        async summarize(): Promise<void> {
          if (store.status() === "streaming" || !settings.isConfigured()) return;
          const context = buildNewsSummaryContext({
            items: news.relevantItems(),
            followedPlayerIds: follow.followedPlayerIds(),
            followedTeams: [...follow.followedTeams()],
            auto: follow.auto(),
            starred: follow.starredPlayers(),
            info: (id) => catalog.info(id),
            now: Date.now(),
          });
          if (context.articles.length === 0) {
            patchState(store, {
              status: "done",
              text: "No news for the players and teams you follow in the last 7 days.",
              error: null,
              contextIds: [],
              generatedAt: Date.now(),
            });
            return;
          }

          controller?.abort();
          const own = new AbortController();
          controller = own;
          const model = settings.model();
          patchState(store, {
            status: "streaming",
            text: "",
            error: null,
            contextIds: context.players.map((p) => p.id),
            generatedAt: Date.now(),
          });

          const events = client.stream(
            {
              system: buildNewsSummarySystemBlocks(),
              messages: buildNewsSummaryMessages(JSON.stringify(context)),
              maxTokens: NEWS_SUMMARY_MAX_TOKENS,
            },
            own.signal,
          );
          for await (const event of events) {
            if (controller !== own) return;
            if (event.type === "text") {
              patchState(store, { text: store.text() + event.delta });
            } else if (event.type === "done") {
              usage.record(model, event.usage);
              patchState(store, { status: "done" });
            } else {
              patchState(store, {
                status: event.error.kind === "aborted" && store.text() ? "done" : "error",
                error: event.error.message,
              });
            }
          }
        },

        stop(): void {
          controller?.abort();
        },

        clear(): void {
          controller?.abort();
          controller = null;
          patchState(store, { status: "idle", text: "", error: null, contextIds: [] });
        },
      };
    },
  ),
);
