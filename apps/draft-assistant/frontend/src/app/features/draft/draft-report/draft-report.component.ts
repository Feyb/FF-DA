import { ChangeDetectionStrategy, Component, computed, inject } from "@angular/core";
import { DecimalPipe } from "@angular/common";
import { MatButtonModule } from "@angular/material/button";
import { MatDialogRef } from "@angular/material/dialog";
import { MatIconModule } from "@angular/material/icon";
import { isSleeperRookieDraft } from "../../../core/adapters/sleeper/sleeper-draft.util";
import { AppStore } from "../../../core/state/app.store";
import { DraftStore } from "../draft.store";
import { gradeDraft, TeamDraftGrade } from "./draft-grade.util";
import { buildDraftGradeInput } from "./draft-report-input.util";

/** Lineup used when no matching league is selected (e.g. Direct URL drafts). REQ-DG-04. */
export const DEFAULT_REPORT_ROSTER_POSITIONS = ["QB", "RB", "RB", "WR", "WR", "TE", "FLEX"];

/**
 * Full-screen Draft Report & Grades dialog (REQ-DG-01 to REQ-DG-10).
 * Opened lazily from DraftComponent with the Draft page's injector, so it reads
 * the same component-provided DraftStore and updates live while the draft runs.
 */
@Component({
  selector: "app-draft-report",
  templateUrl: "./draft-report.component.html",
  styleUrl: "./draft-report.component.scss",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DecimalPipe, MatButtonModule, MatIconModule],
})
export class DraftReportComponent {
  private readonly store = inject(DraftStore);
  private readonly appStore = inject(AppStore);
  private readonly dialogRef = inject(MatDialogRef<DraftReportComponent>, { optional: true });

  protected readonly draft = this.store.selectedDraft;

  /** True when roster_positions came from the selected league rather than the default. */
  protected readonly usesLeagueLineup = computed(() => {
    const league = this.appStore.selectedLeague();
    const draft = this.draft();
    return !!league && !!draft && league.league_id === draft.league_id;
  });

  protected readonly grades = computed((): TeamDraftGrade[] => {
    const draft = this.draft();
    if (!draft) return [];
    const valueByPlayer = new Map<string, number | null>();
    for (const [pid, v] of this.store.baseValueByPlayer()) valueByPlayer.set(pid, v.baseValue);
    const rosterPositions = this.usesLeagueLineup()
      ? (this.appStore.selectedLeague()?.roster_positions ?? DEFAULT_REPORT_ROSTER_POSITIONS)
      : DEFAULT_REPORT_ROSTER_POSITIONS;
    return gradeDraft(
      buildDraftGradeInput({
        draft,
        picks: this.store.picks(),
        rows: this.store.rows(),
        valueByPlayer,
        rosterDisplayNames: this.store.rosterDisplayNames(),
        rosterPositions,
        userRosterId: this.store.userRosterId(),
        rookiePool: isSleeperRookieDraft(draft),
      }),
    );
  });

  protected readonly isComplete = computed(
    () => (this.draft()?.status ?? "").toLowerCase() === "complete",
  );

  protected gradeClass(grade: string): string {
    return `grade--${grade.charAt(0).toLowerCase()}`;
  }

  protected close(): void {
    this.dialogRef?.close();
  }
}
