import { ChangeDetectionStrategy, Component, computed, inject, input } from "@angular/core";
import { NgIcon } from "@ng-icons/core";

import { ZardBadgeComponent } from "@/shared/components/badge";
import { ZardButtonComponent } from "@/shared/components/button";
import { ZardSidebarImports } from "@/shared/components/sidebar";

import { SleeperImageDirective } from "../../directives/sleeper-image.directive";
import { injuryBadge } from "../../utils/tones";
import { TradeHintBadgeComponent } from "../trade-hint-badge/trade-hint-badge.component";
import { PlayerSidebarService } from "./player-sidebar.service";

@Component({
  selector: "app-player-sidebar-header",
  imports: [
    NgIcon,
    ZardBadgeComponent,
    ZardButtonComponent,
    ZardSidebarImports,
    SleeperImageDirective,
    TradeHintBadgeComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: "block shrink-0" },
  template: `
    <div z-sidebar-header>
      <div class="flex items-center gap-3 p-2">
        <img class="size-12" [appHeadshot]="playerId()" />
        <div class="min-w-0 flex-1">
          <h2 class="truncate text-base leading-tight">{{ name() }}</h2>
          <div class="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            <z-badge
              zType="secondary"
              class="bg-pos-soft text-pos-ink"
              [attr.data-pos]="position()"
              >{{ position() ?? "—" }}</z-badge
            >
            <span>{{ facts() }}</span>
            @if (injury(); as status) {
              <z-badge zType="secondary" [class]="injuryTone()">{{ status }}</z-badge>
            }
          </div>
        </div>
        <button
          type="button"
          z-button
          zType="ghost"
          zSize="icon-sm"
          class="self-start"
          aria-label="Close player details"
          (click)="sidebar.requestClose()"
        >
          <ng-icon name="lucideX" />
        </button>
      </div>
      <app-trade-hint-badge class="px-2 pb-2 empty:hidden" [playerId]="playerId()" />
    </div>
    <z-sidebar-separator class="data-[orientation=horizontal]:w-auto" />
  `,
})
export class PlayerSidebarHeaderComponent {
  protected readonly sidebar = inject(PlayerSidebarService);

  readonly playerId = input.required<string>();
  readonly name = input.required<string>();
  readonly position = input<string | null>(null);
  readonly team = input<string | null>(null);
  readonly age = input<number | null>(null);
  readonly yearsExp = input<number | null>(null);
  readonly college = input<string | null>(null);
  readonly injury = input<string | null>(null);

  protected readonly facts = computed(() => {
    const age = this.age();
    const exp = this.yearsExp();
    return [
      this.team() ?? "FA",
      age ? `${age}y` : null,
      exp === null ? null : exp === 0 ? "Rookie" : `Yr ${exp + 1}`,
      this.college(),
    ]
      .filter(Boolean)
      .join(" · ");
  });

  protected readonly injuryTone = computed(() => injuryBadge(this.injury())?.tone ?? "");
}
