# 12. Habits must prove themselves before they move the odds

Date: 2027-01-02

Draft habits look convincing, but a manager has few drafts, and most picks follow ADP and need anyway.
So a habit may change the survival odds only when it makes predictions better on newer drafts that
were not used for learning. **It does not yet, so its weight in the odds is 0.** Habits stay visible in
the likely picks and in the manager profile.

## How it was measured

- 13 managers of one league and 82 of their drafts. Predicted are their picks in startup and redraft
  drafts, with only the drafts finished before. Rookie and IDP drafts count as history only, because
  they have no ADP. The double weight for the user's own league is not part of the test.
- Weights learned on drafts up to 2024 (888 picks), variant chosen on 2025 (291 picks), then one look
  at 2026 (404 picks, 8 drafts).
- Rule set before that look: the 95 % range of the gain, resampled by whole drafts, must be above 0.
  Picks of one draft depend on each other, so the number of drafts counts, not the number of picks.
- Drafts that lack more than 5 players of the first half of the ADP list are left out. These are
  keeper leagues that did not mark their kept players.

## Result

Gain in log loss per pick over the best fit for ADP and need, with the 95 % range. Higher is better.

| Habits                      | 2025                     | 2026                     |
| --------------------------- | ------------------------ | ------------------------ |
| Player, weight 0.5 (chosen) | +0.006 (-0.001 to 0.021) | +0.026 (-0.001 to 0.046) |
| Same, only earlier seasons  | +0.003 (-0.013 to 0.014) | +0.014 (-0.023 to 0.027) |
| Position, weight 0.5        | 0.000 (-0.012 to 0.005)  | +0.004 (-0.010 to 0.016) |

- The real pick was in the top 5 in 46.0 % instead of 45.3 % of cases, in the top 10 in 66.6 %
  instead of 64.9 %.
- For the question the odds answer, "is he still there at my next turn?", habits made 2026 slightly
  worse: log loss 0.5231 instead of 0.5228.
- Both habits together came out above 0 in 2026 (+0.027, 0.004 to 0.046). They were not the chosen
  variant, and picking them after the look would be choosing on the test data.

2026 is not a clean holdout. The form of the model and how fast a habit grows with the number of
drafts come from #125, where variants were compared on 2026 as well. That favours habits, and they
still do not pass.

## Decision

- `ODDS_HABIT_WEIGHTS` is 0. `pick-backtest.spec.ts` repeats the comparison on recorded, anonymous
  drafts and fails if the weight is not 0 without proof. The recording knows only the season of a
  draft, so it repeats the second row of the table.
- The limits hold for the survival odds and the likely picks: a factor of 0.67 to 1.5 for one pick, from
  2 drafts on. The likely picks stay on this side because lifting their limit brings no proven gain: +0.002
  (-0.001 to 0.004) per pick on the recorded drafts of 2026.
- _Replaced by [ADR 0014](0014-mock-opponents-use-the-live-prediction.md)._ The limits do not hold for mock opponents. They are meant to be recognisable, not to be right, so
  their habits count in full. They also keep the ADP weights from before this decision (`late` 2.9,
  `order` 0.8): the learned ones are so strict that a habit could hardly beat the ADP.
- The weights for ADP and need were learned again without the unmarked keeper drafts, which had
  distorted them. The log loss on 2025 went from 3.35 to 3.31. The best fit reaches 3.27, but it is
  too sure of the first 6 picks and makes players who fell a few picks less likely than the next
  ones. So `late` and `fallen` are set to 4 and the other two learned, which keeps the first picks as
  good as before. These values were set on drafts up to 2025, after the look at 2026, and have no
  own result for 2026. Two fits from before the look (`fallen` 0 and 9.5) went from 3.38 to 3.31
  there.
- The likely picks keep the habit weights of #125.

## Considered Options

- **Count them because the average gain is positive**: 8 drafts can show that by chance.
- **Leave the calculation out until it is proven**: the test would then have nothing to switch on,
  and the limits could not be tested.

## Consequences

- To try again, record drafts of a new season, such as 2027, as the holdout. 2026 is used up.
- The ADP of past seasons is the last list of that season, not the one on the day of the draft. This
  helps both sides of the comparison alike.
- The odds themselves are too sure: where they say 2 %, the player was still there in 13 % of cases,
  and where they say 75 %, in 63 % (drafts up to 2024). Habits do not change that. Fixed in
  [ADR 0013](0013-survival-odds-fit-real-drafts.md).
