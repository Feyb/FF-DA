import { ChangeDetectionStrategy, Component, input } from "@angular/core";

export type NavIconName =
  | "home"
  | "team"
  | "players"
  | "football"
  | "mock"
  | "trade"
  | "waivers"
  | "news"
  | "rankings";

@Component({
  selector: "app-nav-icon",
  templateUrl: "./nav-icon.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: "inline-flex size-[1em] items-center justify-center leading-none",
    "[attr.data-icon]": "name()",
    "aria-hidden": "true",
  },
})
export class NavIconComponent {
  readonly name = input.required<NavIconName>();
}
