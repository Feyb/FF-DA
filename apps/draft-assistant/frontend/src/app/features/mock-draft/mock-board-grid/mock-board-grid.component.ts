import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  input,
  linkedSignal,
  output,
  signal,
} from "@angular/core";
import { FormsModule } from "@angular/forms";
import { ZardNativeSelectDirective } from "@/shared/components/native-select";
import { DraftPlayerRow } from "../../../core/models";
import { ManagerNoteComponent } from "../../draft/manager-profile/manager-note.component";
import type { BoardNote } from "../../draft/manager-profile/manager-profile.util";
import { MockBoardCell, MockTeamRoster } from "../mock-draft.store";

/** Names stay readable down to this width. */
const MIN_COLUMN_PX = 72;
const GAP_PX = 2;
const ROUND_COLUMN_PX = 36;

interface Cell extends MockBoardCell {
  player: { firstName: string; lastName: string; fullName: string; position: string } | null;
}

/** All teams side by side, or one team at a time where the columns would get too narrow. */
@Component({
  selector: "app-mock-board-grid",
  host: { class: "block w-full" },
  templateUrl: "./mock-board-grid.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, ManagerNoteComponent, ZardNativeSelectDirective],
})
export class MockBoardGridComponent {
  readonly grid = input.required<MockBoardCell[][]>();
  readonly teams = input.required<MockTeamRoster[]>();
  readonly rowById = input.required<Map<string, DraftPlayerRow>>();
  /** The status bar of a running draft sticks above the team names. */
  readonly belowBar = input(false);
  /** By roster. Empty without league mates. */
  readonly managerNotes = input<ReadonlyMap<number, BoardNote>>(new Map());

  readonly managerOpened = output<number>();
  readonly playerOpened = output<string>();

  private readonly width = signal<number | null>(null);

  protected readonly view = computed((): "board" | "team" | null => {
    const width = this.width();
    if (width === null) return null;
    const needed = ROUND_COLUMN_PX + this.teams().length * (MIN_COLUMN_PX + GAP_PX);
    return width >= needed ? "board" : "team";
  });

  protected readonly columns = computed(
    () => `${ROUND_COLUMN_PX}px repeat(${this.teams().length}, minmax(0, 1fr))`,
  );

  protected readonly shownTeam = computed(() =>
    this.teams().find((t) => t.slot === this.shownSlot()),
  );

  private readonly userSlot = computed(() => this.teams().find((t) => t.isUser)?.slot ?? 1);
  protected readonly shownSlot = linkedSignal(() => this.userSlot());

  protected readonly rounds = computed((): Cell[][] =>
    this.grid().map((round) =>
      round.map((cell) => ({ ...cell, player: this.playerOf(cell.pick) })),
    ),
  );

  /** With trades a team can have several picks in a round, or none. */
  protected readonly teamCells = computed((): Cell[] => {
    const rosterId = this.shownTeam()?.rosterId;
    return this.rounds()
      .flat()
      .filter((cell) => cell.rosterId === rosterId)
      .sort((a, b) => a.pickNo - b.pickNo);
  });

  constructor() {
    const element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const observer = new ResizeObserver(([entry]) => this.width.set(entry.contentRect.width));
    observer.observe(element);
    inject(DestroyRef).onDestroy(() => observer.disconnect());
  }

  /** The side panel can take the room for all teams, so the team stays in view. */
  protected openManager({ slot, rosterId }: MockTeamRoster): void {
    this.shownSlot.set(slot);
    this.managerOpened.emit(rosterId);
  }

  protected openPlayer({ pick, rosterId }: Cell): void {
    const owner = this.teams().find((t) => t.rosterId === rosterId);
    if (owner) this.shownSlot.set(owner.slot);
    this.playerOpened.emit(pick!.playerId);
  }

  private playerOf(pick: MockBoardCell["pick"]): Cell["player"] {
    const player = pick && (this.rowById().get(pick.playerId) ?? pick.keptPlayer);
    if (!player) return null;
    const { fullName, position } = player;
    const [firstName, ...rest] = fullName.split(" ");
    return { firstName, lastName: rest.join(" "), fullName, position };
  }
}
