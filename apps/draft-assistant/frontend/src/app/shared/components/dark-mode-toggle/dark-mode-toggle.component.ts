import { ChangeDetectionStrategy, Component, inject, signal } from "@angular/core";
import { AppStore } from "../../../core/state/app.store";

@Component({
  selector: "app-dark-mode-toggle",
  templateUrl: "./dark-mode-toggle.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DarkModeToggleComponent {
  private static nextId = 0;

  protected readonly appStore = inject(AppStore);
  protected readonly isExpanding = signal(false);
  /** The SVG mask reference must be unique per instance. */
  protected readonly maskId = `dm-crescent-mask-${DarkModeToggleComponent.nextId++}`;

  protected onToggle(): void {
    this.appStore.toggleDarkMode();
    this.isExpanding.set(false);
    queueMicrotask(() => {
      this.isExpanding.set(true);
    });
  }
}
