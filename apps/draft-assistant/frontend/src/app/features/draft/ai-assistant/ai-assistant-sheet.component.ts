import { ChangeDetectionStrategy, Component } from "@angular/core";
import { injectOverlayClose } from "@/shared/overlay-close";
import { AiAssistantPanelComponent } from "./ai-assistant-panel.component";

/** Mobile (< 960 px) container: the AI Assistant panel inside a bottom Zard sheet. */
@Component({
  selector: "app-ai-assistant-sheet",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AiAssistantPanelComponent],
  template: `<app-ai-assistant-panel [showTitle]="true" (playerSelected)="close()" />`,
  styles: `
    :host {
      display: block;
      padding: 0.5rem 0.75rem 0.75rem;
      overflow-y: auto;
    }
  `,
})
export class AiAssistantSheetComponent {
  protected readonly close = injectOverlayClose();
}
