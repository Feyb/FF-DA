import {
  buildGameLog,
  buildSeasonSummaries,
  minGamesForPpgRank,
  primaryTeam,
  projectedPoints,
  scoreStatLine,
  scoringLabel,
  sleeperPointsKey,
  summarizeConsistency,
  toScoringSettings,
} from "./fantasy-stats.util";

// Josh Allen, 2025 week 5 (real Sleeper stat line, trimmed to scoring keys).
const ALLEN_WK5 = {
  gp: 1,
  pass_yd: 253,
  pass_td: 2,
  pass_int: 1,
  rush_yd: 53,
  fum_lost: 1,
  pts_half_ppr: 20.42,
};

const STANDARD = { pass_yd: 0.04, pass_td: 4, pass_int: -1, rush_yd: 0.1, fum_lost: -2, rec: 0.5 };

describe("fantasy-stats.util", () => {
  describe("scoreStatLine", () => {
    it("reproduces Sleeper's points with standard scoring", () => {
      expect(scoreStatLine(ALLEN_WK5, STANDARD)).toBe(20.42);
    });

    it("applies the league's own settings (6pt pass TD)", () => {
      expect(scoreStatLine(ALLEN_WK5, { ...STANDARD, pass_td: 6 })).toBe(24.42);
    });

    it("falls back to Sleeper Half-PPR without league scoring", () => {
      expect(scoreStatLine(ALLEN_WK5, null)).toBe(20.42);
    });

    it("returns 0 for a missing stat line", () => {
      expect(scoreStatLine(undefined, STANDARD)).toBe(0);
    });
  });

  describe("projectedPoints", () => {
    const te = { rec: 6, rec_yd: 60, rec_td: 0.5, pts_ppr: 15, pts_half_ppr: 12, pts_std: 9 };
    const league = { rec: 0.5, rec_yd: 0.1, rec_td: 6, pass_td: 4, pass_yd: 0.04 };

    it("uses the league's settings, e.g. 6 points per passing touchdown", () => {
      const qb = { pass_yd: 250, pass_td: 2, pts_half_ppr: 18 };
      expect(projectedPoints(qb, league, "QB")).toBe(18);
      expect(projectedPoints(qb, { ...league, pass_td: 6 }, "QB")).toBe(22);
    });

    it("adds the TE premium for tight ends only", () => {
      const premium = { ...league, bonus_rec_te: 0.5 };
      expect(projectedPoints(te, league, "TE")).toBe(12);
      expect(projectedPoints(te, premium, "TE")).toBe(15);
      expect(projectedPoints(te, premium, "WR")).toBe(12);
    });

    it("falls back to Sleeper's points without raw stats, for kickers and without a league", () => {
      const pointsOnly = { pts_ppr: 11, pts_half_ppr: 9, pts_std: 7 };
      expect(projectedPoints(pointsOnly, league, "WR")).toBe(9);
      expect(projectedPoints({ ...pointsOnly, fgm: 2 }, { fgm: 3 }, "K")).toBe(7);
      expect(projectedPoints(te, null, "TE")).toBe(12);
      expect(projectedPoints(undefined, league, "WR")).toBeNull();
      expect(projectedPoints({ gp: 1 }, league, "WR")).toBeNull();
    });

    it("treats a missing reception setting as 0", () => {
      const scoring = toScoringSettings({ pass_td: 4 });
      expect(projectedPoints({ pts_ppr: 3, pts_std: 1 }, scoring, "WR")).toBe(1);
      expect(scoringLabel(scoring)).toBe("League · Standard");
    });
  });

  it("toScoringSettings keeps numeric non-zero values only", () => {
    expect(toScoringSettings({ rec: "0.5", pass_td: 6, foo: "x", zero: 0 })).toEqual({
      rec: 0.5,
      pass_td: 6,
    });
    expect(toScoringSettings({})).toBeNull();
    expect(toScoringSettings(undefined)).toBeNull();
  });

  it("sleeperPointsKey follows reception scoring", () => {
    expect(sleeperPointsKey({ rec: 1 })).toBe("pts_ppr");
    expect(sleeperPointsKey({ rec: 0.5 })).toBe("pts_half_ppr");
    expect(sleeperPointsKey({ pass_td: 4 })).toBe("pts_std");
    expect(sleeperPointsKey(null)).toBe("pts_half_ppr");
  });

  it("minGamesForPpgRank scales early in the season", () => {
    expect(minGamesForPpgRank(17)).toBe(4);
    expect(minGamesForPpgRank(3)).toBe(2);
    expect(minGamesForPpgRank(1)).toBe(1);
  });

  describe("buildSeasonSummaries", () => {
    const pos: Record<string, string> = { a: "WR", b: "WR", c: "WR", q: "QB", k: "K" };
    const totals = new Map<string, Record<string, number>>([
      ["a", { gp: 17, rec: 100, rec_yd: 1400, rec_td: 10 }], // 50 + 140 + 60 = 250
      ["b", { gp: 6, rec: 40, rec_yd: 700, rec_td: 6 }], // 20 + 70 + 36 = 126 → 21 ppg
      ["c", { gp: 2, rec: 20, rec_yd: 300, rec_td: 3 }], // 10 + 30 + 18 = 58 → 29 ppg, too few games
      ["q", { gp: 17, pass_yd: 4000, pass_td: 30 }],
      ["k", { gp: 17, fgm: 30 }],
    ]);
    const scoring = { rec: 0.5, rec_yd: 0.1, rec_td: 6, pass_yd: 0.04, pass_td: 4 };
    const result = buildSeasonSummaries(2025, totals, (id) => pos[id], scoring);

    it("skips non-fantasy positions", () => {
      expect(result.has("k")).toBeFalse();
    });

    it("ranks finishes by total points within position", () => {
      expect(result.get("a")?.points).toBe(250);
      expect(result.get("a")?.posFinish).toBe(1);
      expect(result.get("b")?.posFinish).toBe(2);
      expect(result.get("c")?.posFinish).toBe(3);
      expect(result.get("q")?.posFinish).toBe(1);
    });

    it("ranks PPG only among players with enough games", () => {
      expect(result.get("b")?.ppg).toBe(21);
      expect(result.get("b")?.ppgRank).toBe(1);
      expect(result.get("a")?.ppgRank).toBe(2);
      expect(result.get("c")?.ppgRank).toBeNull();
    });
  });

  describe("game log + consistency", () => {
    const raw = {
      "1": {
        week: 1,
        team: "MIN",
        opponent: "CHI",
        is_away_team: true,
        stats: { gp: 1, rec: 4, rec_yd: 44, pos_rank_half_ppr: 20 },
      },
      "2": {
        week: 2,
        team: "MIN",
        opponent: "ATL",
        stats: { gp: 1, rec: 9, rec_yd: 120, rec_td: 1, pos_rank_half_ppr: 3 },
      },
      "3": {
        week: 3,
        team: "MIN",
        opponent: "CIN",
        stats: { gp: 1, rec: 2, rec_yd: 15, pos_rank_half_ppr: 60 },
      },
      "6": null,
      "7": {
        week: 7,
        team: "MIN",
        opponent: "PHI",
        stats: { gms_active: 0, pos_rank_half_ppr: 999 },
      },
    };
    const scoring = { rec: 0.5, rec_yd: 0.1, rec_td: 6 };
    const log = buildGameLog(raw, scoring);

    it("builds sorted weeks, skips null rows and flags unplayed weeks", () => {
      expect(log.map((g) => g.week)).toEqual([1, 2, 3, 7]);
      expect(log[0].points).toBe(6.4);
      expect(log[0].isAway).toBeTrue();
      expect(log[3].played).toBeFalse();
      expect(log[3].weeklyRank).toBeNull();
    });

    it("counts top-12 / top-24 weeks and boom/bust", () => {
      const c = summarizeConsistency(log, "WR");
      expect(c.games).toBe(3);
      expect(c.top12).toBe(1);
      expect(c.top24).toBe(2);
      expect(c.boomPct).toBeCloseTo(1 / 3);
      expect(c.bustPct).toBeCloseTo(1 / 3);
      expect(c.high).toBe(22.5);
      expect(c.low).toBe(2.5);
      expect(c.median).toBe(6.4);
    });

    it("finds the primary team", () => {
      expect(primaryTeam(log)).toBe("MIN");
    });
  });
});
