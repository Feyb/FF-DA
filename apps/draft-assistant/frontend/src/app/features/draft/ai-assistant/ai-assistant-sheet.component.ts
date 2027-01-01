import { ChangeDetectionStrategy, Component } from "@angular/core";
import { injectOverlayClose } from "@/shared/overlay-close";
import { AiAssistantPanelComponent } from "./ai-assistant-panel.component";

@Component({
  selector: "app-ai-assistant-sheet",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AiAssistantPanelComponent],
  template: `<app-ai-assistant-panel [showTitle]="true" (playerSelected)="close()" />`,
  host: { class: "block overflow-y-auto px-3 pt-2 pb-3" },
})
export class AiAssistantSheetComponent {
  protected readonly close = injectOverlayClose();
}
