import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
} from "@angular/core";
import { toObservable, toSignal } from "@angular/core/rxjs-interop";
import { combineLatest, map, switchMap } from "rxjs";

import { normalizeCfbdName } from "../../../core/adapters/cfbd/cfbd.service";
import { NflverseService } from "../../../core/adapters/nflverse/nflverse.service";
import { PlayerStatsService } from "../../../core/services/player-stats.service";
import {
  GameLogEntry,
  SeasonSummary,
  StatLine,
  primaryTeam,
  ratio,
  summarizeConsistency,
} from "../../../core/utils/fantasy-stats.util";

interface Metric {
  label: string;
  value: string;
  hint?: string;
}

interface LogColumn {
  label: string;
  value: (s: StatLine) => string;
}

interface CareerRow {
  season: number;
  team: string | null;
  summary: SeasonSummary | null;
}

interface ChartBar {
  week: number;
  x: number;
  y: number;
  height: number;
  played: boolean;
  label: string;
}

const CHART_H = 88;
const BAR_W = 18;
const BAR_GAP = 5;

const n = (v: number | null | undefined, digits = 0): string =>
  v === null || v === undefined || !Number.isFinite(v) ? "—" : v.toFixed(digits);
const pct = (v: number | null | undefined, digits = 0): string =>
  v === null || v === undefined || !Number.isFinite(v) ? "—" : `${(v * 100).toFixed(digits)}%`;
const st = (s: StatLine, k: string): number => s[k] ?? 0;
const targets = (s: StatLine): number => s["rec_tgt"] ?? s["tar"] ?? 0;

