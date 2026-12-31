import { computed, Injectable, signal, TemplateRef } from "@angular/core";

export interface PlayerSidebarContent {
  readonly template: TemplateRef<unknown>;
  requestClose(): void;
}

@Injectable({ providedIn: "root" })
export class PlayerSidebarService {
  private readonly current = signal<PlayerSidebarContent | null>(null);
  private readonly opened = signal(false);

  readonly open = this.opened.asReadonly();
  readonly template = computed(() => this.current()?.template ?? null);

  show(content: PlayerSidebarContent): void {
    this.current.set(content);
    this.opened.set(true);
  }

  // The template stays, so the panel does not go blank while it slides out.
  hide(content: PlayerSidebarContent): void {
    if (this.current() === content) this.opened.set(false);
  }

  remove(content: PlayerSidebarContent): void {
    if (this.current() !== content) return;
    this.opened.set(false);
    this.current.set(null);
  }

  requestClose(): void {
    this.current()?.requestClose();
  }
}
