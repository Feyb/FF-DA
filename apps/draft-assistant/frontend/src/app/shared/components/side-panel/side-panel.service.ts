import { computed, Injectable, Signal, signal, TemplateRef } from "@angular/core";

export interface SidePanelContent {
  readonly template: TemplateRef<unknown>;
  readonly label: Signal<string>;
  requestClose(): void;
}

@Injectable({ providedIn: "root" })
export class SidePanelService {
  private readonly current = signal<SidePanelContent | null>(null);
  private readonly opened = signal(false);

  readonly open = this.opened.asReadonly();
  readonly template = computed(() => this.current()?.template ?? null);
  readonly label = computed(() => this.current()?.label() ?? "");

  show(content: SidePanelContent): void {
    const replaced = this.opened() ? this.current() : null;
    this.current.set(content);
    this.opened.set(true);
    if (replaced !== content) replaced?.requestClose();
  }

  // The template stays, so the panel does not go blank while it slides out.
  hide(content: SidePanelContent): void {
    if (this.current() === content) this.opened.set(false);
  }

  remove(content: SidePanelContent): void {
    if (this.current() !== content) return;
    this.opened.set(false);
    this.current.set(null);
  }

  requestClose(): void {
    this.current()?.requestClose();
  }
}