@Component({
  selector: "app-player-stats-panel",
  templateUrl: "./player-stats-panel.component.html",
  styleUrl: "./player-stats-panel.component.scss",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PlayerStatsPanelComponent {
  readonly playerId = input.required<string>();
  readonly position = input<string | null>(null);
  readonly fullName = input<string | null>(null);

  protected readonly stats = inject(PlayerStatsService);
  private readonly nflverse = inject(NflverseService);

  /** Season picked in the chip row; null = default (most recent season with games). */
  private readonly pickedSeason = signal<number | null>(null);
  protected readonly hoverWeek = signal<number | null>(null);

  constructor() {
    // New player → back to the default season.
    effect(() => {
      this.playerId();
      this.pickedSeason.set(null);
      this.hoverWeek.set(null);
    });
  }

  private readonly logs = toSignal(
    toObservable(computed(() => ({ id: this.playerId(), seasons: this.stats.seasons() }))).pipe(
      switchMap(({ id, seasons }) =>
        combineLatest(seasons.map((season) => this.stats.gameLog(id, season))).pipe(
          map((logs) => new Map(seasons.map((season, i) => [season, logs[i]]))),
        ),
      ),
    ),
    { initialValue: null },
  );

  private readonly summaries = toSignal(
    toObservable(this.stats.seasons).pipe(
      switchMap((seasons) =>
        combineLatest(seasons.map((season) => this.stats.seasonSummaries(season))).pipe(
          map((all) => new Map(seasons.map((season, i) => [season, all[i]]))),
        ),
      ),
    ),
    { initialValue: null },
  );

  private readonly advanced = toSignal(
    combineLatest([
      this.nflverse.rosters$,
      this.nflverse.playerStats$,
      this.nflverse.pfrAdvStats$,
      this.nflverse.ngsStats$,
      this.nflverse.ffOpportunity$,
    ]).pipe(
      map(([rosters, player, pfr, ngs, ffo]) => {
        const gsisByName = new Map<string, string>();
        for (const r of rosters.values()) {
          if (r.full_name) gsisByName.set(normalizeCfbdName(r.full_name), r.player_id);
        }
        return { gsisByName, player, pfr, ngs, ffo };
      }),
    ),
    { initialValue: null },
  );

  protected readonly loading = computed(() => this.logs() === null);

  /** Seasons in which the player appeared in at least one game. */
  protected readonly activeSeasons = computed(() => {
    const logs = this.logs();
    if (!logs) return [];
    return this.stats.seasons().filter((s) => (logs.get(s) ?? []).some((g) => g.played));
  });

  protected readonly season = computed(
    () => this.pickedSeason() ?? this.activeSeasons()[0] ?? this.stats.primarySeason(),
  );

  protected readonly log = computed<GameLogEntry[]>(() => this.logs()?.get(this.season()) ?? []);
  protected readonly playedLog = computed(() => this.log().filter((g) => g.played));

  protected readonly summary = computed<SeasonSummary | null>(
    () => this.summaries()?.get(this.season())?.get(this.playerId()) ?? null,
  );

  /** Season totals: from the all-player season file, else summed from the game log. */
  private readonly totals = computed<StatLine>(() => {
    const fromSummary = this.summary()?.stats;
    if (fromSummary) return fromSummary;
    const sum: StatLine = {};
    for (const g of this.playedLog()) {
      for (const [k, v] of Object.entries(g.stats)) sum[k] = (sum[k] ?? 0) + v;
    }
    return sum;
  });

  protected readonly pos = computed(() => this.summary()?.position ?? this.position() ?? "WR");

  protected readonly consistency = computed(() => summarizeConsistency(this.log(), this.pos()));

  protected readonly headline = computed<Metric[]>(() => {
    const s = this.summary();
    const played = this.playedLog();
    const pts = s?.points ?? played.reduce((a, g) => a + g.points, 0);
    const gp = s?.gp ?? played.length;
    const c = this.consistency();
    const pos = this.pos();
    return [
      {
        label: "PPG",
        value: n(gp ? pts / gp : null, 1),
        hint: s?.ppgRank ? `${pos}${s.ppgRank}` : "",
      },
      { label: "Points", value: n(pts, 1), hint: s?.posFinish ? `${pos}${s.posFinish}` : "" },
      { label: "Games", value: n(gp) },
      { label: "Top-12 wks", value: n(c.games ? c.top12 : null), hint: pct(c.boomPct) },
      { label: "Top-24 wks", value: n(c.games ? c.top24 : null) },
      {
        label: "Bust %",
        value: pct(c.bustPct),
        hint: pos === "QB" || pos === "TE" ? ">24" : ">36",
      },
      { label: "High", value: n(c.high, 1) },
      { label: "Median", value: n(c.median, 1) },
    ];
  });

  // ── Weekly chart ──────────────────────────────────────────────────────
  protected readonly chartHeight = CHART_H;
  protected readonly chart = computed(() => {
    const log = this.log();
    const max = Math.max(10, ...log.map((g) => g.points));
    const bars: ChartBar[] = log.map((g, i) => {
      const h = g.played ? Math.max(2, (Math.max(0, g.points) / max) * (CHART_H - 14)) : 0;
      return {
        week: g.week,
        x: i * (BAR_W + BAR_GAP),
        y: CHART_H - 12 - h,
        height: h,
        played: g.played,
        label: g.played
          ? `Week ${g.week}${g.opponent ? ` ${g.isAway ? "@" : "vs"} ${g.opponent}` : ""}: ${g.points.toFixed(1)} pts${g.weeklyRank ? `, ${this.pos()}${g.weeklyRank}` : ""}`
          : `Week ${g.week}: did not play`,
      };
    });
    const width = Math.max(1, log.length * (BAR_W + BAR_GAP) - BAR_GAP);
    const med = this.consistency().median;
    const medianY = med !== null ? CHART_H - 12 - (Math.max(0, med) / max) * (CHART_H - 14) : null;
    return { bars, width, barWidth: BAR_W, medianY };
  });

  protected readonly hoverEntry = computed(() => {
    const w = this.hoverWeek();
    return w === null ? null : (this.log().find((g) => g.week === w) ?? null);
  });

  // ── Game log columns per position ─────────────────────────────────────
  protected readonly logColumns = computed<LogColumn[]>(() => {
    switch (this.pos()) {
      case "QB":
        return [
          { label: "C/A", value: (s) => `${st(s, "pass_cmp")}/${st(s, "pass_att")}` },
          { label: "Yds", value: (s) => n(st(s, "pass_yd")) },
          { label: "TD", value: (s) => n(st(s, "pass_td")) },
          { label: "Int", value: (s) => n(st(s, "pass_int")) },
          { label: "Rush", value: (s) => `${st(s, "rush_att")}-${st(s, "rush_yd")}` },
        ];
      case "RB":
        return [
          { label: "Att", value: (s) => n(st(s, "rush_att")) },
          { label: "Yds", value: (s) => n(st(s, "rush_yd")) },
          { label: "TD", value: (s) => n(st(s, "rush_td") + st(s, "rec_td")) },
          { label: "Tgt", value: (s) => n(targets(s)) },
          { label: "Rec", value: (s) => `${st(s, "rec")}-${st(s, "rec_yd")}` },
        ];
      default:
        return [
          { label: "Tgt", value: (s) => n(targets(s)) },
          { label: "Rec", value: (s) => n(st(s, "rec")) },
          { label: "Yds", value: (s) => n(st(s, "rec_yd")) },
          { label: "TD", value: (s) => n(st(s, "rec_td") + st(s, "rush_td")) },
          { label: "Snap", value: (s) => pct(ratio(s["off_snp"], s["tm_off_snp"])) },
        ];
    }
  });

  // ── Usage & efficiency ────────────────────────────────────────────────
  protected readonly usage = computed<Metric[]>(() => {
    const s = this.totals();
    const gp = s["gp"] || this.playedLog().length || 0;
    const tgt = targets(s);
    const snap: Metric = { label: "Snap %", value: pct(ratio(s["off_snp"], s["tm_off_snp"])) };
    switch (this.pos()) {
      case "QB":
        return [
          snap,
          { label: "Comp %", value: pct(ratio(s["pass_cmp"], s["pass_att"]), 1) },
          { label: "Pass yds/g", value: n(ratio(s["pass_yd"], gp), 0) },
          { label: "Y/A", value: n(ratio(s["pass_yd"], s["pass_att"]), 1) },
          { label: "TD : Int", value: `${n(st(s, "pass_td"))} : ${n(st(s, "pass_int"))}` },
          // pass_rtg is already a season average in Sleeper's season file (not summable).
          { label: "Rating", value: n(this.summary()?.stats["pass_rtg"], 1) },
          { label: "Sacks", value: n(st(s, "pass_sack")) },
          { label: "Rush att/g", value: n(ratio(s["rush_att"], gp), 1) },
          { label: "Rush yds/g", value: n(ratio(s["rush_yd"], gp), 1) },
          { label: "Rush TD", value: n(st(s, "rush_td")) },
          { label: "RZ pass att", value: n(st(s, "pass_rz_att")) },
          { label: "Fum lost", value: n(st(s, "fum_lost")) },
        ];
      case "RB":
        return [
          snap,
          { label: "Touches/g", value: n(ratio(st(s, "rush_att") + st(s, "rec"), gp), 1) },
          { label: "Carries/g", value: n(ratio(s["rush_att"], gp), 1) },
          { label: "YPC", value: n(ratio(s["rush_yd"], s["rush_att"]), 1) },
          { label: "Rush yds", value: n(st(s, "rush_yd")) },
          { label: "Rush TD", value: n(st(s, "rush_td")) },
          { label: "Tgt/g", value: n(ratio(tgt, gp), 1) },
          { label: "Rec", value: `${n(st(s, "rec"))}-${n(st(s, "rec_yd"))}` },
          { label: "RZ att", value: n(st(s, "rush_rz_att")) },
          { label: "Brk tackles", value: n(st(s, "rush_btkl")) },
          { label: "YAC/att", value: n(ratio(s["rush_yac"], s["rush_att"]), 1) },
          { label: "Fum lost", value: n(st(s, "fum_lost")) },
        ];
      default:
        return [
          snap,
          { label: "Tgt/g", value: n(ratio(tgt, gp), 1) },
          { label: "Rec/g", value: n(ratio(s["rec"], gp), 1) },
          { label: "Yds/g", value: n(ratio(s["rec_yd"], gp), 1) },
          { label: "Catch %", value: pct(ratio(s["rec"], tgt)) },
          { label: "Y/Rec", value: n(ratio(s["rec_yd"], s["rec"]), 1) },
          { label: "Y/Tgt", value: n(ratio(s["rec_yd"], tgt), 1) },
          { label: "aDOT", value: n(ratio(s["rec_air_yd"], tgt), 1) },
          { label: "YAC/rec", value: n(ratio(s["rec_yar"], s["rec"]), 1) },
          { label: "RZ tgt", value: n(st(s, "rec_rz_tgt")) },
          { label: "TD", value: n(st(s, "rec_td") + st(s, "rush_td")) },
          { label: "Drops", value: n(st(s, "rec_drop")) },
        ];
    }
  });

  /** nflverse advanced metrics — only published for the latest completed season. */
  protected readonly advancedMetrics = computed<{ season: number; metrics: Metric[] } | null>(
    () => {
      const adv = this.advanced();
      const name = this.fullName();
      if (!adv || !name) return null;
      const gsis = adv.gsisByName.get(normalizeCfbdName(name));
      if (!gsis) return null;
      const p = adv.player.get(gsis);
      const pfr = adv.pfr.get(gsis);
      const ngs = adv.ngs.get(gsis);
      const ffo = adv.ffo.get(gsis);
      const season = p?.season ?? pfr?.season ?? ngs?.season ?? ffo?.season;
      if (!season || season !== this.season()) return null;
      const metrics: Metric[] = [];
      const push = (label: string, value: string, hint?: string) => {
        if (value !== "—") metrics.push({ label, value, hint });
      };
      const pos = this.pos();
      if (pos !== "QB") {
        push("Tgt share", pct(p?.target_share, 1));
        push("Air yd share", pct(p?.air_yards_share, 1));
        push("WOPR", n(p?.wopr, 2), "weighted opportunity");
        push("YPRR", n(pfr?.yprr, 2), "yards per route run");
        push("TPRR", pct(pfr?.tprr, 1), "targets per route run");
        push("Routes", n(pfr?.routes));
        push("Separation", n(ngs?.avg_separation, 1), "yards (NGS)");
      }
      if (pos === "RB" || pos === "QB") {
        push("RYOE/att", n(ngs?.rush_yards_over_expected_per_att, 2), "rush yds over expected");
      }
      if (pos === "QB") {
        push("CPOE", n(ngs?.cpoe, 1), "completion % over expected");
        push("Intended air yds", n(ngs?.avg_intended_air_yards, 1));
      }
      push("xFP", n(ffo?.xfp, 1), "expected fantasy points");
      push("Weighted opp.", n(ffo?.weighted_opportunity, 1));
      return metrics.length ? { season, metrics } : null;
    },
  );

  // ── Career ────────────────────────────────────────────────────────────
  protected readonly career = computed<CareerRow[]>(() => {
    const logs = this.logs();
    const sums = this.summaries();
    return this.activeSeasons().map((season) => ({
      season,
      team: primaryTeam(logs?.get(season) ?? []),
      summary: sums?.get(season)?.get(this.playerId()) ?? null,
    }));
  });

  protected selectSeason(season: number): void {
    this.pickedSeason.set(season);
    this.hoverWeek.set(null);
  }

  protected fmt(v: number | null | undefined, digits = 1): string {
    return n(v, digits);
  }

  protected rankClass(rank: number | null): string {
    if (rank === null) return "wk-rank";
    if (rank <= 12) return "wk-rank wk-rank--top12";
    if (rank <= 24) return "wk-rank wk-rank--top24";
    return "wk-rank";
  }
}
