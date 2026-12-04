import { ChangeDetectionStrategy, Component, Injector, inject } from "@angular/core";
import { ZardButtonComponent } from "@/shared/components/button";
import { NgIcon } from "@ng-icons/core";
import { AiSettingsStore } from "../../../core/services/ai/ai-settings.store";
import { openAiSettingsDialog } from "../../../shared/components/ai-settings-dialog";

/** "Set up AI" card shown while no BYOK key is configured (dismissible). */
@Component({
  selector: "app-ai-setup-card",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ZardButtonComponent, NgIcon],
  styleUrl: "./ai-setup-card.component.scss",
  template: `
    <div class="ai-setup" role="region" aria-label="Set up AI">
      <ng-icon class="ai-setup-icon" aria-hidden="true" name="lucideSparkles" />
      <p class="ai-setup-copy">
        Get natural-language pick explanations and a draft chat with your own Anthropic API key.
      </p>
      <div class="ai-setup-actions">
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
