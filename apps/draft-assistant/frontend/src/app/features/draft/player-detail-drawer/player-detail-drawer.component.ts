import { NgTemplateOutlet } from "@angular/common";
import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { ZardSidebarImports } from "@/shared/components/sidebar";
import { ZardTooltipImports } from "@/shared/components/tooltip";
import { NflverseService } from "../../../core/adapters/nflverse/nflverse.service";
import type { DraftPlayerRow } from "../../../core/models";
import { dayLabel, signed } from "../../../core/utils/format.util";
import {
  SidePanelContentDirective,
  PlayerPanelHeaderComponent,
} from "../../../shared/components/side-panel";
import { FantasyProsCreditComponent } from "../../../shared/components/fantasypros-credit/fantasypros-credit.component";
import { PlayerStatsPanelComponent } from "../../../shared/components/player-stats-panel/player-stats-panel.component";
import { effGradeFromScore } from "../draft-display.util";
import { DRAFT_CARDS_SOURCE } from "../draft-cards-source";
import { buildEffScoreInputs, computeEffScores } from "../utils/efficiency-score.util";

interface Metric {
  label: string;
  tip: string;
  value: string;
  tone: string;
  note?: string;
}

interface MetricSection {
  title: string;
  rows: Metric[][];
  note?: string;
}

type Value = number | null | undefined;

const isNumber = (v: Value): v is number => v != null && isFinite(v);
const num = (v: Value, decimals = 0): string => (isNumber(v) ? v.toFixed(decimals) : "—");
const pct = (v: Value): string => (isNumber(v) ? `${Math.round(v * 100)}%` : "—");
const prefixed = (prefix: string, v: Value): string => (v != null ? `${prefix}${v}` : "—");

const metric = (label: string, tip: string, value: string, tone = "text-foreground"): Metric => ({
  label,
  tip,
  value,
  tone,
});

const EFF_TONES: Record<string, string> = {
  "A+": "text-success-strong",
  A: "text-success-strong",
  B: "text-info-strong",
  C: "text-warning",
  D: "text-danger-strong",
};

@Component({
  selector: "app-player-detail-drawer",
  templateUrl: "./player-detail-drawer.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgTemplateOutlet,
    ZardSidebarImports,
    ZardTooltipImports,
    SidePanelContentDirective,
    PlayerPanelHeaderComponent,
    PlayerStatsPanelComponent,
    FantasyProsCreditComponent,
  ],
})
export class PlayerDetailDrawerComponent {
  protected readonly source = inject(DRAFT_CARDS_SOURCE);
  private readonly nflverse = inject(NflverseService);

  private readonly playerStats = toSignal(this.nflverse.playerStats$, { initialValue: new Map() });
  private readonly pfrStats = toSignal(this.nflverse.pfrAdvStats$, { initialValue: new Map() });
  private readonly ngsStats = toSignal(this.nflverse.ngsStats$, { initialValue: new Map() });
  private readonly opportunity = toSignal(this.nflverse.ffOpportunity$, {
    initialValue: new Map(),
  });
  private readonly nflDraftPicks = toSignal(this.nflverse.draftPicks$, { initialValue: new Map() });

  private readonly effScores = computed(() => {
    const rows = this.source.enrichedRows();
    return computeEffScores(
      buildEffScoreInputs(
        rows.map((r) => r.playerId),
        new Map(rows.map((r) => [r.playerId, r.position])),
        this.playerStats(),
        this.pfrStats(),
        this.ngsStats(),
        this.opportunity(),
      ),
    );
  });

  private readonly shownId = linkedSignal<string | null, string | null>({
    source: this.source.selectedDetailPlayerId,
    computation: (id, previous) => id ?? previous?.value ?? null,
  });

  protected readonly detail = computed(() => {
    const id = this.shownId();
    const row = id ? this.source.enrichedRows().find((r) => r.playerId === id) : null;
    return row ? { row, sections: this.buildSections(row) } : null;
  });

