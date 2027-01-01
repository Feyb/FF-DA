import { ChangeDetectionStrategy, Component, computed, input } from "@angular/core";

import { ordinal } from "../../../core/utils/format.util";
import { avatarUrl } from "../../../shared/directives/sleeper-image.directive";
import { DraftPick, LeagueStandingEntry, TeamViewPlayer } from "../../../core/models";

type Pos = "QB" | "RB" | "WR" | "TE";

interface PositionTile {
  pos: Pos;
  score: number;
  rank: number;
  pct: number;
}

interface PickChip {
  round: number;
  acquired: boolean;
  title: string;
}

interface PickSeason {
  season: string;
  picks: PickChip[];
}

@Component({
  selector: "app-team-view-summary",
  host: { class: "block" },
  templateUrl: "./team-view-summary.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TeamViewSummaryComponent {
  readonly standings = input.required<LeagueStandingEntry[]>();
  readonly selectedRosterId = input.required<number | null>();
  readonly starters = input.required<TeamViewPlayer[]>();
  readonly rosterPlayers = input.required<TeamViewPlayer[]>();
  readonly futurePicks = input.required<DraftPick[]>();
  protected readonly avatarUrl = avatarUrl;

  protected readonly chip =
    "bg-panel bg-linear-120 from-primary/22 via-blue-500/14 via-60% to-primary/6 inset-ring inset-ring-primary/18";
  protected readonly accentChip =
    "bg-panel bg-linear-120 from-primary/38 to-blue-500/22 inset-ring inset-ring-primary/35";
  protected readonly positions: Pos[] = ["QB", "RB", "WR", "TE"];

  protected readonly mine = computed(
    () => this.standings().find((e) => e.rosterId === this.selectedRosterId()) ?? null,
  );

  protected readonly leagueSize = computed(() => this.standings().length);

  protected readonly hasRecord = computed(() => {
    const m = this.mine();
    return !!m && m.wins + m.losses + m.ties > 0;
  });

  protected readonly tiles = computed<PositionTile[]>(() => {
    const mine = this.mine();
    if (!mine) return [];
    return this.positions.map((pos) => {
      const scores = this.standings().map((e) => e.positionScores[pos]);
      const max = Math.max(...scores, 1);
      const score = mine.positionScores[pos];
      const rank = 1 + scores.filter((s) => s > score).length;
      return { pos, score, rank, pct: Math.round((score / max) * 100) };
    });
  });

  protected readonly starterAge = computed(() => this.avgAge(this.starters()));
  protected readonly rosterAge = computed(() => this.avgAge(this.rosterPlayers()));

  protected readonly pickSeasons = computed<PickSeason[]>(() => {
    const names = new Map(this.standings().map((e) => [e.rosterId, e.ownerDisplayName]));
    const bySeason = new Map<string, PickChip[]>();
    for (const pick of this.futurePicks()) {
      const acquired = pick.original_roster_id !== pick.roster_id;
      const via = names.get(pick.original_roster_id) ?? `Roster ${pick.original_roster_id}`;
      const chips = bySeason.get(pick.season) ?? [];
      chips.push({
        round: pick.round,
        acquired,
        title: `${pick.season} Round ${pick.round}${acquired ? ` (via ${via})` : ""}`,
      });
      bySeason.set(pick.season, chips);
    }
    return [...bySeason.entries()].map(([season, picks]) => ({ season, picks }));
  });

  protected readonly ordinal = ordinal;

  protected rankTone(rank: number): string {
    const third = Math.ceil((this.leagueSize() || 12) / 3);
    if (rank <= third) return "text-success";
    return rank > (this.leagueSize() || 12) - third ? "text-danger" : "text-foreground/75";
  }

  protected compact(value: number): string {
    return value >= 1000 ? `${(value / 1000).toFixed(1)}k` : String(Math.round(value));
  }

  private avgAge(players: TeamViewPlayer[]): string {
    const ages = players.map((p) => p.age).filter((a): a is number => a !== null);
    if (ages.length === 0) return "—";
    return (ages.reduce((a, b) => a + b, 0) / ages.length).toFixed(1);
  }
}
