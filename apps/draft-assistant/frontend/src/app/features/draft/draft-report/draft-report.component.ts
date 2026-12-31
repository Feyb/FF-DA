import { ChangeDetectionStrategy, Component, computed, inject } from "@angular/core";
import { DecimalPipe } from "@angular/common";
import { ZardButtonComponent } from "@/shared/components/button";
import { NgIcon } from "@ng-icons/core";
import { injectOverlayClose } from "@/shared/overlay-close";
import { isSleeperRookieDraft } from "../../../core/adapters/sleeper/sleeper-draft.util";
import { AppStore } from "../../../core/state/app.store";
import { DraftStore } from "../draft.store";
import { TeamDraftGrade } from "./draft-grade.util";
import { DraftReportGrades, gradeDraftReport } from "./grade-draft-report.util";
import { RookiePositionRank, RookieTeamGrade } from "./rookie-grade.util";

/** For drafts without a matching league, e.g. opened by URL. */
export const DEFAULT_REPORT_ROSTER_POSITIONS = ["QB", "RB", "RB", "WR", "WR", "TE", "FLEX"];

/**
 * Opened with the Draft page's injector, so that it reads the same DraftStore and updates live.
 */
@Component({
  selector: "app-draft-report",
  templateUrl: "./draft-report.component.html",
  styleUrl: "./draft-report.component.scss",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DecimalPipe, ZardButtonComponent, NgIcon],
})
export class DraftReportComponent {
  private readonly store = inject(DraftStore);
  private readonly appStore = inject(AppStore);
  private readonly closeOverlay = injectOverlayClose();

  protected readonly draft = this.store.selectedDraft;

  protected readonly usesLeagueLineup = computed(() => {
    const league = this.appStore.selectedLeague();
    const draft = this.draft();
    return !!league && !!draft && league.league_id === draft.league_id;
  });

  protected readonly isRookieDraft = computed(() => {
    const draft = this.draft();
    return !!draft && isSleeperRookieDraft(draft);
  });

  protected readonly hasLeagueRosters = computed(
    () => this.usesLeagueLineup() && this.store.leagueRosters().length >= 2,
  );

  private readonly report = computed((): DraftReportGrades | null => {
    const draft = this.draft();
    if (!draft) return null;
    const valueByPlayer = new Map<string, number | null>();
    for (const [pid, v] of this.store.baseValueByPlayer()) valueByPlayer.set(pid, v.baseValue);
    const rosterPositions = this.usesLeagueLineup()
      ? (this.appStore.selectedLeague()?.roster_positions ?? DEFAULT_REPORT_ROSTER_POSITIONS)
      : DEFAULT_REPORT_ROSTER_POSITIONS;
    return gradeDraftReport({
      draft,
      picks: this.store.picks(),
      rows: this.store.rows(),
      valueByPlayer,
      rosterDisplayNames: this.store.rosterDisplayNames(),
      rosterPositions,
      userRosterId: this.store.userRosterId(),
      rookiePool: this.isRookieDraft(),
      leagueRosters: this.hasLeagueRosters() ? this.store.leagueRosters() : [],
    });
  });

  protected readonly rookieGrades = computed((): RookieTeamGrade[] => {
    const report = this.report();
    return report?.kind === "rookie" ? report.teams : [];
  });

  protected readonly grades = computed((): TeamDraftGrade[] => {
    const report = this.report();
    return report?.kind === "lineup" ? report.teams : [];
  });

  protected readonly isComplete = computed(
    () => (this.draft()?.status ?? "").toLowerCase() === "complete",
  );

  protected ordinal(n: number): string {
    const mod100 = n % 100;
    if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
    return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
  }

  protected rankChipClass(r: RookiePositionRank): string {
    if (r.after < r.before) return "rank-chip rank-chip--up";
    if (r.isNeed) return "rank-chip rank-chip--need";
    return "rank-chip";
  }

  protected gradeClass(grade: string): string {
    return `grade--${grade.charAt(0).toLowerCase()}`;
  }

  protected close(): void {
    this.closeOverlay();
  }
}
