import { ChangeDetectionStrategy, Component, inject, signal } from "@angular/core";
import { MatButtonModule } from "@angular/material/button";
import { MatDialogModule } from "@angular/material/dialog";
import { MatFormFieldModule } from "@angular/material/form-field";
import { MatIconModule } from "@angular/material/icon";
import { MatInputModule } from "@angular/material/input";
import { MatProgressSpinnerModule } from "@angular/material/progress-spinner";
import { MatSelectModule } from "@angular/material/select";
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
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressSpinnerModule,
    MatSelectModule,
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
