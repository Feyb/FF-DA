import { ChangeDetectionStrategy, Component, computed, input } from "@angular/core";
import { LeagueStandingEntry } from "../../../core/models";

type Pos = "QB" | "RB" | "WR" | "TE";

@Component({
  selector: "app-team-view-standings-panel",
  templateUrl: "./team-view-standings-panel.component.html",
  styleUrl: "./team-view-standings-panel.component.scss",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TeamViewStandingsPanelComponent {
  readonly standings = input.required<LeagueStandingEntry[]>();
  readonly selectedRosterId = input<number | null>(null);

  protected readonly positions: Pos[] = ["QB", "RB", "WR", "TE"];

  private readonly maxScore = computed(() =>
    Math.max(1, ...this.standings().map((e) => e.combinedScore)),
  );

  protected readonly hasRecords = computed(() =>
    this.standings().some((e) => e.wins + e.losses + e.ties > 0),
  );

  /** Width % of each positional segment relative to the league's best total. */
  protected segment(entry: LeagueStandingEntry, pos: Pos): number {
    return (entry.positionScores[pos] / this.maxScore()) * 100;
  }

  protected compact(value: number): string {
    return value >= 1000 ? `${(value / 1000).toFixed(0)}k` : String(Math.round(value));
  }

  protected avatarUrl(avatar: string | null): string | null {
    return avatar ? `https://sleepercdn.com/avatars/thumbs/${avatar}` : null;
  }
}
