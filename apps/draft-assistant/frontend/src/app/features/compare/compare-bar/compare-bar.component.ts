import { ChangeDetectionStrategy, Component, computed, inject, input } from "@angular/core";
import { MatButtonModule } from "@angular/material/button";
import { MatIconModule } from "@angular/material/icon";
import { CompareLauncherService } from "../compare-launcher.service";
import { CompareStore } from "../compare.store";
import { ComparePlayerSnapshot } from "../compare.util";

/**
 * Floating "Compare (n)" bar (REQ-PC-04). Rendered at the end of a page; sticks
 * to the bottom of the scroll viewport once ≥ 2 players are selected.
 */
@Component({
  selector: "app-compare-bar",
  templateUrl: "./compare-bar.component.html",
  styleUrl: "./compare-bar.component.scss",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule, MatIconModule],
})
export class CompareBarComponent {
  protected readonly store = inject(CompareStore);
  private readonly launcher = inject(CompareLauncherService);

  /**
   * Optional lookup into the host page's current data. When given, the selected
   * snapshots are refreshed with it right before the Compare view opens.
   */
  readonly snapshotFor = input<((playerId: string) => ComparePlayerSnapshot | null) | null>(null);

  protected readonly names = computed(() =>
    this.store
      .players()
      .map((p) => p.fullName)
      .join(" · "),
  );

  protected open(): void {
    const resolve = this.snapshotFor();
    if (resolve) this.store.refresh(resolve);
    void this.launcher.open();
  }
}
