import { ChangeDetectionStrategy, Component, computed, inject, input } from "@angular/core";
import { NgIcon } from "@ng-icons/core";
import { NewsFollowStore } from "../../../core/state/news-follow.store";
import { NewsStore } from "../../../core/state/news.store";
import { PlayerNewsLauncherService } from "./player-news-launcher.service";

/**
 * Small 📰 button for player cards: shows the number of ESPN articles in the
 * last 48 h, is tinted violet when the player is followed, opens the player's
 * news sheet (with the follow switch).
 */
@Component({
  selector: "app-player-news-button",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgIcon],
  host: { class: "inline-flex" },
  template: `
    <button
      type="button"
      class="inline-flex h-5 items-center gap-0.5 rounded-full border px-1.5 text-[0.65rem] leading-none font-semibold transition-colors"
      [class]="buttonClass()"
      [attr.aria-label]="label()"
      [title]="label()"
      (click)="open($event)"
      (keydown)="$event.stopPropagation()"
    >
      <ng-icon name="lucideNewspaper" class="[--ng-icon__size:0.75rem]" aria-hidden="true" />
      @if (count() > 0) {
        <span>{{ count() }}</span>
      }
    </button>
  `,
})
export class PlayerNewsButtonComponent {
  private readonly news = inject(NewsStore);
  private readonly follow = inject(NewsFollowStore);
  private readonly launcher = inject(PlayerNewsLauncherService);

  readonly playerId = input.required<string>();
  readonly playerName = input<string>("");

  protected readonly count = computed(
    () => this.news.recentCountByPlayer().get(this.playerId()) ?? 0,
  );
  protected readonly followed = computed(() =>
    this.follow.followedPlayerIds().has(this.playerId()),
  );

  protected readonly buttonClass = computed(() => {
    if (this.count() > 0) return "border-primary/40 bg-primary/10 text-primary hover:bg-primary/20";
    if (this.followed()) return "border-primary/30 text-primary/80 hover:bg-primary/10";
    return "border-border text-muted-foreground hover:border-primary/40 hover:text-primary";
  });

  protected readonly label = computed(() => {
    const name = this.playerName() || "this player";
    const n = this.count();
    const news = n > 0 ? `${n} news in the last 48 h` : "News";
    return `${news} for ${name}${this.followed() ? " (followed)" : ""}`;
  });

  protected open(event: Event): void {
    event.stopPropagation();
    void this.launcher.open(this.playerId());
  }
}
