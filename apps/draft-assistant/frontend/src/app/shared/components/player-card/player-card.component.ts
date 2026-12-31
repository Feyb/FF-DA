import { ChangeDetectionStrategy, Component, computed, input, output } from "@angular/core";
import { NgClass } from "@angular/common";
import { ZardButtonComponent } from "@/shared/components/button";
import { NgIcon } from "@ng-icons/core";
import { PLAYER_FALLBACK_IMAGE } from "../../../core/constants/images.constants";
import { PlayerCardData, SleeperPlayerStats } from "../../../core/models";
import { PlayerNewsButtonComponent } from "../player-news/player-news-button.component";

interface StatChip {
  label: string;
  value: string;
}

export interface PlayerSeasonLine {
  ppg: number | null;
  points: number | null;
  finish: number | null;
  gp: number | null;
}

@Component({
  selector: "app-player-card",
  templateUrl: "./player-card.component.html",
  styleUrl: "./player-card.component.scss",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgClass, ZardButtonComponent, NgIcon, PlayerNewsButtonComponent],
})
export class PlayerCardComponent {
  readonly player = input.required<PlayerCardData>();

  readonly stats = input<SleeperPlayerStats | null>(null);

  /**
   * The parent list needs `.player-dense-list--stats`, so that the grid has room for these
   * columns.
   */
  readonly seasonLine = input<PlayerSeasonLine | null | undefined>(undefined);

  protected readonly seasonCells = computed(() => {
    const sl = this.seasonLine();
    return {
      ppg: sl?.ppg != null ? sl.ppg.toFixed(1) : "—",
      points: sl?.points != null ? sl.points.toFixed(0) : "—",
      finish: sl?.finish ? `${this.player().position}${sl.finish}` : "—",
      gpTitle: sl?.gp ? `${sl.gp} games` : "No games",
    };
  });

  readonly tierColorClass = input<string>("");
  readonly rank = input<number | null>(null);
  readonly rankLabel = input<string>("");
  readonly tier = input<number | null>(null);
  readonly positionalTier = input<number | null>(null);

  readonly isDrafted = input<boolean>(false);
  readonly availabilityRisk = input<"safe" | "at-risk" | "gone">("safe");
  readonly isGoingSoon = input<boolean>(false);
  readonly adpDelta = input<number | null>(null);
  readonly valueGap = input<number | null>(null);

  readonly wcsScore = input<number | null>(null);
  readonly positionRank = input<number | null>(null);
  readonly posTierLabel = input<string | null>(null);
  readonly posTierLast = input<boolean>(false);
  readonly isRookie = input<boolean>(false);
  readonly avoided = input<boolean>(false);
  readonly injuryStatus = input<string | null>(null);
  readonly trendingAdds = input<number | null>(null);
  readonly effGrade = input<string | null>(null);
  readonly explanation = input<string | null>(null);

  readonly showNews = input<boolean>(true);

  readonly showStar = input<boolean>(false);
  readonly starred = input<boolean>(false);

  readonly dense = input<boolean>(false);

  readonly showCompare = input<boolean>(false);
  readonly compared = input<boolean>(false);

  readonly clickable = input<boolean>(false);

  readonly starToggle = output<string>();
  readonly compareToggle = output<string>();
  readonly cardClick = output<string>();

  protected readonly fallbackImage = PLAYER_FALLBACK_IMAGE;

  /** Ranks ≤ 0 are "unranked" placeholders from some sources; show them as "—". */
  protected readonly shownRank = computed(() => {
    const r = this.rank();
    return r !== null && r > 0 ? r : null;
  });

  protected readonly shownPositionRank = computed(() => {
    const r = this.positionRank();
    return r !== null && r > 0 ? r : null;
  });

  protected readonly positionClass = computed(() => {
    const pos = this.player().position?.toLowerCase() ?? "";
    return pos ? `pos-accent-${pos}` : "";
  });

