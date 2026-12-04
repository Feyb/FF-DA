import { ChangeDetectionStrategy, Component, computed, inject, input, output } from "@angular/core";
import { NgIcon } from "@ng-icons/core";
import type { NewsItem } from "../../../core/adapters/espn/espn-news.models";
import { PlayerCatalogService } from "../../../core/services/player-catalog.service";
import { relativeTime } from "../../../core/utils/news.util";

interface Chip {
  kind: "player" | "team";
  id: string;
  label: string;
  position: string;
  followed: boolean;
}

/** One ESPN article: thumbnail, headline, blurb, time and tagged player/team chips. */
@Component({
  selector: "app-news-card",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgIcon],
  host: { class: "block" },
  template: `
    <article
      class="group relative flex gap-3 rounded-xl border border-border bg-card p-3 transition-colors hover:border-primary/40"
      [class.news-card--new]="isNew()"
    >
      @if (isNew()) {
        <span
          class="absolute top-3 right-3 size-2 rounded-full bg-primary"
          aria-label="New since your last visit"
        ></span>
      }
      @if (item().imageUrl; as img) {
        <img
          class="hidden size-20 shrink-0 rounded-lg object-cover sm:block"
          [src]="img"
          alt=""
          loading="lazy"
          referrerpolicy="no-referrer"
          (error)="hideImage($event)"
        />
      }
      <div class="flex min-w-0 flex-1 flex-col gap-1.5">
        <a
          class="pe-4 text-sm leading-snug font-semibold text-foreground hover:text-primary"
          [attr.href]="item().url"
          target="_blank"
          rel="noopener noreferrer"
        >
          {{ item().headline }}
          @if (item().url) {
            <ng-icon
              name="lucideExternalLink"
              class="ms-0.5 align-[-2px] text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100"
              aria-hidden="true"
            />
          }
        </a>
        @if (item().description) {
          <p class="line-clamp-3 text-[0.8rem] leading-snug text-muted-foreground">
            {{ item().description }}
          </p>
        }
        <div class="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          <span class="font-medium" [title]="publishedTitle()">{{ timeLabel() }}</span>
          <span aria-hidden="true">·</span>
          <span>ESPN</span>
          @for (chip of chips(); track chip.kind + chip.id) {
            @if (chip.kind === "player") {
              <button
                type="button"
                class="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[0.7rem] font-medium transition-colors"
                [class]="
                  chip.followed
                    ? 'border-primary/40 bg-primary/10 text-primary'
                    : 'border-border bg-muted/40 text-foreground hover:border-primary/40'
                "
                (click)="playerClick.emit(chip.id)"
                [attr.aria-label]="'News for ' + chip.label"
              >
                {{ chip.label }}
                @if (chip.position) {
                  <span class="opacity-70">{{ chip.position }}</span>
                }
              </button>
            } @else {
              <span
                class="rounded-full border px-2 py-0.5 text-[0.7rem] font-semibold"
                [class]="
                  chip.followed
                    ? 'border-primary/40 bg-primary/10 text-primary'
                    : 'border-border text-muted-foreground'
                "
                >{{ chip.label }}</span
              >
            }
          }
        </div>
      </div>
    </article>
  `,
})
export class NewsCardComponent {
  private readonly catalog = inject(PlayerCatalogService);

  readonly item = input.required<NewsItem>();
  readonly now = input<number>(Date.now());
  readonly isNew = input<boolean>(false);
  readonly followedPlayers = input<ReadonlySet<string>>(new Set());
  readonly followedTeams = input<ReadonlySet<string>>(new Set());
  /** Max chips shown (followed first). */
  readonly maxChips = input<number>(5);

  readonly playerClick = output<string>();

  protected readonly timeLabel = computed(() => {
    const rel = relativeTime(this.item().published, this.now());
    return rel === "now" ? "just now" : `${rel} ago`;
  });

  protected readonly publishedTitle = computed(() =>
    new Date(this.item().published).toLocaleString(),
  );

  protected readonly chips = computed((): Chip[] => {
    const players = this.followedPlayers();
    const teams = this.followedTeams();
    const chips: Chip[] = [
      ...this.item().playerIds.map((id): Chip => {
        const info = this.catalog.info(id);
        return {
          kind: "player",
          id,
          label: info.name,
          position: info.position,
          followed: players.has(id),
        };
      }),
      ...this.item().teams.map(
        (t): Chip => ({ kind: "team", id: t, label: t, position: "", followed: teams.has(t) }),
      ),
    ];
    return chips.sort((a, b) => Number(b.followed) - Number(a.followed)).slice(0, this.maxChips());
  });

  protected hideImage(event: Event): void {
    const img = event.target as HTMLElement | null;
    if (img) img.style.display = "none";
  }
}
