import { ChangeDetectionStrategy, Component, computed, inject } from "@angular/core";
import { RouterLink } from "@angular/router";
import { AppStore } from "../../core/state/app.store";
import { DraftStore } from "../draft/draft.store";
import { MyRankingsRepository } from "./my-rankings.repository";
import { boardLabel } from "./my-rankings.util";

/**
 * Draft page "Use my rankings" toggle + My Rank weight slider (REQ-MR-11/12).
 * Lives in the my-rankings feature so the Draft page hook stays one element.
 */
@Component({
  selector: "app-my-rankings-draft-toggle",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  template: `
    <span class="inline-flex items-center gap-1.5 text-[0.8125rem]">
      <button
        type="button"
        class="chip-toggle chip-toggle--pill"
        [class.chip-toggle--on]="settings().useInDraft"
        [attr.aria-pressed]="settings().useInDraft"
        [title]="toggleTitle()"
        (click)="repo.setDraftSettings({ useInDraft: !settings().useInDraft })"
      >
        My ranks
      </button>
      @if (settings().useInDraft) {
        @if (hasBoard()) {
          <input
            type="range"
            min="0"
            max="100"
            step="5"
            class="w-20 accent-primary"
            aria-label="My rankings weight"
            [value]="settings().weightPct"
            (input)="onWeight($event)"
          />
          <span class="w-9 text-xs text-muted-foreground tabular-nums"
            >{{ settings().weightPct }}%</span
          >
        } @else {
          <a routerLink="/rankings" class="text-xs text-primary underline">
            No {{ label() }} board — create
          </a>
        }
      }
    </span>
  `,
})
export class MyRankingsDraftToggleComponent {
  private readonly draftStore = inject(DraftStore);
  private readonly appStore = inject(AppStore);
  protected readonly repo = inject(MyRankingsRepository);
  protected readonly settings = this.repo.draftSettings;

  private readonly boardKey = computed(() => ({
    mode: this.draftStore.draftMode(),
    superflex: (this.appStore.selectedLeague()?.roster_positions ?? []).includes("SUPER_FLEX"),
  }));
  protected readonly label = computed(() => boardLabel(this.boardKey()));
  protected readonly hasBoard = computed(() => {
    this.repo.revision();
    return (this.repo.loadBoard(this.boardKey())?.entries.length ?? 0) > 0;
  });
  protected readonly toggleTitle = computed(
    () =>
      `Use my ${this.label()} rankings: My Rank joins the consensus, my tiers drive the board, avoid players are de-prioritised`,
  );

  protected onWeight(event: Event): void {
    const value = Number((event.target as HTMLInputElement).value);
    this.repo.setDraftSettings({ weightPct: value });
  }
}
