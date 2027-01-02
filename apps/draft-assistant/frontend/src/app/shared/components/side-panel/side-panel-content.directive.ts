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

import { SidePanelContent, SidePanelService } from "./side-panel.service";

/**
 * Shows its template in the app's right sidebar while the input is true. The template keeps the
 * injector of the page that declares it, so it can use page-level stores such as `DraftStore`.
 */
@Directive({ selector: "ng-template[appSidePanelContent]" })
export class SidePanelContentDirective implements SidePanelContent {
  private readonly sidebar = inject(SidePanelService);
  readonly template = inject<TemplateRef<unknown>>(TemplateRef);

  readonly open = input.required<boolean>({ alias: "appSidePanelContent" });
  readonly label = input.required<string>();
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
