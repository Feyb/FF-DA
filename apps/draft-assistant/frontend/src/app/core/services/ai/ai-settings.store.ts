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
import { AI_MODELS, AiModel, DEFAULT_AI_MODEL } from "./ai.types";

export const AI_SETTINGS_STORAGE_KEY = "ffda.ai.settings";
export const AI_SETUP_DISMISSED_STORAGE_KEY = "ffda.ai.setupDismissed";

interface AiSettingsState {
  apiKey: string | null;
  model: AiModel;
  /** "Set up AI" card dismissed (persisted separately). */
  setupDismissed: boolean;
}

interface PersistedAiSettings {
  apiKey: string | null;
  model: AiModel;
}

function isAiModel(value: unknown): value is AiModel {
  return AI_MODELS.some((m) => m.value === value);
}

/** BYOK settings — the user's Anthropic key and model, stored only in this browser. */
export const AiSettingsStore = signalStore(
  { providedIn: "root" },
  withState<AiSettingsState>({
    apiKey: null,
    model: DEFAULT_AI_MODEL,
    setupDismissed: false,
  }),
  withComputed((store) => ({
    isConfigured: computed(() => {
      const key = store.apiKey();
      return key !== null && key.startsWith("sk-ant-");
    }),
  })),
  withMethods((store, storage = inject(StorageService)) => {
    const persist = (): void => {
      const value: PersistedAiSettings = { apiKey: store.apiKey(), model: store.model() };
      storage.setItem(AI_SETTINGS_STORAGE_KEY, value);
    };
    return {
      setApiKey(apiKey: string | null): void {
        const trimmed = apiKey?.trim() ?? "";
        patchState(store, { apiKey: trimmed.length > 0 ? trimmed : null });
        persist();
      },
      setModel(model: AiModel): void {
        if (!isAiModel(model)) return;
        patchState(store, { model });
        persist();
      },
      /** Remove the key, keep the model. */
      forgetKey(): void {
        patchState(store, { apiKey: null });
        persist();
      },
      dismissSetup(): void {
        patchState(store, { setupDismissed: true });
        storage.setItem(AI_SETUP_DISMISSED_STORAGE_KEY, true);
      },
    };
  }),
  withHooks((store, storage = inject(StorageService)) => ({
    onInit(): void {
      const saved = storage.getItem<Partial<PersistedAiSettings>>(AI_SETTINGS_STORAGE_KEY);
      if (saved) {
        patchState(store, {
          apiKey: typeof saved.apiKey === "string" ? saved.apiKey : null,
          model: isAiModel(saved.model) ? saved.model : DEFAULT_AI_MODEL,
        });
      }
      if (storage.getItem<boolean>(AI_SETUP_DISMISSED_STORAGE_KEY) === true) {
        patchState(store, { setupDismissed: true });
      }
    },
  })),
);
