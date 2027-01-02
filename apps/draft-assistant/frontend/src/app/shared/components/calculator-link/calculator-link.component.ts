import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
} from "@angular/core";
import { RouterLink } from "@angular/router";
import { NgIcon } from "@ng-icons/core";

import { ZardButtonComponent } from "@/shared/components/button";

import { calcQueryFor } from "../../../core/utils/trade-calc-query.util";

/** Opens the trade calculator with one player on the side of his team. */
@Component({
  selector: "app-calculator-link",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgIcon, RouterLink, ZardButtonComponent],
  template: `
    <a
      z-button
      zType="outline"
      zSize="sm"
      routerLink="/trades"
      [queryParams]="query()"
      [replaceUrl]="replaceUrl()"
    >
      <ng-icon name="lucideScale" data-icon="inline-start" />
      Open in calculator
    </a>
  `,
})
export class CalculatorLinkComponent {
  readonly playerId = input.required<string>();
  readonly ownerRosterId = input.required<number>();
  readonly userRosterId = input.required<number>();
  readonly replaceUrl = input(false, { transform: booleanAttribute });

  protected readonly query = computed(() =>
    calcQueryFor(this.playerId(), this.ownerRosterId(), this.userRosterId()),
  );
}
