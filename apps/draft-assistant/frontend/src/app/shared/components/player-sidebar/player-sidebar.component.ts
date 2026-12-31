import { NgTemplateOutlet } from "@angular/common";
import { ChangeDetectionStrategy, Component, effect, inject } from "@angular/core";

import { ZardSidebarImports, ZardSidebarService } from "@/shared/components/sidebar";

import { PlayerSidebarService } from "./player-sidebar.service";

/** The right-hand twin of `app-nav`. From 1280 px it moves the page aside, below that it floats. */
@Component({
  selector: "app-player-sidebar",
  imports: [NgTemplateOutlet, ZardSidebarImports],
  // Its own service instead of a nested provider: a provider would also react to Ctrl+B and
  // share the menu's cookie.
  providers: [ZardSidebarService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    role: "complementary",
    "aria-label": "Player details",
    class: "contents [--sidebar-width:28rem]",
    "(document:keydown.escape)": "onEscape($event)",
  },
  template: `
    <z-sidebar
      zSide="right"
      zVariant="inset"
      zCollapsible="offcanvas"
      [zModal]="false"
      class="z-40 max-md:w-[min(28rem,calc(100vw-3rem))] md:z-30 max-xl:[&_[data-slot=sidebar-inner]]:rounded-xl max-xl:[&_[data-slot=sidebar-inner]]:shadow-lg max-xl:[&_[data-slot=sidebar-inner]]:ring-1 max-xl:[&_[data-slot=sidebar-inner]]:ring-sidebar-border"
    >
      <div class="flex min-h-0 flex-1 flex-col" [attr.inert]="sidebar.open() ? null : ''">
        <ng-container [ngTemplateOutlet]="sidebar.template()" />
      </div>
    </z-sidebar>
  `,
  styles: `
    @media (max-width: 1279.98px) {
      :host ::ng-deep [data-slot="sidebar-gap"] {
        display: none;
      }
    }
  `,
})
export class PlayerSidebarComponent {
  protected readonly sidebar = inject(PlayerSidebarService);

  constructor() {
    const state = inject(ZardSidebarService);
    state.controlledOpen.set(false);
    effect(() => {
      state.controlledOpen.set(this.sidebar.open());
      state.setOpenMobile(this.sidebar.open());
    });
  }

  // An open dialog, sheet or menu handles Escape first and marks the event.
  protected onEscape(event: Event): void {
    if (this.sidebar.open() && !event.defaultPrevented) this.sidebar.requestClose();
  }
}
