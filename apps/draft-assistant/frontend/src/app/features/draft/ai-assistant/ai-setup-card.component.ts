import { ChangeDetectionStrategy, Component, Injector, inject } from "@angular/core";
import { MatButtonModule } from "@angular/material/button";
import { MatIconModule } from "@angular/material/icon";
import { AiSettingsStore } from "../../../core/services/ai/ai-settings.store";
import { openAiSettingsDialog } from "../../../shared/components/ai-settings-dialog";

/** "Set up AI" card shown while no BYOK key is configured (dismissible). */
@Component({
  selector: "app-ai-setup-card",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule, MatIconModule],
  styleUrl: "./ai-setup-card.component.scss",
  template: `
    <div class="ai-setup" role="region" aria-label="Set up AI">
      <mat-icon class="ai-setup-icon" aria-hidden="true">auto_awesome</mat-icon>
      <p class="ai-setup-copy">
        Get natural-language pick explanations and a draft chat with your own Anthropic API key.
      </p>
      <div class="ai-setup-actions">
        <button mat-stroked-button type="button" (click)="openSettings()">Set up AI</button>
        <button
          mat-icon-button
          type="button"
          aria-label="Dismiss AI setup"
          (click)="settings.dismissSetup()"
        >
          <mat-icon>close</mat-icon>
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
