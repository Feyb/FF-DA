import { ChangeDetectionStrategy, Component, computed, input, output } from "@angular/core";
import type { BoardNote } from "./manager-profile.util";

/** The habits of a manager on a board. A tap anywhere on the positioned parent opens his profile. */
@Component({
  selector: "app-manager-note",
  host: { class: "contents" },
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      type="button"
      class="w-full cursor-pointer rounded-sm text-3xs leading-tight text-ink-muted before:absolute before:inset-0 before:rounded-[6px] hover:before:bg-primary/8 focus-visible:before:outline-2 focus-visible:before:outline-primary"
      [attr.aria-label]="label()"
      (click)="opened.emit()"
    >
      @for (habit of note().habits; track habit) {
        <span class="block font-semibold text-primary">{{ habit }}</span>
      }
      <span class="block">{{ note().drafts }}</span>
    </button>
  `,
})
export class ManagerNoteComponent {
  readonly note = input.required<BoardNote>();
  readonly manager = input.required<string>();
  readonly opened = output<void>();

  protected readonly label = computed(
    () =>
      `Draft habits of ${this.manager()}: ${[...this.note().habits, this.note().drafts].join(", ")}`,
  );
}
