import { ChangeDetectionStrategy, Component, Injector, inject } from "@angular/core";
import { ZardButtonComponent } from "@/shared/components/button";
import { NgIcon } from "@ng-icons/core";
import { AiSettingsStore } from "../../../core/services/ai/ai-settings.store";
import { openAiSettingsDialog } from "../../../shared/components/ai-settings-dialog";

@Component({
  selector: "app-ai-setup-card",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ZardButtonComponent, NgIcon],
  template: `
    <div
      class="flex items-center gap-2 flex-wrap px-3 py-2 border border-dashed rounded-md"
      role="region"
      aria-label="Set up AI"
    >
      <ng-icon class="text-primary shrink-0" aria-hidden="true" name="lucideSparkles" />
      <p class="flex-[1_1_12rem] text-[0.8125rem] text-ink-muted">
        Get natural-language pick explanations and a draft chat with your own Anthropic API key.
      </p>
      <div class="flex items-center gap-1">
        <button z-button zType="outline" zSize="sm" type="button" (click)="openSettings()">
          Set up AI
        </button>
        <button
          z-button
          zType="ghost"
          zSize="icon-sm"
          type="button"
          aria-label="Dismiss AI setup"
          (click)="settings.dismissSetup()"
        >
          <ng-icon name="lucideX" />
        </button>
      </div>
    </div>
  `,
})
export class AiSetupCardComponent {
  protected readonly settings = inject(AiSettingsStore);
  private readonly injector = inject(Injector);

  protected openSettings(): void {
    void openAiSettingsDialog(this.injector);
  }
}
