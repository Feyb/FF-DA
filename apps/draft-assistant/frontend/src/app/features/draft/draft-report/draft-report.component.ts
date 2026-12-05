import { ChangeDetectionStrategy, Component, computed, inject } from "@angular/core";
import { DecimalPipe } from "@angular/common";
import { ZardButtonComponent } from "@/shared/components/button";
import { NgIcon } from "@ng-icons/core";
import { injectOverlayClose } from "@/shared/overlay-close";
import { isSleeperRookieDraft } from "../../../core/adapters/sleeper/sleeper-draft.util";
import { AppStore } from "../../../core/state/app.store";
import { DraftStore } from "../draft.store";
import { gradeDraft, TeamDraftGrade } from "./draft-grade.util";
import { buildDraftGradeInput } from "./draft-report-input.util";
import { gradeRookieDraft, RookiePositionRank, RookieTeamGrade } from "./rookie-grade.util";
import { StrengthPlayer } from "../utils/roster-strength.util";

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
  imports: [DecimalPipe, ZardButtonComponent, NgIcon],
})
export class DraftReportComponent {
  private readonly store = inject(DraftStore);
  private readonly appStore = inject(AppStore);
  private readonly closeOverlay = injectOverlayClose();

  protected readonly draft = this.store.selectedDraft;

  /** True when roster_positions came from the selected league rather than the default. */
  protected readonly usesLeagueLineup = computed(() => {
    const league = this.appStore.selectedLeague();
    const draft = this.draft();
    return !!league && !!draft && league.league_id === draft.league_id;
  });

  /** Rookie drafts get their own grading (value for slot + need fit). REQ-DG-11. */
  protected readonly isRookieDraft = computed(() => {
    const draft = this.draft();
    return !!draft && isSleeperRookieDraft(draft);
  });

  /** League rosters are known → need fit and position ranks are shown. */
  protected readonly hasLeagueRosters = computed(
    () => this.usesLeagueLineup() && this.store.leagueRosters().length >= 2,
  );

  protected readonly rookieGrades = computed((): RookieTeamGrade[] => {
    const draft = this.draft();
    if (!draft || !this.isRookieDraft()) return [];
    const valueByPlayer = new Map<string, number | null>();
    for (const [pid, v] of this.store.baseValueByPlayer()) valueByPlayer.set(pid, v.baseValue);
    const rosterPositions = this.usesLeagueLineup()
      ? (this.appStore.selectedLeague()?.roster_positions ?? DEFAULT_REPORT_ROSTER_POSITIONS)
      : DEFAULT_REPORT_ROSTER_POSITIONS;
    const base = buildDraftGradeInput({
      draft,
      picks: this.store.picks(),
      rows: this.store.rows(),
      valueByPlayer,
      rosterDisplayNames: this.store.rosterDisplayNames(),
      rosterPositions,
      userRosterId: this.store.userRosterId(),
      rookiePool: true,
    });
    const strengthPlayers = new Map<string, StrengthPlayer>();
    for (const row of this.store.rows()) {
      strengthPlayers.set(row.playerId, {
        playerId: row.playerId,
        position: row.position,
        value: valueByPlayer.get(row.playerId) ?? null,
        age: row.age,
      });
    }
    return gradeRookieDraft({
      teams: base.teams,
      picks: base.picks,
      players: base.players,
      teamsCount: base.teamsCount,
      rosters: this.hasLeagueRosters() ? this.store.leagueRosters() : [],
      strengthPlayers,
      rosterPositions,
      applyAgeDiscount: true,
    });
  });

  protected readonly grades = computed((): TeamDraftGrade[] => {
    const draft = this.draft();
    if (!draft || this.isRookieDraft()) return [];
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
