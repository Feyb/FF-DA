import { ChangeDetectionStrategy, Component, computed, inject, input } from "@angular/core";

import { PLAYER_FALLBACK_IMAGE } from "../../../core/constants/images.constants";
import { PlayerMatchup, TeamViewPlayer } from "../../../core/models";
import { PlayerStatsDrawerService } from "../../../shared/components/player-stats-drawer/player-stats-drawer.service";

/** A single table row: a lineup slot (starters only) and the player in it (null = empty slot). */
export interface RosterTableRow {
  slot: string | null;
  player: TeamViewPlayer | null;
}

interface DetailPair {
  label: string;
  value: string;
}

const SLOT_LABELS: Record<string, string> = {
  SUPER_FLEX: "SF",
  FLEX: "FLX",
  REC_FLEX: "W/T",
  WRRB_FLEX: "W/R",
  IDP_FLEX: "IDP",
  DEF: "DEF",
};

const INJURY_ABBR: Record<string, string> = {
  Questionable: "Q",
  Doubtful: "D",
  Out: "O",
  IR: "IR",
  PUP: "PUP",
  Sus: "SUS",
  NA: "NA",
  DNR: "DNR",
  COV: "COV",
};

@Component({
  selector: "app-team-view-roster-table",
  templateUrl: "./team-view-roster-table.component.html",
  styleUrl: "./team-view-roster-table.component.scss",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TeamViewRosterTableComponent {
  readonly title = input.required<string>();
  readonly rows = input.required<RosterTableRow[]>();
  /** Show the slot column (starters). Non-starter tables show the player position instead. */
  readonly showSlot = input<boolean>(false);
  readonly matchups = input<Map<string, PlayerMatchup>>(new Map());
  readonly showMatchups = input<boolean>(false);
  readonly emptyMessage = input<string>("No players.");
  /** Hide the whole table when empty (used for IR / Taxi). */
  readonly hideWhenEmpty = input<boolean>(false);

  protected readonly playerFallbackImage = PLAYER_FALLBACK_IMAGE;
  private readonly drawer = inject(PlayerStatsDrawerService);

  protected readonly totalValue = computed(() =>
    this.rows().reduce((sum, row) => sum + (row.player?.ktcValue ?? 0), 0),
  );

  /** Open the shared stats drawer; ranking sources show as chips at its top. */
  protected openStats(player: TeamViewPlayer): void {
    this.drawer.open(player.playerId, this.details(player));
  }

  protected isOpen(playerId: string): boolean {
    return this.drawer.playerId() === playerId;
  }

  protected slotLabel(row: RosterTableRow): string {
    const slot = row.slot ?? row.player?.position ?? "—";
    return SLOT_LABELS[slot] ?? slot;
  }

  protected slotClass(row: RosterTableRow): string {
    const slot = row.slot ?? row.player?.position ?? "";
    switch (slot) {
      case "QB":
      case "RB":
      case "WR":
      case "TE":
        return `slot slot--${slot.toLowerCase()}`;
      case "SUPER_FLEX":
        return "slot slot--sf";
      case "FLEX":
      case "REC_FLEX":
      case "WRRB_FLEX":
        return "slot slot--flex";
      default:
        return "slot";
    }
  }

  protected tierClass(player: TeamViewPlayer): string {
    const tier = this.posTier(player);
    if (tier === null) return "avatar-ring";
    return `avatar-ring tier-${Math.max(1, Math.min(tier, 10))}`;
  }

  /** Flock positional tier (default tier source), falling back to KTC. */
  protected posTier(player: TeamViewPlayer): number | null {
    return player.flockAveragePositionalTier ?? player.ktcPositionalTier;
  }

  protected injuryAbbr(player: TeamViewPlayer): string | null {
    const status = player.injuryStatus;
    if (!status || status === "Healthy") return null;
    return INJURY_ABBR[status] ?? status.slice(0, 3).toUpperCase();
  }

  protected posRank(player: TeamViewPlayer): string {
    return player.ktcPositionalRank === null
      ? "—"
      : `${player.position}${player.ktcPositionalRank}`;
  }

  protected valueLabel(value: number | null): string {
    if (value === null) return "—";
    return value >= 1000 ? `${(value / 1000).toFixed(1)}k` : String(value);
  }

  protected matchup(player: TeamViewPlayer): PlayerMatchup | null {
    return this.matchups().get(player.playerId) ?? null;
  }

  protected oppLabel(player: TeamViewPlayer): string {
    const m = this.matchup(player);
    if (!m) return "—";
    if (m.onBye) return "BYE";
    return m.opponentTeam ?? "—";
  }

  protected gradeClass(player: TeamViewPlayer): string {
    const m = this.matchup(player);
    if (!m || m.onBye || !m.grade) return "grade grade--none";
    return `grade grade--${m.grade.toLowerCase()}`;
  }

  protected headshotUrl(playerId: string): string {
    return `https://sleepercdn.com/content/nfl/players/thumb/${playerId}.jpg`;
  }

  protected onImageError(event: Event): void {
    const img = event.target as HTMLImageElement | null;
    if (img && img.src !== this.playerFallbackImage) {
      img.src = this.playerFallbackImage;
    }
  }

  protected details(player: TeamViewPlayer): DetailPair[] {
    const n = (v: number | null, prefix = ""): string => (v === null ? "—" : `${prefix}${v}`);
    const delta = (v: number | null): string => (v === null ? "—" : v > 0 ? `+${v}` : String(v));
    return [
      { label: "KTC", value: n(player.ktcRank, "#") },
      { label: "Flock tier", value: n(player.flockAverageTier) },
      { label: "KTC tier", value: n(player.ktcOverallTier) },
      { label: "Sleeper", value: n(player.sleeperRank, "#") },
      { label: "Consensus", value: n(player.averageRank, "#") },
      { label: "Comb. tier", value: n(player.combinedTier) },
      { label: "Flock pos", value: n(player.flockAveragePositionalRank, "#") },
      { label: "FP ADP", value: n(player.fpAdpRank, "#") },
      { label: "ADP Δ", value: delta(player.adpDelta) },
      { label: "Value gap", value: n(player.valueGap) },
      {
        label: "Exp",
        value: player.yearsExp === null ? "—" : `${player.yearsExp}y`,
      },
      { label: "College", value: player.college ?? "—" },
      ...(player.injuryStatus ? [{ label: "Status", value: player.injuryStatus }] : []),
    ];
  }
}