  private buildSections(row: DraftPlayerRow): MetricSection[] {
    const id = row.playerId;
    const nfl = this.playerStats().get(id);
    const pfr = this.pfrStats().get(id);
    const ngs = this.ngsStats().get(id);
    const opportunity = this.opportunity().get(id);
    const pick = this.nflDraftPicks().get(id);
    const eff = this.effScores().get(id);
    const effGrade = effGradeFromScore(eff);
    const effTone = effGrade ? EFF_TONES[effGrade] : undefined;
    const trend = row.fantasyCalcTrend30Day;
    const trendTone = trend && trend > 0 ? "text-success" : trend ? "text-danger" : undefined;
    const ffcAdp = metric(
      "FFC ADP",
      "FantasyFootballCalculator ADP (mean ± std dev across drafts)",
      num(row.adpMean, 1),
    );

    return [
      {
        title: "Consensus Rankings",
        rows: [
          [
            metric(
              "KTC Value",
              "KeepTradeCut dynasty value (higher = more valuable)",
              num(row.ktcValue),
            ),
            metric("KTC Rank", "Overall rank on KeepTradeCut", prefixed("#", row.ktcRank)),
          ],
          [
            metric(
              "KTC Pos Rank",
              "Positional rank on KeepTradeCut (e.g. WR4)",
              prefixed(row.position, row.ktcPositionalRank),
            ),
            metric("KTC Tier", "Overall tier on KeepTradeCut", prefixed("T", row.overallTier)),
          ],
          [
            metric(
              "Flock Rank",
              "Flock community consensus overall rank",
              prefixed("#", row.averageRank),
            ),
            metric(
              "Flock Tier",
              "Flock consensus overall tier",
              prefixed("T", row.flockAverageTier),
            ),
          ],
          [
            metric(
              "Flock Pos Rank",
              "Flock positional rank",
              prefixed(row.position, row.flockAveragePositionalRank),
            ),
            metric(
              "Flock Pos Tier",
              "Flock positional tier",
              prefixed("T", row.flockAveragePositionalTier),
            ),
          ],
          [
            metric(
              "FantasyCalc",
              "FantasyCalc value for this draft type",
              num(row.fantasyCalcValue),
            ),
            metric(
              "FC 30d",
              "FantasyCalc value change over 30 days",
              trend == null ? "—" : signed(trend),
              trendTone,
            ),
          ],
          [
            isNumber(row.adpStd) ? { ...ffcAdp, note: `±${num(row.adpStd, 1)}` } : ffcAdp,
            metric(
              "Sleeper ADP",
              "Average pick in Sleeper drafts of this kind. Decides the chance that he is still there",
              num(row.sleeperAdp, 1),
            ),
          ],
        ],
      },
      {
        title: "FantasyPros",
        rows: [
          [
            metric(
              "FP Rank",
              "Place in the FantasyPros expert ranking for this draft type",
              prefixed("#", row.fpAdpRank),
            ),
            metric(
              "Spread",
              "How far the experts' ranks lie apart (high = experts disagree)",
              num(row.fpDetails?.spread, 1),
            ),
          ],
          [
            metric("Best", "Best rank that an expert gave him", prefixed("#", row.fpDetails?.best)),
            metric(
              "Worst",
              "Worst rank that an expert gave him",
              prefixed("#", row.fpDetails?.worst),
            ),
          ],
          [metric("Date", "Day of the FantasyPros ranking", dayLabel(row.fpDetails?.date))],
        ],
      },
      {
        title: "Draft Score",
        note: "Age, NFL stats and college metrics are shown for information and do not change the score.",
        rows: [
          [
            metric(
              "Tier",
              "Overall tier. A better tier always ranks first; the score orders players inside a tier",
              prefixed("T", row.rankingTier),
            ),
            metric(
              "Final WCS",
              "Value × need × (1 + waiting bonus)",
              num(row.weightedCompositeScore, 1),
              "text-primary-active",
            ),
          ],
          [
            metric(
              "Value",
              "Consensus of the ranking sources for this draft type, best player = 100",
              num(row.baseValue, 1),
            ),
            metric(
              "Need",
              "Multiplier: how much your roster needs this position",
              `×${num(this.source.needMultiplierByPlayer().get(id), 2)}`,
            ),
          ],
          [
            metric(
              "Waiting bonus",
              "Bonus of 0 to 15 % when the position gets worse until your next pick",
              row.waitingBonus !== null ? `+${pct(row.waitingBonus)}` : "—",
            ),
            metric(
              "Still there",
              "Chance that this player is still available at your next pick",
              pct(row.pAvailAtNext),
            ),
          ],
          [
            metric(
              "Simulated",
              "The same chance from 1 000 simulated drafts",
              pct(this.source.mcConfidenceByPlayer().get(id)),
            ),
            metric(
              "Divergence",
              "Spread across ranking sources (high = analysts disagree)",
              num(row.baseValueDivergence, 1),
            ),
          ],
        ],
      },
      {
        title: `Advanced Metrics${nfl ? ` (${nfl.season})` : ""}`,
        rows: [
          [
            metric(
              "NFL Draft",
              "NFL draft year, round and pick",
              pick ? `${pick.season} R${pick.round} #${pick.pick}` : "—",
            ),
            metric("Games", "Regular-season games played", num(nfl?.games)),
          ],
          [
            metric(
              "WOPR",
              "Weighted Opportunity Rating: 1.5×target share + 0.7×air yards share",
              num(nfl?.wopr, 3),
            ),
            metric("Air Yds%", "Share of team's total air yards", num(nfl?.air_yards_share, 3)),
          ],
          [
            metric("Snap%", "Share of the team's offensive snaps", pct(nfl?.snap_pct)),
            metric("aDOT", "Average depth of target in yards", num(pfr?.adot, 1)),
          ],
          [
            metric("CPOE", "Completion % over expected (QBs only)", num(ngs?.cpoe, 1)),
            metric(
              "Wtd Opp",
              "Weighted opportunity: targets + half of the rush attempts",
              num(opportunity?.weighted_opportunity, 1),
            ),
          ],
          [
            metric(
              "EffScore",
              "Composite efficiency z-score (position-normalized nflverse metrics)",
              num(eff, 2),
              effTone,
            ),
            metric(
              "Eff Grade",
              "Letter grade derived from EffScore (A+ to D)",
              effGrade ?? "—",
              effTone,
            ),
          ],
        ],
      },
      {
        title: "College Metrics",
        rows: [
          [
            metric(
              "RAS",
              "Relative Athletic Score (0–10): combine testing vs. historical positional peers",
              num(row.ras, 2),
            ),
            metric(
              "Dominator %",
              "College target/rush share: % of team's total receiving/rushing production",
              pct(row.dominatorRating),
            ),
          ],
          [
            metric(
              "Breakout Age",
              "Age at first season with ≥20% college dominator rating",
              num(row.breakoutAge, 1),
            ),
            metric(
              "Rookie Score",
              "Composite: draft capital × CFBD metrics (rookies only)",
              num(row.rookieScore, 1),
            ),
          ],
        ],
      },
    ];
  }
}
