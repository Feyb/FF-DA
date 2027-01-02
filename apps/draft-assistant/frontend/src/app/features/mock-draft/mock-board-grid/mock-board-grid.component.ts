import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  input,
  linkedSignal,
  signal,
} from "@angular/core";
import { FormsModule } from "@angular/forms";
import { ZardNativeSelectDirective } from "@/shared/components/native-select";
import { DraftPlayerRow } from "../../../core/models";
import { MockPick } from "../mock-draft-engine.util";
import { MockTeamRoster } from "../mock-draft.store";

/** Names stay readable down to this width. */
const MIN_COLUMN_PX = 72;
const GAP_PX = 2;
const ROUND_COLUMN_PX = 36;

interface Cell {
  pick: MockPick | null;
  isUser: boolean;
  player: { firstName: string; lastName: string; fullName: string; position: string } | null;
}

/** All teams side by side, or one team at a time where the columns would get too narrow. */
@Component({
  selector: "app-mock-board-grid",
  host: { class: "block w-full" },
  templateUrl: "./mock-board-grid.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, ZardNativeSelectDirective],
})
export class MockBoardGridComponent {
  readonly grid = input.required<(MockPick | null)[][]>();
  readonly teams = input.required<MockTeamRoster[]>();
  readonly rowById = input.required<Map<string, DraftPlayerRow>>();
  /** The status bar of a running draft sticks above the team names. */
  readonly belowBar = input(false);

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

  private readonly userSlot = computed(() => this.teams().find((t) => t.isUser)?.slot ?? 1);
  protected readonly shownSlot = linkedSignal(() => this.userSlot());

  protected readonly rounds = computed((): Cell[][] => {
    const teams = this.teams();
    return this.grid().map((round) =>
      round.map((pick, i) => ({ pick, isUser: teams[i].isUser, player: this.playerOf(pick) })),
    );
  });

  constructor() {
    const element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const observer = new ResizeObserver(([entry]) => this.width.set(entry.contentRect.width));
    observer.observe(element);
    inject(DestroyRef).onDestroy(() => observer.disconnect());
  }

  private playerOf(pick: MockPick | null): Cell["player"] {
    const row = pick && this.rowById().get(pick.playerId);
    if (!row) return null;
    const { fullName, position } = row;
    const [firstName, ...rest] = fullName.split(" ");
    return { firstName, lastName: rest.join(" "), fullName, position };
  }
}
