import { ChangeDetectionStrategy, Component, inject, signal } from "@angular/core";
import { NgIcon } from "@ng-icons/core";
import { ZardButtonComponent } from "@/shared/components/button";
import { ZardDialogCloseDirective } from "@/shared/components/dialog";
import { ZardInputComponent } from "@/shared/components/input";
import { ZardNativeSelectDirective } from "@/shared/components/native-select";
import { ZardSpinnerComponent } from "@/shared/components/spinner";
import { AiSettingsStore } from "../../../core/services/ai/ai-settings.store";
import {
  AiUsageStore,
  AiUsageTotals,
  formatAiCost,
} from "../../../core/services/ai/ai-usage.store";
import { AnthropicClientService } from "../../../core/services/ai/anthropic-client.service";
import { AI_MODELS, AiError, AiModel } from "../../../core/services/ai/ai.types";

type TestState =
  | { status: "idle" }
  | { status: "testing" }
  | { status: "ok" }
  | { status: "error"; error: AiError };

export const ANTHROPIC_KEYS_URL = "https://console.anthropic.com/settings/keys";

@Component({
  selector: "app-ai-settings-dialog",
  templateUrl: "./ai-settings-dialog.component.html",
  styleUrl: "./ai-settings-dialog.component.scss",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgIcon,
    ZardButtonComponent,
    ZardDialogCloseDirective,
    ZardInputComponent,
    ZardNativeSelectDirective,
    ZardSpinnerComponent,
  ],
})
export class AiSettingsDialogComponent {
  protected readonly settings = inject(AiSettingsStore);
  protected readonly usage = inject(AiUsageStore);
  private readonly client = inject(AnthropicClientService);

  protected readonly models = AI_MODELS;
  protected readonly keysUrl = ANTHROPIC_KEYS_URL;
  protected readonly showKey = signal(false);
  protected readonly testState = signal<TestState>({ status: "idle" });

  protected onKeyInput(event: Event): void {
    const value = (event.target as HTMLInputElement | null)?.value ?? "";
    this.settings.setApiKey(value);
    this.testState.set({ status: "idle" });
  }

  protected onModelSelect(event: Event): void {
    const value = (event.target as HTMLSelectElement | null)?.value;
    if (value) this.onModelChange(value as AiModel);
  }

  protected onModelChange(model: AiModel): void {
    this.settings.setModel(model);
    this.testState.set({ status: "idle" });
  }

  protected forgetKey(): void {
    this.settings.forgetKey();
    this.testState.set({ status: "idle" });
  }

  /** Send a 1-token request ("ping") to verify the key. */
  protected async testKey(): Promise<void> {
    if (!this.settings.apiKey() || this.testState().status === "testing") return;
    this.testState.set({ status: "testing" });
    const controller = new AbortController();
    const model = this.settings.model();
    let result: TestState = { status: "ok" };
    for await (const event of this.client.stream(
      { messages: [{ role: "user", content: "ping" }], maxTokens: 1, model },
      controller.signal,
    )) {
      if (event.type === "done") {
        this.usage.record(model, event.usage);
        result = { status: "ok" };
      } else if (event.type === "error") {
        result = { status: "error", error: event.error };
      }
    }
    this.testState.set(result);
  }

  protected cost(totals: AiUsageTotals): string {
    return formatAiCost(totals.costUsd);
  }
}
