import { ChangeDetectionStrategy, Component, computed, inject } from "@angular/core";
import { DecimalPipe } from "@angular/common";
import { MatButtonModule } from "@angular/material/button";
import { MatButtonToggleModule } from "@angular/material/button-toggle";
import { MatCardModule } from "@angular/material/card";
import { MatFormFieldModule } from "@angular/material/form-field";
import { MatIconModule } from "@angular/material/icon";
import { MatInputModule } from "@angular/material/input";
import { MatSelectModule } from "@angular/material/select";
import { PageHeaderComponent } from "../../shared/components/page-header";
import { LoadingStateComponent } from "../../shared/components/loading-state";
import { ErrorStateComponent } from "../../shared/components/error-state";
import { PickExplanationComponent } from "../draft/pick-explanation/pick-explanation.component";
import { DRAFT_MODE_LABELS, DraftMode } from "../draft/config/mode-weights";
import { MockBoardGridComponent } from "./mock-board-grid/mock-board-grid.component";
import { MockDraftStore, MockPositionFilter } from "./mock-draft.store";
import {
  MOCK_MAX_ROUNDS,
  MOCK_MAX_TEAMS,
  MOCK_MIN_ROUNDS,
  MOCK_MIN_TEAMS,
  MockFormat,
  MockSpeed,
} from "./mock-draft-engine.util";

@Component({
  selector: "app-mock-draft",
  templateUrl: "./mock-draft.component.html",
  styleUrl: "./mock-draft.component.scss",
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [MockDraftStore],
  imports: [
    DecimalPipe,
    MatButtonModule,
    MatButtonToggleModule,
    MatCardModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
    PageHeaderComponent,
    LoadingStateComponent,
    ErrorStateComponent,
    PickExplanationComponent,
    MockBoardGridComponent,
  ],
})
export class MockDraftComponent {
  protected readonly store = inject(MockDraftStore);

  protected readonly teamOptions = Array.from(
    { length: MOCK_MAX_TEAMS - MOCK_MIN_TEAMS + 1 },
    (_, i) => MOCK_MIN_TEAMS + i,
  );
  protected readonly minRounds = MOCK_MIN_ROUNDS;
  protected readonly maxRounds = MOCK_MAX_ROUNDS;
  protected readonly modes: { value: DraftMode; label: string }[] = (
    ["startup", "rookie", "redraft"] as DraftMode[]
  ).map((value) => ({ value, label: DRAFT_MODE_LABELS[value] }));
  protected readonly positions: MockPositionFilter[] = ["ALL", "QB", "RB", "WR", "TE"];

  protected readonly slotOptions = computed(() =>
    Array.from({ length: this.store.settings().teams }, (_, i) => i + 1),
  );

  protected readonly statusLabel = computed(() => {
    const pickNo = this.store.currentPickNo();
    const teams = this.store.settings().teams;
    const pickInRound = ((pickNo - 1) % teams) + 1;
    const label = `Pick ${pickNo} · R${this.store.currentRound()}.${String(pickInRound).padStart(2, "0")}`;
    if (this.store.isUserTurn()) return `${label} — you're on the clock`;
    const team = this.store.teamRosters()[this.store.onClockSlot() - 1];
    return `${label} — ${team?.name ?? "CPU"} is picking…`;
  });

  protected readonly userGrade = computed(
    () => this.store.grades().find((g) => g.slot === this.store.userSlot()) ?? null,
  );

  protected readonly hasUserPick = computed(() => this.store.picks().some((p) => p.isUser));

  protected readonly recentPicks = computed(() => [...this.store.picks()].reverse().slice(0, 8));

  protected setTeams(teams: number): void {
    this.store.updateSettings({ teams });
  }

  protected setSlot(value: number | "random"): void {
    this.store.updateSettings({ userSlot: value === "random" ? null : value });
  }

  protected setRounds(raw: string): void {
    const rounds = Number(raw);
    if (Number.isFinite(rounds)) this.store.updateSettings({ rounds });
  }

  protected setFormat(format: MockFormat): void {
    this.store.updateSettings({ format });
  }

  protected setMode(mode: DraftMode): void {
    this.store.updateSettings({ mode });
  }

  protected setSpeed(speed: MockSpeed): void {
    this.store.updateSettings({ speed });
  }

  protected start(): void {
    void this.store.start();
  }

  protected onSearch(event: Event): void {
    this.store.setSearchQuery((event.target as HTMLInputElement).value);
  }

  protected playerName(playerId: string): string {
    return this.store.rowById().get(playerId)?.fullName ?? playerId;
  }

  protected playerPos(playerId: string): string {
    return this.store.rowById().get(playerId)?.position ?? "";
  }

  protected teamName(slot: number): string {
    return this.store.teamRosters()[slot - 1]?.name ?? `Team ${slot}`;
  }
}
