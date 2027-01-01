import { ChangeDetectionStrategy, Component, computed, inject } from "@angular/core";
import { formatNumber } from "@angular/common";
import { ZardButtonComponent } from "@/shared/components/button";
import { NgIcon } from "@ng-icons/core";
import { injectOverlayClose } from "@/shared/overlay-close";
import { isSleeperRookieDraft } from "../../../core/adapters/sleeper/sleeper-draft.util";
import { ordinal, signed } from "../../../core/utils/format.util";
import { AppStore } from "../../../core/state/app.store";
import { DraftStore } from "../draft.store";
import { TeamDraftGrade } from "./draft-grade.util";
import { DraftReportGrades, gradeDraftReport } from "./grade-draft-report.util";
import { RookiePositionRank, RookieTeamGrade } from "./rookie-grade.util";

/** For drafts without a matching league, e.g. opened by URL. */
export const DEFAULT_REPORT_ROSTER_POSITIONS = ["QB", "RB", "RB", "WR", "WR", "TE", "FLEX"];

interface FactChip {
  label: string;
  tone: string;
  title?: string;
}

interface TeamFact {
  label: string;
  value?: string;
  title?: string;
  chips?: FactChip[];
}

/**
 * Opened with the Draft page's injector, so that it reads the same DraftStore and updates live.
 */
@Component({
  selector: "app-draft-report",
  host: { class: "block h-full overflow-y-auto bg-background text-foreground" },
  templateUrl: "./draft-report.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ZardButtonComponent, NgIcon],
})
export class DraftReportComponent {
  private readonly store = inject(DraftStore);
  private readonly appStore = inject(AppStore);
  protected readonly close = injectOverlayClose();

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

  protected readonly teams = computed(() => {
    const report = this.report();
    if (!report) return [];
    return report.kind === "rookie"
      ? report.teams.map((team) => ({ ...team, facts: this.rookieFacts(team) }))
      : report.teams.map((team) => ({ ...team, facts: lineupFacts(team) }));
  });
  protected readonly rankWord = computed(() => (this.isRookieDraft() ? "rookie rank" : "rank"));
  protected readonly gradeColors: Record<string, string> = {
    A: "bg-green-700",
    B: "bg-blue-600",
    C: "bg-amber-700",
    D: "bg-red-700",
    F: "bg-red-700",
  };

  protected readonly isComplete = computed(
    () => (this.draft()?.status ?? "").toLowerCase() === "complete",
  );

  private rookieFacts(team: RookieTeamGrade): TeamFact[] {
    const facts: TeamFact[] = [
      {
        label: "Slot value",
        value: signed(team.slotSurplus),
        title: "Σ value above what the pick slot is worth",
      },
    ];
    if (this.hasLeagueRosters()) {
      facts.push({
        label: "Need fit",
        value: signed(team.needFit),
        title: "Strength added, need positions count fully",
      });
    }
    if (team.positionRanks.length > 0) {
      facts.push({ label: "League rank", chips: team.positionRanks.map(rankChip) });
    }
    return facts;
  }
}

function lineupFacts(team: TeamDraftGrade): TeamFact[] {
  return [
    { label: "Lineup", value: formatNumber(team.lineupStrength, "en", "1.0-0") },
    { label: "Total value", value: formatNumber(team.totalValue, "en", "1.0-0") },
    {
      label: "Starters",
      chips: team.balance.map((b) => ({
        label: `${b.slot} ${b.filled}/${b.needed}`,
        tone: b.filled < b.needed ? "border-red-700 text-red-700" : "",
      })),
    },
  ];
}

function rankChip(r: RookiePositionRank): FactChip {
  const change = `${ordinal(r.before)}→${ordinal(r.after)}`;
  return {
    label: `${r.position} ${r.after === r.before ? ordinal(r.after) : change}`,
    title: `${r.position}: ${ordinal(r.before)} → ${ordinal(r.after)} of ${r.teams}${r.wasNeed ? " (was a need)" : ""}`,
    tone:
      r.after < r.before
        ? "border-success text-success"
        : r.isNeed
          ? "border-danger text-danger"
          : "",
  };
}
