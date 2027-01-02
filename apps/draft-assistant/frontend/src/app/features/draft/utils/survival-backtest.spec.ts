/// <reference types="jasmine" />

import { survivalOdds } from "../../../core/utils/survival.util";
import { runHazardFactors } from "./board-state.util";
import recorded from "./pick-backtest.fixture.json";

const SHOWN_PLAYERS = 24;
const positionById = new Map(
  Object.entries(recorded.positions).flatMap(([position, ids]) =>
    ids.split(" ").map((id) => [id, position] as const),
  ),
);

interface Forecast {
  odds: number;
  stillThere: boolean;
  /** Every draft counts the same, however many picks it has. */
  weight: number;
}

const forecasts = recorded.holdout.flatMap((draft): Forecast[] => {
  const picked = draft.picks.split(" ").map((text) => text.split("@")[0]);
  const pickNoOf = new Map(picked.map((id, i) => [id, i + 1]));
  const list = recorded.adp[draft.adp as keyof typeof recorded.adp]
    .split(" ")
    .map((entry) => entry.split(":"))
    .map(([playerId, adp]) => ({ playerId, mean: Number(adp) }))
    .sort((a, b) => a.mean - b.mean);
  const out: Omit<Forecast, "weight">[] = [];
  picked.forEach((choice, i) => {
    const pickNo = i + 1;
    const round = Math.ceil(pickNo / draft.teams);
    // Snake: mirrored at the end of the round.
    const next = 2 * round * draft.teams + 1 - pickNo;
    if (next > picked.length || next === pickNo + 1) return;
    const recent = picked.slice(0, i).map((id, n) => ({ player_id: id, pick_no: n + 1 }));
    const factors = runHazardFactors(recent, positionById);
    const open = list.filter(({ playerId }) => (pickNoOf.get(playerId) ?? Infinity) >= pickNo);
    const odds = survivalOdds(
      open.map(({ playerId, mean }) => ({
        mean,
        hazardFactor: factors[positionById.get(playerId)!],
      })),
      Array.from({ length: next - pickNo - 1 }, (_, n) => pickNo + 1 + n),
    );
    open.slice(0, SHOWN_PLAYERS).forEach(({ playerId }, n) => {
      if (playerId === choice) return;
      out.push({
        odds: odds[n],
        stillThere: (pickNoOf.get(playerId) ?? Infinity) >= next,
      });
    });
  });
  return out.map((f) => ({ ...f, weight: 1 / out.length }));
});

/** Why: docs/adr/0013-survival-odds-fit-real-drafts.md */
describe("survival odds on recorded drafts of 2026", () => {
  const limits = [0, 0.1, 0.3, 0.5, 0.7, 0.9, 1.01];

  limits.slice(1).forEach((to, i) => {
    const from = limits[i];
    it(`REQ-WB-05: odds from ${from * 100} % to ${Math.min(100, to * 100)} % come true as often as they say`, () => {
      const group = forecasts.filter((f) => f.odds >= from && f.odds < to);
      const weight = group.reduce((sum, f) => sum + f.weight, 0);
      const said = group.reduce((sum, f) => sum + f.odds * f.weight, 0) / weight;
      const real = group.reduce((sum, f) => sum + Number(f.stillThere) * f.weight, 0) / weight;
      expect(group.length).toBeGreaterThan(500);
      expect(Math.abs(said - real))
        .withContext(`says ${said.toFixed(3)}, was ${real.toFixed(3)}`)
        .toBeLessThan(0.07);
    });
  });
});
