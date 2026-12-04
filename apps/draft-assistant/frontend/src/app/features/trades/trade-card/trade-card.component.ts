import { ChangeDetectionStrategy, Component, computed, input } from "@angular/core";
import { DecimalPipe } from "@angular/common";
import { MatIconModule } from "@angular/material/icon";
import type { TradeSuggestion, TradeValueKey } from "../../../core/models/trade.models";

/** One trade suggestion: partner, give/get columns, fairness chip, gains, reasons. */
@Component({
  selector: "app-trade-card",
  templateUrl: "./trade-card.component.html",
  styleUrl: "./trade-card.component.scss",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DecimalPipe, MatIconModule],
})
export class TradeCardComponent {
  readonly trade = input.required<TradeSuggestion>();
  readonly valueKey = input<TradeValueKey>("dynastyValue");

  protected readonly fairnessLabel = computed(() => {
    const pct = Math.round(this.trade().fairnessPct * 100);
    return `Fair · ${pct > 0 ? "+" : ""}${pct} %`;
  });

  protected posClass(position: string): string {
    return ["QB", "RB", "WR", "TE"].includes(position) ? `pos-${position.toLowerCase()}` : "";
  }

  protected pct(value: number): string {
    return `${value >= 0 ? "+" : ""}${(value * 100).toFixed(1)} %`;
  }
}
