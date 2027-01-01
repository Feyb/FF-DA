import { ChangeDetectionStrategy, Component, input } from "@angular/core";
import { DraftPlayerRow } from "../../../core/models";
import { MockPick } from "../mock-draft-engine.util";
import { MockTeamRoster } from "../mock-draft.store";

@Component({
  selector: "app-mock-board-grid",
  host: { class: "block w-full" },
  templateUrl: "./mock-board-grid.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MockBoardGridComponent {
  readonly grid = input.required<(MockPick | null)[][]>();
  readonly teams = input.required<MockTeamRoster[]>();
  readonly rowById = input.required<Map<string, DraftPlayerRow>>();
  readonly currentPickNo = input<number | null>(null);

  protected row(pick: MockPick | null): DraftPlayerRow | null {
    return pick ? (this.rowById().get(pick.playerId) ?? null) : null;
  }

  protected columns(): string {
    return `2.25rem repeat(${this.teams().length}, minmax(6.5rem, 1fr))`;
  }
}
