import { Injectable } from "@angular/core";
import {
  LineupSuggestion,
  MatchupGrade,
  NflDefenseStatsAsset,
  PlayerMatchup,
  TeamViewPlayer,
} from "../models";

const SKILL_POSITIONS = new Set(["QB", "RB", "WR", "TE"]);
/** Sleeper injury designations that mean the player should not be started. */
const UNAVAILABLE_STATUSES = new Set([
  "OUT",
  "O",
  "IR",
  "PUP",
  "SUS",
  "NA",
  "DOUBTFUL",
  "D",
  "COV",
]);
/** Minimum projected-points edge (per week) before suggesting a swap. */
const MIN_PROJECTION_GAIN = 2;

@Injectable({ providedIn: "root" })
export class LineupSuggestionService {
  /** Map a defense rank (1–32) to a matchup grade. 1 = easiest = A. */
  gradeRank(rank: number): MatchupGrade {
    if (rank <= 8) return "A";
    if (rank <= 16) return "B";
    if (rank <= 24) return "C";
    if (rank <= 29) return "D";
    return "F";
  }

  getMatchup(
    player: TeamViewPlayer,
    week: number,
    defenseStats: NflDefenseStatsAsset,
  ): PlayerMatchup {
    const { playerId, team, position } = player;

    if (!team || !SKILL_POSITIONS.has(position)) {
      return {
        playerId,
        opponentTeam: null,
        onBye: false,
        defenseRank: null,
        curAvgPtsAllowed: null,
        prevAvgPtsAllowed: null,
        grade: null,
      };
    }

    const weekStr = String(week);
    const opponentTeam = defenseStats.schedule[team]?.[weekStr] ?? null;

    if (opponentTeam === null) {
      // The schedule comes from the full season (games.csv), so byeWeeks covers future weeks too.
      const isConfirmedBye = defenseStats.byeWeeks[team]?.includes(weekStr) ?? false;

      return {
        playerId,
        opponentTeam: null,
        onBye: isConfirmedBye,
        defenseRank: null,
        curAvgPtsAllowed: null,
        prevAvgPtsAllowed: null,
        grade: null,
      };
    }

    const posKey = position as "QB" | "RB" | "WR" | "TE";
    const defEntry = defenseStats.teams[opponentTeam]?.[posKey] ?? null;

    return {
      playerId,
      opponentTeam,
      onBye: false,
      defenseRank: defEntry?.curRank ?? null,
      curAvgPtsAllowed: defEntry?.curAvgPts ?? null,
      prevAvgPtsAllowed: defEntry?.prevAvgPts ?? null,
      grade: defEntry?.curRank != null ? this.gradeRank(defEntry.curRank) : null,
    };
  }

  buildMatchupMap(
    players: TeamViewPlayer[],
    week: number,
    defenseStats: NflDefenseStatsAsset,
  ): Map<string, PlayerMatchup> {
    const map = new Map<string, PlayerMatchup>();
    for (const player of players) {
      map.set(player.playerId, this.getMatchup(player, week, defenseStats));
    }
    return map;
  }

  /** True when a Sleeper injury designation means the player will (very likely) not play. */
  isUnavailable(player: TeamViewPlayer): boolean {
    const s = (player.injuryStatus ?? "").toUpperCase();
    return UNAVAILABLE_STATUSES.has(s);
  }

  /**
   * Start/sit suggestions per starter slot (same position only).
   *
   * - With projections: suggest the best healthy bench player when they out-project the
   *   starter by at least MIN_PROJECTION_GAIN (or the starter is out / on bye).
   * - Without projections: only replace starters that are out / on bye, using the
   *   healthiest, most valuable bench player. Matchup rank alone never triggers a swap —
   *   it ignores player quality and would bench a WR2 for a WR6.
   * - Injured (Out/IR/Doubtful/…) or bye-week bench players are never suggested.
   */
  buildSuggestions(
    starters: TeamViewPlayer[],
    bench: TeamViewPlayer[],
    matchups: Map<string, PlayerMatchup>,
    projections: Map<string, number> | null = null,
  ): LineupSuggestion[] {
    const suggestions: LineupSuggestion[] = [];
    const used = new Set<string>();
    const proj = (p: TeamViewPlayer): number | null => projections?.get(p.playerId) ?? null;
    const onBye = (p: TeamViewPlayer): boolean => matchups.get(p.playerId)?.onBye ?? false;

    for (const starter of starters) {
      if (!SKILL_POSITIONS.has(starter.position)) continue;

      const starterOut = onBye(starter) || this.isUnavailable(starter);
      const candidates = bench.filter(
        (c) =>
          c.position === starter.position &&
          !used.has(c.playerId) &&
          !onBye(c) &&
          !this.isUnavailable(c),
      );
      if (candidates.length === 0) continue;

      const starterProj = starterOut ? 0 : proj(starter);
      let best: TeamViewPlayer | null = null;

      if (projections && starterProj !== null) {
        const ranked = candidates
          .filter((c) => proj(c) !== null)
          .sort((a, b) => (proj(b) ?? 0) - (proj(a) ?? 0));
        const top = ranked[0];
        if (top) {
          const gain = (proj(top) ?? 0) - starterProj;
          if (starterOut ? (proj(top) ?? 0) > 0 : gain >= MIN_PROJECTION_GAIN) best = top;
        }
      } else if (starterOut) {
        best =
          [...candidates].sort(
            (a, b) =>
              (b.ktcValue ?? 0) - (a.ktcValue ?? 0) ||
              (a.averageRank ?? Infinity) - (b.averageRank ?? Infinity),
          )[0] ?? null;
      }

      if (!best) continue;
      used.add(best.playerId);
      suggestions.push({
        position: starter.position,
        toStart: best,
        toSit: starter,
        reason: this.reason(starter, best, matchups, proj(starter), proj(best)),
      });
    }

    return suggestions;
  }

  private reason(
    starter: TeamViewPlayer,
    candidate: TeamViewPlayer,
    matchups: Map<string, PlayerMatchup>,
    starterProj: number | null,
    candidateProj: number | null,
  ): string {
    const fmt = (n: number) => n.toFixed(1);
    const opp = (m: PlayerMatchup | undefined) =>
      m?.opponentTeam
        ? ` vs ${m.opponentTeam}${m.defenseRank != null ? ` (#${m.defenseRank} easiest)` : ""}`
        : "";
    const cm = matchups.get(candidate.playerId);
    const sm = matchups.get(starter.playerId);

    let why: string;
    if (matchups.get(starter.playerId)?.onBye) why = `${starter.fullName} is on bye.`;
    else if (this.isUnavailable(starter)) why = `${starter.fullName} is ${starter.injuryStatus}.`;
    else
      why =
        `${starter.fullName} projects ${starterProj != null ? fmt(starterProj) : "?"} pts` +
        `${opp(sm)}.`;

    const cand =
      `${candidate.fullName} projects ` +
      `${candidateProj != null ? fmt(candidateProj) : "n/a"} pts${opp(cm)}.`;
    return `${why} ${cand}`;
  }
}