  protected readonly statChips = computed((): StatChip[] => {
    const s = this.stats();
    if (!s) return [];
    const pos = this.player().position;

    if (pos === "QB") {
      const cmpPct = s.pass_att > 0 ? `${Math.round((s.pass_cmp / s.pass_att) * 100)}%` : "—";
      return [
        { label: "Pass Yds", value: String(s.pass_yd) },
        { label: "Pass TDs", value: String(s.pass_td) },
        { label: "INT", value: String(s.pass_int) },
        { label: "CMP%", value: cmpPct },
      ];
    }

    if (pos === "RB") {
      return [
        { label: "Rush Yds", value: String(s.rush_yd) },
        { label: "Rush TDs", value: String(s.rush_td) },
        { label: "Rec", value: String(s.rec) },
        { label: "Rec Yds", value: String(s.rec_yd) },
      ];
    }

    return [
      { label: "Rec", value: String(s.rec) },
      { label: "Rec Yds", value: String(s.rec_yd) },
      { label: "Rec TDs", value: String(s.rec_td) },
      { label: "Targets", value: String(s.tar) },
    ];
  });

  protected readonly adpDeltaLabel = computed((): string => {
    const delta = this.adpDelta();
    if (delta === null) return "";
    if (delta > 0) return `+${delta}`;
    return String(delta);
  });

  protected readonly adpDeltaClass = computed((): string => {
    const delta = this.adpDelta();
    if (delta === null) return "";
    if (delta > 1) return "adp-value";
    if (delta < -1) return "adp-reach";
    return "adp-neutral";
  });

  protected readonly wcsDisplay = computed((): string | null => {
    const s = this.wcsScore();
    return s !== null ? String(Math.round(s)) : null;
  });

  protected readonly wcsColorClass = computed((): string => {
    const s = this.wcsScore();
    if (s === null) return "";
    if (s >= 90) return "wcs-high";
    if (s >= 55) return "wcs-mid";
    return "wcs-low";
  });

  protected readonly effGradePillClass = computed((): string => {
    const g = this.effGrade();
    if (!g) return "";
    if (g === "A+" || g === "A") return "eff-high";
    if (g === "B") return "eff-mid";
    if (g === "C") return "eff-neutral";
    return "eff-low";
  });

  protected readonly injuryBadgeLabel = computed((): string | null => {
    const s = this.injuryStatus();
    if (!s) return null;
    const u = s.toUpperCase();
    if (u === "IR") return "IR";
    if (u === "PUP") return "PUP";
    if (u === "OUT" || u === "O") return "Out";
    if (u === "DOUBTFUL" || u === "D") return "Dbt";
    if (u === "QUESTIONABLE" || u === "Q") return "Q";
    return null;
  });

  protected readonly injuryBadgeClass = computed((): string => {
    const u = (this.injuryStatus() ?? "").toUpperCase();
    if (u === "IR" || u === "PUP" || u === "OUT" || u === "O") return "injury-out";
    if (u === "DOUBTFUL" || u === "D") return "injury-doubtful";
    if (u === "QUESTIONABLE" || u === "Q") return "injury-questionable";
    return "";
  });

  protected readonly valueGapClass = computed((): string => {
    const gap = this.valueGap();
    if (gap === null) return "vg-none";
    if (gap === 0) return "vg-consensus";
    if (gap === 1) return "vg-minor";
    return "vg-high";
  });

  protected readonly denseTitle = computed((): string => {
    const parts: string[] = [];
    const explanation = this.explanation();
    if (explanation) parts.push(explanation);
    const chips = this.statChips();
    if (chips.length > 0) parts.push(chips.map((c) => `${c.label} ${c.value}`).join(" · "));
    return parts.join("\n");
  });

  protected readonly tierChipClass = computed((): string => {
    const t = this.tier() ?? this.positionalTier();
    if (t === null) return "tier-chip";
    return `tier-chip tier-${Math.max(1, Math.min(t, 10))}`;
  });

  protected playerHeadshotUrl(playerId: string): string {
    return `https://sleepercdn.com/content/nfl/players/thumb/${playerId}.jpg`;
  }

  protected onImageError(event: Event): void {
    const img = event.target as HTMLImageElement | null;
    if (!img || img.src === this.fallbackImage) return;
    img.src = this.fallbackImage;
  }

  protected onStarClick(event: Event): void {
    event.stopPropagation();
    this.starToggle.emit(this.player().playerId);
  }

  protected onCompareClick(event: Event): void {
    event.stopPropagation();
    this.compareToggle.emit(this.player().playerId);
  }

  protected onCardClick(): void {
    if (this.clickable()) this.cardClick.emit(this.player().playerId);
  }

  protected onCardKeydown(event: KeyboardEvent): void {
    if (!this.clickable()) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      this.cardClick.emit(this.player().playerId);
    }
  }
}
