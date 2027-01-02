import { ChangeDetectionStrategy, Component, computed, inject, signal } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { ActivatedRoute, Router } from "@angular/router";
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
import { TradeCalculatorComponent } from "./trade-calculator/trade-calculator.component";
import { CALC_QUERY_PARAM } from "./trade-calculator/trade-calculator.util";
import { TradeCardComponent } from "./trade-card/trade-card.component";
import { TradeHintsComponent } from "./trade-hints/trade-hints.component";
import { TradesStore } from "./trades.store";

type TradesTab = "suggestions" | "calculator" | "hints";

@Component({
  selector: "app-trades",
  templateUrl: "./trades.component.html",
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
    TradeCalculatorComponent,
    TradeHintsComponent,
  ],
})
export class TradesComponent {
  protected readonly store = inject(TradesStore);
  protected readonly appStore = inject(AppStore);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly tab = signal<TradesTab>("suggestions");

  protected readonly tabOptions: ReadonlyArray<SegmentedOption<TradesTab>> = [
    { value: "suggestions", label: "Suggestions", icon: "lucideSparkles" },
    { value: "calculator", label: "Calculator", icon: "lucideScale" },
    { value: "hints", label: "Buy low / Sell high" },
  ];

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

  constructor() {
    // Also for a link on this page, which does not create the component again.
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      if (params.has(CALC_QUERY_PARAM)) this.tab.set("calculator");
    });
  }

  protected onTabChange(tab: TradesTab): void {
    this.tab.set(tab);
    if (tab !== "calculator") {
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { [CALC_QUERY_PARAM]: null },
        queryParamsHandling: "merge",
        replaceUrl: true,
      });
    }
  }

  protected onDirectionChange(direction: TradeDirection): void {
    this.store.setDirection(direction);
  }

  protected onPartnerChange(event: Event): void {
    const value = (event.target as HTMLSelectElement | null)?.value ?? "all";
    this.store.setPartnerFilter(value === "all" ? null : Number(value));
  }
}
