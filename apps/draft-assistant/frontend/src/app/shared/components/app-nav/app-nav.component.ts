import { DOCUMENT } from "@angular/common";
import { ChangeDetectionStrategy, Component, Injector, effect, inject } from "@angular/core";
import { RouterLink, RouterLinkActive } from "@angular/router";
import { NgIcon } from "@ng-icons/core";
import { ZardButtonComponent } from "@/shared/components/button";
import { PlayerAlertsStore } from "../../../core/state/player-alerts.store";
import { AppStore } from "../../../core/state/app.store";
import { DarkModeToggleComponent } from "../dark-mode-toggle";
import { NavIconComponent } from "../nav-icon";
import { NAV_LINKS, NavLink } from "../../nav-links.constant";
import { openAiSettingsDialog } from "../ai-settings-dialog";

@Component({
  selector: "app-nav",
  templateUrl: "./app-nav.component.html",
  styleUrl: "./app-nav.component.scss",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    RouterLinkActive,
    NgIcon,
    ZardButtonComponent,
    DarkModeToggleComponent,
    NavIconComponent,
  ],
})
export class AppNavComponent {
  private readonly document = inject(DOCUMENT);
  protected readonly appStore = inject(AppStore);
  private readonly injector = inject(Injector);
  protected readonly alertsStore = inject(PlayerAlertsStore);

  readonly navLinks: NavLink[] = NAV_LINKS;

  constructor() {
    effect(() => {
      const root = this.document.documentElement;
      if (this.appStore.darkMode()) {
        root.classList.add("dark");
      } else {
        root.classList.remove("dark");
      }
    });
  }

  openAiSettings(): void {
    void openAiSettingsDialog(this.injector);
  }
}
