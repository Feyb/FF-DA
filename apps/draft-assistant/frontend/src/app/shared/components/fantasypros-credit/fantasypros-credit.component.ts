import { ChangeDetectionStrategy, Component } from "@angular/core";

@Component({
  selector: "app-fantasypros-credit",
  host: { class: "block text-xs text-muted-foreground" },
  template: `<a
    class="underline hover:text-foreground"
    href="https://www.fantasypros.com/"
    target="_blank"
    rel="noopener noreferrer"
    >Rankings by FantasyPros</a
  >`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FantasyProsCreditComponent {}
