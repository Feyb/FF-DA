# 13. Survival odds fit real drafts

Date: 2027-01-02

The odds that a player is still there at the user's next pick were too sure of themselves. They now
come from one rule that fits finished drafts: a **logistic spread of √ADP picks** around the ADP, and
**each opponent pick takes exactly one player**.

## What was wrong

- The spread was a guess and too small, above all for the first rounds (1.5 picks for ADP 12).
- A normal distribution treats a player who fell far past his ADP as almost certainly gone with the
  next pick. In real drafts such players often keep falling.
- The formula looked at each player alone. In the first 12 picks its odds added up to 2.3 players
  taken per pick. The simulation takes one, so the two disagreed.

## How it was measured

- 42 startup and redraft drafts of 2021 to 2026 with an ADP list, without keeper leagues that did not
  mark their kept players (rule of ADR 0012). Asked at every pick of every team: which of the best 24
  available players by ADP are still there at this team's next pick? Every draft counts the same.
- The form and the spread were chosen on drafts up to 2024 and compared on 2025. Then one look at 2026.

## Result

How often a player was really still there when the app said:

| The app says          | 2 % | 11 % | 23 % | 41 % | 61 % | 78 % | 90 % | 98 % |
| --------------------- | --- | ---- | ---- | ---- | ---- | ---- | ---- | ---- |
| Before, 2025 and 2026 | 10  | 23   | 29   | 38   | 50   | 68   | 84   | 94   |
| Now, 2025 and 2026    | 5   | 15   | 23   | 38   | 58   | 78   | 91   | 96   |

Each column is a group of odds with about this average; the first one holds everything below 5 %.

Log loss per player, lower is better, with the 95 % range of the gain, resampled by whole drafts:

| Drafts     | Before | Now   | Gain                     | Better in |
| ---------- | ------ | ----- | ------------------------ | --------- |
| up to 2024 | 0.709  | 0.513 | +0.196 (0.050 to 0.445)  | 20 of 25  |
| 2025       | 0.588  | 0.471 | +0.118 (0.014 to 0.260)  | 6 of 9    |
| 2026       | 0.531  | 0.491 | +0.040 (-0.014 to 0.107) | 3 of 8    |

2026 alone does not prove the gain: 5 drafts got slightly worse, by 0.05 at most, and 3 got better,
by up to 0.21. Its calibration is better, though: 61 % was really 46 % before and 57 % now.

Rookie drafts have no ADP list. In 24 of them, with the rookies ordered by their dynasty ADP of the
same season, the log loss went from 0.647 to 0.487. That order already knows how the season went, so
this is only a hint. A spread about 30 % smaller would fit them slightly better (0.475).

## Decision

- Hazard per pick from the logistic spread with scale √ADP. `survivalOdds()` shares each pick among
  the players still available, so that the odds taken add up to one player.
- The same spread holds for every ADP list and for the ranking order. The standard deviation of the
  FFC list is shown in the player details but no longer used in the odds: it comes from mock drafts
  and is not tested here.
- _Replaced by [ADR 0014](0014-mock-opponents-use-the-live-prediction.md)._ CPU drafters in mock drafts keep their old reach. It makes credible drafts and was not part of this
  measurement.
- `survival-backtest.spec.ts` checks the odds on the recorded drafts of 2026.

## Considered Options

- **Only a wider normal distribution**: fixes the middle, but 2 % still was 18 % in reality.
- **A fixed part plus a share of the ADP**: fits as well, but needs two learned numbers.
- **A small chance that nobody wants the player**: helps players who fell, not the other odds.

## Consequences

- Low odds are still a little too low and high odds a little too high: 2 % is really about 5 %.
- The past ADP is the last list of its season, not the one on the day of the draft. Real ADP on draft
  day may fit somewhat better than shown here.
- The waiting bonus uses the new odds and keeps its limit of 15 %. Tiers still come first.
- 2026 is used up as a holdout for the odds, too.
