import { ChangeDetectionStrategy, Component, computed, inject, input } from "@angular/core";

import { SleeperImageDirective } from "../../../shared/directives/sleeper-image.directive";
import { PlayerMatchup, TeamViewPlayer } from "../../../core/models";
import { dayLabel } from "../../../core/utils/format.util";
import { PlayerStatsDrawerService } from "../../../shared/components/player-stats-drawer/player-stats-drawer.service";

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

const POSITION_TONE = "bg-pos-soft text-pos-ink";
const FLEX_TONE =
  "bg-[linear-gradient(135deg,var(--color-green-100)_0_33%,var(--color-blue-100)_33%_66%,var(--color-orange-100)_66%)] text-foreground/85 dark:bg-[linear-gradient(135deg,var(--color-green-900)_0_33%,var(--color-blue-900)_33%_66%,var(--color-orange-950)_66%)]";
const SLOT_TONES: Record<string, string> = {
  QB: POSITION_TONE,
  RB: POSITION_TONE,
  WR: POSITION_TONE,
  TE: POSITION_TONE,
  SUPER_FLEX:
    "bg-[linear-gradient(135deg,var(--color-red-100)_0_50%,var(--color-blue-100)_50%)] text-foreground/85 dark:bg-[linear-gradient(135deg,var(--color-red-900)_0_50%,var(--color-blue-900)_50%)]",
  FLEX: FLEX_TONE,
  REC_FLEX: FLEX_TONE,
  WRRB_FLEX: FLEX_TONE,
};

const GRADE_TONES: Record<string, string> = {
  A: "bg-success-soft-bg text-success-strong",
  B: "bg-success/18 text-success-strong",
  C: "bg-caution-bg text-caution-fg",
  D: "bg-warning-bg text-warning-fg",
  F: "bg-danger-bg text-danger-fg",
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
  host: { class: "block" },
  templateUrl: "./team-view-roster-table.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SleeperImageDirective],
})
export class TeamViewRosterTableComponent {
  readonly title = input.required<string>();
  readonly rows = input.required<RosterTableRow[]>();
  readonly showSlot = input<boolean>(false);
  readonly matchups = input<Map<string, PlayerMatchup>>(new Map());
  readonly showMatchups = input<boolean>(false);
  readonly emptyMessage = input<string>("No players.");
  readonly hideWhenEmpty = input<boolean>(false);

  private readonly drawer = inject(PlayerStatsDrawerService);

  protected readonly totalValue = computed(() =>
    this.rows().reduce((sum, row) => sum + (row.player?.ktcValue ?? 0), 0),
  );

  protected openStats(player: TeamViewPlayer): void {
    this.drawer.open(player.playerId, this.details(player));
  }

  protected isOpen(playerId: string): boolean {
    return this.drawer.playerId() === playerId;
  }

  protected slotLabel(row: RosterTableRow): string {
    const slot = this.slot(row) || "—";
    return SLOT_LABELS[slot] ?? slot;
  }

  protected slot(row: RosterTableRow): string {
    return row.slot ?? row.player?.position ?? "";
  }

  protected slotTone(row: RosterTableRow): string {
    return SLOT_TONES[this.slot(row)] ?? "bg-muted text-foreground/75";
  }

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

  protected gradeTone(player: TeamViewPlayer): string {
    const m = this.matchup(player);
    return m?.grade && !m.onBye ? `size-4 ${GRADE_TONES[m.grade]}` : "";
  }

  protected details(player: TeamViewPlayer): DetailPair[] {
    const n = (v: number | null, prefix = ""): string => (v === null ? "—" : `${prefix}${v}`);
    const delta = (v: number | null): string => (v === null ? "—" : v > 0 ? `+${v}` : String(v));
    const fp = player.fpDetails;
    return [
      { label: "KTC", value: n(player.ktcRank, "#") },
      { label: "Flock tier", value: n(player.flockAverageTier) },
      { label: "KTC tier", value: n(player.ktcOverallTier) },
      { label: "Sleeper", value: n(player.sleeperRank, "#") },
      { label: "Consensus", value: n(player.averageRank, "#") },
      { label: "Comb. tier", value: n(player.combinedTier) },
      { label: "Flock pos", value: n(player.flockAveragePositionalRank, "#") },
      { label: "FP Rank", value: n(player.fpAdpRank, "#") },
      { label: "FP best", value: n(fp?.best ?? null, "#") },
      { label: "FP worst", value: n(fp?.worst ?? null, "#") },
      { label: "FP spread", value: fp?.spread?.toFixed(1) ?? "—" },
      { label: "FP date", value: dayLabel(fp?.date) },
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
