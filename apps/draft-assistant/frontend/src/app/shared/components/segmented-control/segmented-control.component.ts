import { ChangeDetectionStrategy, Component, input, model } from "@angular/core";
import { NgIcon } from "@ng-icons/core";
import { ZardButtonComponent, type ZardButtonSizeVariants } from "@/shared/components/button";
import { ZardButtonGroupComponent } from "@/shared/components/button-group";

export interface SegmentedOption<T> {
  value: T;
  label: string;
  /** Optional Lucide icon name registered in app-icons.ts. */
  icon?: string;
  tooltip?: string;
}

/**
 * Single-select segmented control built on Zard button-group.
 * Exactly one option is always selected; clicking an option selects it.
 */
@Component({
  selector: "app-segmented-control",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgIcon, ZardButtonComponent, ZardButtonGroupComponent],
  template: `
    <z-button-group role="radiogroup" [attr.aria-label]="ariaLabel()">
      @for (opt of options(); track opt.value) {
        <button
          z-button
          type="button"
          role="radio"
          [zType]="opt.value === value() ? 'secondary' : 'outline'"
          [zSize]="size()"
          [attr.aria-checked]="opt.value === value()"
          [attr.title]="opt.tooltip ?? null"
          class="aria-checked:border-border aria-checked:font-semibold"
          (click)="value.set(opt.value)"
        >
          @if (opt.icon) {
            <ng-icon [name]="opt.icon" data-icon="inline-start" />
          }
          {{ opt.label }}
        </button>
      }
    </z-button-group>
  `,
  host: { class: "inline-flex" },
})
export class SegmentedControlComponent<T> {
  readonly options = input.required<ReadonlyArray<SegmentedOption<T>>>();
  readonly value = model.required<T>();
  readonly ariaLabel = input<string>("");
  readonly size = input<ZardButtonSizeVariants>("sm");
}
