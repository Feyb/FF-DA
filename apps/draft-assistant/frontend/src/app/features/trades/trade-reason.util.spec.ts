import type { TradeAsset } from "../../core/models/trade.models";
import {
  bestSlotUpgrade,
  buildTradeReasons,
  formatSigned,
  ReasonLineup,
} from "./trade-reason.util";

const asset = (id: string, position: string, value: number, age = 25): TradeAsset => ({
  id,
  kind: "player",
  name: id,
  position,
  age,
  dynastyValue: value,
  redraftValue: value,
});

const lineup = (...slots: [string, string, TradeAsset | null][]): ReasonLineup => ({
  slots: slots.map(([label, slot, a]) => ({ label, slot, asset: a, value: a?.redraftValue ?? 0 })),
});

describe("trade-reason.util", () => {
  const a = asset("Player A", "RB", 3000, 28);
  const b = asset("Player B", "RB", 4240, 23);
  const w1 = asset("Wide 1", "WR", 2000);
  const w2 = asset("Wide 2", "WR", 2900);

  it("formats signed numbers with thousands separators", () => {
    expect(formatSigned(1240)).toBe("+1,240");
    expect(formatSigned(-900)).toBe("-900");
  });

  it("finds the biggest changed-slot upgrade", () => {
    const up = bestSlotUpgrade(lineup(["RB2", "RB", a]), lineup(["RB2", "RB", b]));
    expect(up?.delta).toBe(1240);
    expect(bestSlotUpgrade(lineup(["RB2", "RB", a]), lineup(["RB2", "RB", a]))).toBeNull();
  });

  it("orders reasons: slot upgrade, partner need, consolidation (max 3)", () => {
    const reasons = buildTradeReasons({
      trade: { give: [a, asset("x", "TE", 100)], get: [b], userGain: 0.1 },
      userDirection: "contend",
      userLineupBefore: lineup(["RB2", "RB", a]),
      userLineupAfter: lineup(["RB2", "RB", b]),
      partnerLineupBefore: lineup(["WR2", "WR", w1]),
      partnerLineupAfter: lineup(["WR2", "WR", w2]),
      leagueRanks: new Map([["Player B", 20]]),
    });
    expect(reasons).toEqual([
      "Upgrades your RB2: Player A → Player B (+1,240)",
      "They need a WR: their WR2 improves by +900",
      "You consolidate 2 assets into 1 top-24 player",
    ]);
  });

  it("adds a rebuild reason with age and pick details", () => {
    const pick: TradeAsset = {
      ...asset("2027 1st", "PICK", 3000),
      kind: "pick",
      age: null,
      season: "2027",
      round: 1,
    };
    const reasons = buildTradeReasons({
      trade: { give: [a], get: [b, pick], userGain: 0.05 },
      userDirection: "rebuild",
      userLineupBefore: lineup(["RB1", "RB", a]),
      userLineupAfter: lineup(["RB1", "RB", a]),
      partnerLineupBefore: lineup(["RB1", "RB", b]),
      partnerLineupAfter: lineup(["RB1", "RB", b]),
      leagueRanks: new Map(),
    });
    expect(reasons).toEqual([
      "You turn 1 asset into depth (2 assets)",
      "Fits your rebuild: younger by 5.0 yrs on average / adds a 2027 1st",
    ]);
  });
});
