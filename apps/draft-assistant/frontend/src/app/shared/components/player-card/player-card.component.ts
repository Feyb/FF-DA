import { ChangeDetectionStrategy, Component, computed, input, output } from "@angular/core";
import { DecimalPipe, NgTemplateOutlet } from "@angular/common";
import { NgIcon } from "@ng-icons/core";
import { PlayerCardData, SleeperPlayerStats } from "../../../core/models";
import { SleeperImageDirective } from "../../directives/sleeper-image.directive";
import { injuryBadge, scoreTone } from "../../utils/tones";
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
  host: { class: "block" },
  templateUrl: "./player-card.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DecimalPipe,
    NgTemplateOutlet,
    NgIcon,
    PlayerNewsButtonComponent,
    SleeperImageDirective,
  ],
})
export class PlayerCardComponent {
  readonly player = input.required<PlayerCardData>();

  readonly stats = input<SleeperPlayerStats | null>(null);

  /** Setting it adds the season columns, which need `player-cols-stats` on the list header. */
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

  readonly rank = input<number | null>(null);
  readonly rankLabel = input<string>("");
  readonly tier = input<number | null>(null);
  readonly positionalTier = input<number | null>(null);

  readonly isDrafted = input<boolean>(false);
  readonly availabilityRisk = input<"safe" | "at-risk" | "gone">("safe");
  readonly isGoingSoon = input<boolean>(false);
  readonly adpDelta = input<number | null>(null);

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

  readonly showStar = input<boolean>(false);
  readonly starred = input<boolean>(false);

  readonly dense = input<boolean>(false);

  readonly showCompare = input<boolean>(false);
  readonly compared = input<boolean>(false);

  readonly clickable = input<boolean>(false);

  readonly starToggle = output<string>();
  readonly compareToggle = output<string>();
  readonly cardClick = output<string>();

  protected readonly badge =
    "ml-1 inline-flex shrink-0 items-center rounded-full border text-[0.55rem] align-middle font-extrabold tracking-[0.04em]";

  /** Ranks ≤ 0 are "unranked" placeholders from some sources; show them as "—". */
  protected readonly shownRank = computed(() => {
    const r = this.rank();
    return r !== null && r > 0 ? r : null;
  });

  protected readonly shownPositionRank = computed(() => {
    const r = this.positionRank();
    return r !== null && r > 0 ? r : null;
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

  protected readonly wcsTone = computed(() => scoreTone(this.wcsScore()));
  protected readonly injury = computed(() => injuryBadge(this.injuryStatus()));
  protected readonly compareLabel = computed(() =>
    this.compared() ? "Remove from comparison" : "Add to comparison",
  );

  protected readonly effTone = computed((): string => {
    const grade = this.effGrade()?.[0];
    if (grade === "A") return "text-success";
    if (grade === "B") return "text-caution-border";
    return grade === "C" ? "" : "text-danger";
  });

  protected readonly denseTitle = computed((): string => {
    const parts: string[] = [];
    const explanation = this.explanation();
    if (explanation) parts.push(explanation);
    const chips = this.statChips();
    if (chips.length > 0) parts.push(chips.map((c) => `${c.label} ${c.value}`).join(" · "));
    return parts.join("\n");
  });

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
