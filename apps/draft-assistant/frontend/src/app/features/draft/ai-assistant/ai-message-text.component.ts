import { ChangeDetectionStrategy, Component, computed, input, output } from "@angular/core";
import { MatIconModule } from "@angular/material/icon";
import { MatTooltipModule } from "@angular/material/tooltip";
import { AiSegment, parsePlayerRefs } from "../../../core/services/ai/ai-player-refs.util";

/** Renders assistant text with Player references as chips (known) or ⚠ names (unknown). */
@Component({
  selector: "app-ai-message-text",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIconModule, MatTooltipModule],
  styleUrl: "./ai-message-text.component.scss",
  template: `@for (segment of segments(); track $index) {
    @if (segment.kind === "text") {
      <span class="ai-text">{{ segment.text }}</span>
    } @else if (segment.known) {
      <button
        type="button"
        class="ai-player-chip"
        (click)="playerSelected.emit(segment.id)"
        [attr.aria-label]="'Open details for ' + segment.name"
      >
        <span class="ai-player-chip-name">{{ segment.name }}</span>
        @if (positionById().get(segment.id); as pos) {
          <span class="ai-player-chip-pos pos-{{ pos.toLowerCase() }}">{{ pos }}</span>
        }
      </button>
    } @else {
      <span class="ai-player-unknown" matTooltip="Not in FF-DA data — verify"
        >{{ segment.name
        }}<mat-icon class="ai-player-unknown-icon" aria-label="Not in FF-DA data — verify"
          >warning_amber</mat-icon
        ></span
      >
    }
  }`,
})
export class AiMessageTextComponent {
  readonly text = input.required<string>();
  /** Ids from the Draft context sent with the request. */
  readonly knownIds = input.required<readonly string[]>();
  readonly streaming = input(false);
  readonly positionById = input<ReadonlyMap<string, string>>(new Map());
  readonly playerSelected = output<string>();

  private readonly knownSet = computed(() => new Set(this.knownIds()));

  protected readonly segments = computed((): AiSegment[] =>
    parsePlayerRefs(this.text(), this.knownSet(), this.streaming()),
  );
}
