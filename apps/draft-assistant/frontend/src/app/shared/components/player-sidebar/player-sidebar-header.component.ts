import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  linkedSignal,
} from "@angular/core";
import { NgIcon } from "@ng-icons/core";

import { ZardBadgeComponent } from "@/shared/components/badge";
import { ZardButtonComponent } from "@/shared/components/button";
import { ZardSidebarImports } from "@/shared/components/sidebar";

import { PLAYER_FALLBACK_IMAGE } from "../../../core/constants/images.constants";
import { PlayerSidebarService } from "./player-sidebar.service";

const POSITION_CLASSES: Record<string, string> = {
  QB: "bg-(--pos-qb-bg) text-(--pos-qb-fg)",
  RB: "bg-(--pos-rb-bg) text-(--pos-rb-fg)",
  WR: "bg-(--pos-wr-bg) text-(--pos-wr-fg)",
  TE: "bg-(--pos-te-bg) text-(--pos-te-fg)",
};

const INJURY_CLASSES: Record<string, string> = {
  out: "bg-(--danger-bg) text-(--danger-fg)",
  ir: "bg-(--danger-bg) text-(--danger-fg)",
  doubtful: "bg-(--warning-bg) text-(--warning-fg)",
  questionable: "bg-(--caution-bg) text-(--caution-fg)",
};

@Component({
  selector: "app-player-sidebar-header",
  imports: [NgIcon, ZardBadgeComponent, ZardButtonComponent, ZardSidebarImports],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: "block shrink-0" },
  template: `
    <div z-sidebar-header>
      <div class="flex items-center gap-3 p-2">
        <img
          class="size-12 shrink-0 rounded-full bg-sidebar-accent object-cover"
          [src]="photo()"
          alt=""
          (error)="photo.set(fallbackImage)"
        />
        <div class="min-w-0 flex-1">
          <h2 class="truncate text-base leading-tight font-semibold">{{ name() }}</h2>
          <div class="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            <z-badge zType="secondary" [class]="positionClass()">{{ position() ?? "—" }}</z-badge>
            <span>{{ facts() }}</span>
            @if (injury(); as status) {
              <z-badge zType="secondary" [class]="injuryClass()">{{ status }}</z-badge>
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
    </div>
    <z-sidebar-separator class="data-[orientation=horizontal]:w-auto" />
  `,
})
export class PlayerSidebarHeaderComponent {
  protected readonly sidebar = inject(PlayerSidebarService);
  protected readonly fallbackImage = PLAYER_FALLBACK_IMAGE;

  readonly playerId = input.required<string>();
  readonly name = input.required<string>();
  readonly position = input<string | null>(null);
  readonly team = input<string | null>(null);
  readonly age = input<number | null>(null);
  readonly yearsExp = input<number | null>(null);
  readonly college = input<string | null>(null);
  readonly injury = input<string | null>(null);

  protected readonly photo = linkedSignal(
    () => `https://sleepercdn.com/content/nfl/players/thumb/${this.playerId()}.jpg`,
  );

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

  protected readonly positionClass = computed(() => POSITION_CLASSES[this.position() ?? ""] ?? "");
  protected readonly injuryClass = computed(
    () => INJURY_CLASSES[this.injury()?.toLowerCase() ?? ""] ?? "",
  );
}
