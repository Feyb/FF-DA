import { ChangeDetectionStrategy, Component, input } from "@angular/core";
import { CommonModule } from "@angular/common";
import { getTierColorClass } from "../../pipes/tier-color.pipe";

@Component({
  selector: "app-tier-legend",
  templateUrl: "./tier-legend.component.html",
  styleUrl: "./tier-legend.component.scss",
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: true,
  imports: [CommonModule],
})
export class TierLegendComponent {
  readonly tiers = input<number[]>([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

  readonly tierColorClass = input<(tier: number | null) => string>(getTierColorClass);

  protected getItemClass(tier: number): string {
    return this.tierColorClass()(tier);
  }
}
