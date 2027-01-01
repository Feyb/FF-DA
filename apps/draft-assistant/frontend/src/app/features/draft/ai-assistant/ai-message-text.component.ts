import { ChangeDetectionStrategy, Component, computed, input, output } from "@angular/core";
import { NgIcon } from "@ng-icons/core";
import { ZardTooltipImports } from "@/shared/components/tooltip";
import { AiSegment, parsePlayerRefs } from "../../../core/services/ai/ai-player-refs.util";

@Component({
  selector: "app-ai-message-text",
  host: { class: "wrap-break-word" },
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgIcon, ZardTooltipImports],
  template: `@for (segment of segments(); track $index) {
    @if (segment.kind === "text") {
      <span class="whitespace-pre-wrap">{{ segment.text }}</span>
    } @else if (segment.known) {
      <button
        type="button"
        class="inline-flex items-center gap-1 px-1.5 py-0 mx-0.25 my-0 border rounded-full bg-panel text-inherit font-semibold leading-[1.4] cursor-pointer align-baseline hover:border-primary focus-visible:border-primary"
        (click)="playerSelected.emit(segment.id)"
        [attr.aria-label]="'Open details for ' + segment.name"
      >
        {{ segment.name }}
        @if (positionById().get(segment.id); as pos) {
          <span class="text-2xs font-bold opacity-75">{{ pos }}</span>
        }
      </button>
    } @else {
      <span
        class="inline-flex items-center gap-0.5 [text-decoration:underline_dotted]"
        zTooltip="Not in FF-DA data — verify"
        >{{ segment.name
        }}<ng-icon
          class="size-3.5 text-warning"
          name="lucideTriangleAlert"
          aria-label="Not in FF-DA data — verify"
      /></span>
    }
  }`,
})
export class AiMessageTextComponent {
  readonly text = input.required<string>();
  readonly knownIds = input.required<readonly string[]>();
  readonly streaming = input(false);
  readonly positionById = input<ReadonlyMap<string, string>>(new Map());
  readonly playerSelected = output<string>();

  private readonly knownSet = computed(() => new Set(this.knownIds()));

  protected readonly segments = computed((): AiSegment[] =>
    parsePlayerRefs(this.text(), this.knownSet(), this.streaming()),
  );
}
