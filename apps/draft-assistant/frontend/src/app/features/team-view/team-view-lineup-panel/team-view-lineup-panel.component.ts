import { ChangeDetectionStrategy, Component, computed, input, output } from "@angular/core";
import { NgClass } from "@angular/common";
import { MatIconModule } from "@angular/material/icon";
import {
  LineupSuggestion,
  MatchupGrade,
  PlayerMatchup,
  TeamViewPlayer,
} from "../../../core/models";
import { StartSitScoreSource } from "../../../core/services/lineup-suggestion.service";
import { StartSitPlan } from "../../../core/utils/start-sit.util";
import { TeamViewStartSitComponent } from "../team-view-start-sit/team-view-start-sit.component";

interface MatchupRow {
  player: TeamViewPlayer;
  matchup: PlayerMatchup | null;
}

@Component({
  selector: "app-team-view-lineup-panel",
  templateUrl: "./team-view-lineup-panel.component.html",
  styleUrl: "./team-view-lineup-panel.component.scss",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgClass, MatIconModule, TeamViewStartSitComponent],
})
export class TeamViewLineupPanelComponent {
  readonly starters = input.required<TeamViewPlayer[]>();
  readonly bench = input.required<TeamViewPlayer[]>();
  readonly matchups = input.required<Map<string, PlayerMatchup>>();
  readonly suggestions = input.required<LineupSuggestion[]>();
  readonly currentWeek = input<number | null>(null);
  /** Week shown by the Start/Sit optimizer and matchup grades (REQ-SS-07). */
  readonly selectedWeek = input<number | null>(null);
  readonly maxWeek = input(18);
  readonly startSitPlan = input<StartSitPlan | null>(null);
  readonly startSitSource = input<StartSitScoreSource | null>(null);
  readonly startSitLoading = input(false);
  readonly weekChange = output<number>();

  protected readonly starterRows = computed<MatchupRow[]>(() =>
    this.starters()
      .filter((p) => ["QB", "RB", "WR", "TE"].includes(p.position))
      .map((p) => ({ player: p, matchup: this.matchups().get(p.playerId) ?? null })),
  );

  protected readonly benchRows = computed<MatchupRow[]>(() =>
    this.bench()
      .filter((p) => ["QB", "RB", "WR", "TE"].includes(p.position))
      .map((p) => ({ player: p, matchup: this.matchups().get(p.playerId) ?? null })),
  );

  protected gradeClass(grade: MatchupGrade | null | undefined): string {
    if (!grade) return "grade-unknown";
    return `grade-${grade.toLowerCase()}`;
  }

  protected avgPtsLabel(pts: number | null): string {
    return pts != null ? pts.toFixed(1) : "—";
  }

  protected rankLabel(rank: number | null): string {
    return rank != null ? `#${rank}` : "—";
  }

  protected opponentLabel(matchup: PlayerMatchup | null): string {
    if (!matchup) return "—";
    if (matchup.onBye) return "BYE";
    return matchup.opponentTeam ?? "—";
  }
}
