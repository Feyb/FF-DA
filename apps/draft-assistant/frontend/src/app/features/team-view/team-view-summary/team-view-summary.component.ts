import { ChangeDetectionStrategy, Component, computed, input } from "@angular/core";

import { DraftPick, LeagueStandingEntry, TeamViewPlayer } from "../../../core/models";

type Pos = "QB" | "RB" | "WR" | "TE";

interface PositionTile {
  pos: Pos;
  score: number;
  rank: number;
  /** 0–100, relative to the best team at that position. */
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
  templateUrl: "./team-view-summary.component.html",
  styleUrl: "./team-view-summary.component.scss",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TeamViewSummaryComponent {
  readonly standings = input.required<LeagueStandingEntry[]>();
  readonly selectedRosterId = input.required<number | null>();
  readonly starters = input.required<TeamViewPlayer[]>();
  readonly rosterPlayers = input.required<TeamViewPlayer[]>();
  readonly futurePicks = input.required<DraftPick[]>();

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

  protected avatarUrl(avatar: string | null): string | null {
    return avatar ? `https://sleepercdn.com/avatars/thumbs/${avatar}` : null;
  }

  protected ordinal(n: number): string {
    const s = ["th", "st", "nd", "rd"];
    const v = n % 100;
    return n + (s[(v - 20) % 10] ?? s[v] ?? s[0]);
  }

  protected rankClass(rank: number): string {
    const size = this.leagueSize() || 12;
    if (rank <= Math.ceil(size / 3)) return "rank rank--good";
    if (rank > size - Math.ceil(size / 3)) return "rank rank--bad";
    return "rank";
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
