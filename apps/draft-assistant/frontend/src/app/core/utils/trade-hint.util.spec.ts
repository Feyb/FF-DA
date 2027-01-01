import { lastWeeks, type PlayerWeek, tradeHint } from "./trade-hint.util";

const STANDARD = { rec_yd: 0.1, rec_td: 6, rush_yd: 0.1, rush_td: 6, fum_lost: -2 };
const WINDOW = [14, 15, 16, 17];

/** Ten yards are one point. */
function games(weeks: number[], real: number, expected: number): PlayerWeek[] {
  return weeks.map((week) => ({
    week,
    real: { rec_yd: real * 10 },
    expected: { rec_yd: expected * 10 },
  }));
}
const hintFor = (weeks: PlayerWeek[], position = "WR") =>
  tradeHint(weeks, WINDOW, position, STANDARD);

describe("trade hint", () => {
  it("REQ-BS-04: 3 points below expected is Buy low, 3 above is Sell high", () => {
    expect(hintFor(games([14, 15, 16], 9, 12))?.kind).toBe("buy");
    expect(hintFor(games([14, 15, 16], 9.1, 12))).toBeNull();
    expect(hintFor(games([14, 15, 16], 15, 12))?.kind).toBe("sell");
    expect(hintFor(games([14, 15, 16], 14.9, 12))).toBeNull();
  });

  it("REQ-BS-04: needs 8 expected points per game", () => {
    expect(hintFor(games([14, 15, 16], 4, 8))?.kind).toBe("buy");
    expect(hintFor(games([14, 15, 16], 4, 7.9))).toBeNull();
  });

  it("REQ-BS-04: needs 3 games in the last 4 weeks, older games do not count", () => {
    expect(hintFor(games([14, 15, 17], 5, 12))?.recent.games).toBe(3);
    expect(hintFor(games([11, 12, 13, 15, 17], 5, 12))).toBeNull();
  });

  it("REQ-BS-04: only running backs, receivers and tight ends", () => {
    const unlucky = games([14, 15, 16], 5, 12);
    expect(["RB", "WR", "TE"].map((p) => hintFor(unlucky, p)?.kind)).toEqual(["buy", "buy", "buy"]);
    expect(["QB", "K", ""].map((p) => hintFor(unlucky, p))).toEqual([null, null, null]);
  });

  it("REQ-BS-04: the last 4 weeks are those of the data, not of a player", () => {
    const players = [{ weeks: games([1, 2, 17], 1, 1) }, { weeks: games([13, 14, 15, 16], 1, 1) }];
    expect(lastWeeks(players)).toEqual([14, 15, 16, 17]);
    expect(lastWeeks([{ weeks: games([1, 2], 1, 1) }])).toEqual([1, 2]);
  });

  it("REQ-BS-05: 'all season' needs a season average of 1 point in the same direction", () => {
    const recent = games([14, 15, 16], 8, 12);
    // 3 games at -4 and 3 even games are -2 per game, with 9 even games it is exactly -1.
    expect(hintFor([...games([1, 2, 3], 10, 10), ...recent])?.allSeason).toBeTrue();
    const nineEven = games([1, 2, 3, 4, 5, 6, 7, 8, 9], 10, 10);
    expect(hintFor([...nineEven, ...recent])?.season.difference).toBe(-1);
    expect(hintFor([...nineEven, ...recent])?.allSeason).toBeTrue();
    expect(hintFor([...nineEven, ...games([10], 10, 10), ...recent])?.allSeason).toBeFalse();
    // Lucky before: 3 games at +10 and 3 at -4 are +3 per game.
    expect(hintFor([...games([1, 2, 3], 20, 10), ...recent])?.allSeason).toBeFalse();
  });

  describe("REQ-BS-03: the league's scoring counts for real and expected points", () => {
    // Per game: 6 of 8 expected catches, 50 of 80 yards, 0 of 0.5 touchdowns, 2 of 4 first downs.
    const weeks: PlayerWeek[] = WINDOW.map((week) => ({
      week,
      real: { rec: 6, rec_yd: 50, rec_fd: 2 },
      expected: { rec: 8, rec_yd: 80, rec_td: 0.5, rec_fd: 3, rush_fd: 1 },
    }));
    const points = (scoring: Record<string, number>, position = "TE") => {
      const hint = tradeHint(weeks, WINDOW, position, { ...STANDARD, ...scoring })!;
      return [hint.recent.real, hint.recent.expected, hint.recent.difference];
    };

    it("Standard, Half-PPR and PPR", () => {
      expect(points({})).toEqual([5, 11, -6]);
      expect(points({ rec: 0.5 })).toEqual([8, 15, -7]);
      expect(points({ rec: 1 })).toEqual([11, 19, -8]);
    });

    it("tight end premium, for tight ends only", () => {
      expect(points({ rec: 1, bonus_rec_te: 0.5 })).toEqual([14, 23, -9]);
      expect(points({ rec: 1, bonus_rec_te: 0.5 }, "WR")).toEqual([11, 19, -8]);
    });

    it("points per first down, also by position", () => {
      expect(points({ rec_fd: 1, rush_fd: 0.5 })).toEqual([7, 14.5, -7.5]);
      expect(points({ bonus_fd_te: 1 })).toEqual([7, 15, -8]);
      expect(points({ bonus_fd_te: 1 }, "WR")).toEqual([5, 11, -6]);
    });

    it("leaves bonuses for long plays and 100-yard games out", () => {
      expect(points({ bonus_rec_yd_100: 3, rec_td_40p: 2 })).toEqual([5, 11, -6]);
    });
  });
});
