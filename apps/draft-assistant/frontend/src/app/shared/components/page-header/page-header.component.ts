import { ChangeDetectionStrategy, Component, input } from "@angular/core";

@Component({
  selector: "app-page-header",
  host: { class: "[display:contents]" },
  templateUrl: "./page-header.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [],
})
export class PageHeaderComponent {
  readonly title = input.required<string>();
  readonly subtitle = input<string | null>(null);
}
