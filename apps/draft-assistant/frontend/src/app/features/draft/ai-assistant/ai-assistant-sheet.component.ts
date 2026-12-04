import { ChangeDetectionStrategy, Component, inject } from "@angular/core";
import { MatBottomSheetRef } from "@angular/material/bottom-sheet";
import { AiAssistantPanelComponent } from "./ai-assistant-panel.component";

/** Mobile (< 960 px) container: the AI Assistant panel inside a MatBottomSheet. */
@Component({
  selector: "app-ai-assistant-sheet",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AiAssistantPanelComponent],
  template: `<app-ai-assistant-panel [showTitle]="true" (playerSelected)="close()" />`,
  styles: `
    :host {
      display: block;
      padding: 0.5rem 0 0.75rem;
    }
  `,
})
export class AiAssistantSheetComponent {
  private readonly sheetRef = inject(MatBottomSheetRef<AiAssistantSheetComponent>);

  protected close(): void {
    this.sheetRef.dismiss();
  }
}
