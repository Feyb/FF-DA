import { ChangeDetectionStrategy, Component, computed, inject } from "@angular/core";
import { MatButtonToggleChange, MatButtonToggleModule } from "@angular/material/button-toggle";
import { MatFormFieldModule } from "@angular/material/form-field";
import { MatIconModule } from "@angular/material/icon";
import { MatProgressBarModule } from "@angular/material/progress-bar";
import { MatSelectChange, MatSelectModule } from "@angular/material/select";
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
    MatButtonToggleModule,
    MatFormFieldModule,
    MatIconModule,
    MatProgressBarModule,
    MatSelectModule,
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

  protected onDirectionChange(event: MatButtonToggleChange): void {
    this.store.setDirection(event.value as TradeDirection);
  }

  protected onPartnerChange(event: MatSelectChange): void {
    this.store.setPartnerFilter(event.value === "all" ? null : Number(event.value));
  }
}
