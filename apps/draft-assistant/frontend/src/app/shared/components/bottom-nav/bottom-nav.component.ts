import { ChangeDetectionStrategy, Component, Injector, inject } from "@angular/core";
import { RouterLink, RouterLinkActive } from "@angular/router";
import { MatButtonModule } from "@angular/material/button";
import { MatIconModule } from "@angular/material/icon";
import { AppStore } from "../../../core/state/app.store";
import { DarkModeToggleComponent } from "../dark-mode-toggle";
import { DensitySettingsComponent } from "../density-settings";
import { NavIconComponent } from "../nav-icon";
import { NAV_LINKS, NavLink } from "../../nav-links.constant";
import { openAiSettingsDialog } from "../ai-settings-dialog";

@Component({
  selector: "app-bottom-nav",
  templateUrl: "./bottom-nav.component.html",
  styleUrl: "./bottom-nav.component.scss",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    RouterLinkActive,
    MatButtonModule,
    MatIconModule,
    DarkModeToggleComponent,
    DensitySettingsComponent,
    NavIconComponent,
  ],
})
export class BottomNavComponent {
  protected readonly appStore = inject(AppStore);
  readonly navLinks: NavLink[] = NAV_LINKS;
  private readonly injector = inject(Injector);

  protected openAiSettings(): void {
    void openAiSettingsDialog(this.injector);
  }
}
