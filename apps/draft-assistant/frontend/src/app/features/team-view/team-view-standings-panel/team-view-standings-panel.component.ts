import { ChangeDetectionStrategy, Component, computed, input } from "@angular/core";
import { LeagueStandingEntry } from "../../../core/models";
import { avatarUrl } from "../../../shared/directives/sleeper-image.directive";

type Pos = "QB" | "RB" | "WR" | "TE";

@Component({
  selector: "app-team-view-standings-panel",
  host: { class: "block" },
  templateUrl: "./team-view-standings-panel.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TeamViewStandingsPanelComponent {
  readonly standings = input.required<LeagueStandingEntry[]>();
  readonly selectedRosterId = input<number | null>(null);

  protected readonly avatarUrl = avatarUrl;
  protected readonly positions: Pos[] = ["QB", "RB", "WR", "TE"];

  private readonly maxScore = computed(() =>
    Math.max(1, ...this.standings().map((e) => e.combinedScore)),
  );

  protected readonly hasRecords = computed(() =>
    this.standings().some((e) => e.wins + e.losses + e.ties > 0),
  );

  protected segment(entry: LeagueStandingEntry, pos: Pos): number {
    return (entry.positionScores[pos] / this.maxScore()) * 100;
  }

  protected compact(value: number): string {
    return value >= 1000 ? `${(value / 1000).toFixed(0)}k` : String(Math.round(value));
  }
}
