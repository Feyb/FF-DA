import { ChangeDetectionStrategy, Component, computed, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { NavigationEnd, Router, RouterLink } from "@angular/router";
import { NgIcon } from "@ng-icons/core";
import { filter, map } from "rxjs";
import { ZardButtonComponent } from "@/shared/components/button";
import { ZardSeparatorComponent } from "@/shared/components/separator";
import { ZardSidebarImports } from "@/shared/components/sidebar";
import { PlayerAlertsStore } from "../../../core/state/player-alerts.store";
import { navTitleForUrl } from "../../nav-links.constant";

/** Top bar inside the sidebar inset (Zard dashboard-01 "site header"). */
@Component({
  selector: "app-site-header",
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: "contents" },
  imports: [RouterLink, NgIcon, ZardButtonComponent, ZardSeparatorComponent, ZardSidebarImports],
  template: `
    <header
      class="flex h-(--header-height) shrink-0 items-center gap-2 border-b transition-[width,height] ease-linear"
    >
      <div class="flex w-full items-center gap-1 px-4 lg:gap-2 lg:px-6">
        <button z-sidebar-trigger class="-ms-1" aria-label="Toggle sidebar"></button>
        <z-separator
          zOrientation="vertical"
          class="mx-2 data-[orientation=vertical]:h-4 data-[orientation=vertical]:self-center"
        />
        <h1 class="text-base font-medium">{{ title() }}</h1>

        <div class="ms-auto flex items-center gap-2">
          @if (alerts.unreadCount() > 0) {
            <a
              z-button
              zType="ghost"
              zSize="sm"
              routerLink="/home"
              [attr.aria-label]="alerts.unreadCount() + ' unread player alerts'"
            >
              <ng-icon name="lucideBell" />
              <span class="tabular-nums">{{ alerts.unreadCount() }}</span>
            </a>
          }
        </div>
      </div>
    </header>
  `,
})
export class SiteHeaderComponent {
  private readonly router = inject(Router);
  protected readonly alerts = inject(PlayerAlertsStore);

  private readonly url = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map((e) => e.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );

  protected readonly title = computed(() => navTitleForUrl(this.url()));
}
