import { NgTemplateOutlet } from "@angular/common";
import { ChangeDetectionStrategy, Component, effect, inject } from "@angular/core";

import { ZardSidebarImports, ZardSidebarService } from "@/shared/components/sidebar";

import { NavigationStart, Router } from "@angular/router";
import { filter } from "rxjs";

import { SidePanelService } from "./side-panel.service";

/** The right-hand twin of `app-nav`. From 1280 px it moves the page aside, below that it floats. */
@Component({
  selector: "app-side-panel",
  imports: [NgTemplateOutlet, ZardSidebarImports],
  // Its own service instead of a nested provider: a provider would also react to Ctrl+B and
  // share the menu's cookie.
  providers: [ZardSidebarService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    role: "complementary",
    "[attr.aria-label]": "panel.label()",
    class: "contents [--sidebar-width:28rem]",
    "(document:keydown.escape)": "onEscape($event)",
  },
  template: `
    <z-sidebar
      zSide="right"
      zVariant="inset"
      zCollapsible="offcanvas"
      [zModal]="false"
      class="z-40 max-md:w-[min(28rem,calc(100vw-3rem))] max-xl:[&_[data-slot=sidebar-gap]]:hidden md:z-30 max-xl:[&_[data-slot=sidebar-inner]]:rounded-xl max-xl:[&_[data-slot=sidebar-inner]]:shadow-lg max-xl:[&_[data-slot=sidebar-inner]]:ring-1 max-xl:[&_[data-slot=sidebar-inner]]:ring-sidebar-border"
    >
      <div class="flex min-h-0 flex-1 flex-col" [attr.inert]="panel.open() ? null : ''">
        <ng-container [ngTemplateOutlet]="panel.template()" />
      </div>
    </z-sidebar>
  `,
})
export class SidePanelComponent {
  protected readonly panel = inject(SidePanelService);

  constructor() {
    const state = inject(ZardSidebarService);
    state.controlledOpen.set(false);
    effect(() => {
      state.controlledOpen.set(this.panel.open());
      state.setOpenMobile(this.panel.open());
    });

    const router = inject(Router);
    const path = (url: string) => url.split(/[?#]/)[0];
    router.events.pipe(filter((e) => e instanceof NavigationStart)).subscribe((e) => {
      if (this.panel.open() && path(e.url) !== path(router.url)) this.panel.requestClose();
    });
  }

  // An open dialog, sheet or menu handles Escape first and marks the event.
  protected onEscape(event: Event): void {
    if (this.panel.open() && !event.defaultPrevented) this.panel.requestClose();
  }
}
