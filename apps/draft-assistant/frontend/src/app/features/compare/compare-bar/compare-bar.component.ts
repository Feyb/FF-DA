import { ChangeDetectionStrategy, Component, computed, inject, input } from "@angular/core";
import { ZardButtonComponent } from "@/shared/components/button";
import { NgIcon } from "@ng-icons/core";
import { CompareLauncherService } from "../compare-launcher.service";
import { CompareStore } from "../compare.store";
import { ComparePlayerSnapshot } from "../compare.util";

@Component({
  selector: "app-compare-bar",
  host: { class: "block sticky bottom-3 z-5 pointer-events-none" },
  templateUrl: "./compare-bar.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ZardButtonComponent, NgIcon],
})
export class CompareBarComponent {
  protected readonly store = inject(CompareStore);
  private readonly launcher = inject(CompareLauncherService);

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
