import {
  DestroyRef,
  Directive,
  effect,
  inject,
  input,
  output,
  TemplateRef,
  untracked,
} from "@angular/core";

import { PlayerSidebarContent, PlayerSidebarService } from "./player-sidebar.service";

/**
 * Shows its template in the app's right sidebar while the input is true. The template keeps the
 * injector of the page that declares it, so it can use page-level stores such as `DraftStore`.
 */
@Directive({ selector: "ng-template[appPlayerSidebarContent]" })
export class PlayerSidebarContentDirective implements PlayerSidebarContent {
  private readonly sidebar = inject(PlayerSidebarService);
  readonly template = inject<TemplateRef<unknown>>(TemplateRef);

  readonly open = input.required<boolean>({ alias: "appPlayerSidebarContent" });
  readonly closed = output<void>();

  constructor() {
    effect(() => {
      const open = this.open();
      untracked(() => (open ? this.sidebar.show(this) : this.sidebar.hide(this)));
    });
    inject(DestroyRef).onDestroy(() => this.sidebar.remove(this));
  }

  requestClose(): void {
    this.closed.emit();
  }
}
