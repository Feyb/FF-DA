import { ChangeDetectionStrategy, Component, computed, inject } from "@angular/core";
import { NgIcon } from "@ng-icons/core";
import { ZardNativeSelectDirective } from "@/shared/components/native-select";
import { ZardProgressComponent } from "@/shared/components/progress";
import {
  SegmentedControlComponent,
  type SegmentedOption,
} from "@/shared/components/segmented-control";
import type { TradeDirection } from "../../core/models/trade.models";
import { AppStore } from "../../core/state/app.store";
import { ErrorStateComponent } from "../../shared/components/error-state";
import { LoadingStateComponent } from "../../shared/components/loading-state";
import { PageHeaderComponent } from "../../shared/components/page-header";
import { TradeCardComponent } from "./trade-card/trade-card.component";
import { TradesStore } from "./trades.store";

@Component({
  selector: "app-trades",
  templateUrl: "./trades.component.html",
  styleUrl: "./trades.component.scss",
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [TradesStore],
  imports: [
    NgIcon,
    SegmentedControlComponent,
    ZardNativeSelectDirective,
    ZardProgressComponent,
    ErrorStateComponent,
    LoadingStateComponent,
    PageHeaderComponent,
    TradeCardComponent,
  ],
})
export class TradesComponent {
  protected readonly store = inject(TradesStore);
  protected readonly appStore = inject(AppStore);

  protected readonly progressPct = computed(() => {
    const { done, total } = this.store.progress();
    return total > 0 ? (done / total) * 100 : 0;
  });

  protected readonly valueKey = computed(() =>
    this.store.isRedraft() ? ("redraftValue" as const) : ("dynastyValue" as const),
  );

  protected readonly directionOptions: ReadonlyArray<SegmentedOption<TradeDirection>> = [
    { value: "contend", label: "Contend" },
    { value: "rebuild", label: "Rebuild" },
  ];

  protected onDirectionChange(direction: TradeDirection): void {
    this.store.setDirection(direction);
  }

  protected onPartnerChange(event: Event): void {
    const value = (event.target as HTMLSelectElement | null)?.value ?? "all";
    this.store.setPartnerFilter(value === "all" ? null : Number(value));
  }
}
