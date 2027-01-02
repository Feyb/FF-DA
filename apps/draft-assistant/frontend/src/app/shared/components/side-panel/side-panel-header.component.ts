import { ChangeDetectionStrategy, Component, inject } from "@angular/core";
import { NgIcon } from "@ng-icons/core";

import { ZardButtonComponent } from "@/shared/components/button";
import { ZardSidebarImports } from "@/shared/components/sidebar";

import { SidePanelService } from "./side-panel.service";

@Component({
  selector: "app-side-panel-header",
  imports: [NgIcon, ZardButtonComponent, ZardSidebarImports],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: "block shrink-0" },
  template: `
    <div z-sidebar-header>
      <div class="flex items-center gap-3 p-2">
        <ng-content />
        <button
          type="button"
          z-button
          zType="ghost"
          zSize="icon-sm"
          class="ms-auto self-start"
          [attr.aria-label]="'Close ' + panel.label()"
          (click)="panel.requestClose()"
        >
          <ng-icon name="lucideX" />
        </button>
      </div>
      <ng-content select="[panelHeaderExtra]" />
    </div>
    <z-sidebar-separator class="data-[orientation=horizontal]:w-auto" />
  `,
})
export class SidePanelHeaderComponent {
  protected readonly panel = inject(SidePanelService);
}
