# 14. Mock opponents use the live prediction

Date: 2027-01-02

A mock draft is a rehearsal of the real draft. So its opponents now draw from the same chances as the
live likely picks: `predictPicks()` with the learned weights, the same expected picks and the limits
for habits. A small **safety rule** comes on top in startup and redraft mocks. This replaces what
[ADR 0012](0012-habits-must-prove-themselves.md) and
[ADR 0013](0013-survival-odds-fit-real-drafts.md) say about mock opponents.

## Why a safety rule

Measured on 480 teams per format in 15-round mocks without habits:

- The live calculation alone leaves 7.7 % of the teams without a full lineup. The rules before this
  decision left fewer than 0.5 %.
- In 1QB, 15 % of the teams took four or more quarterbacks.
- Picks in the first 5 rounds differ from the ADP by 5.8 places on average, before by 3.8. This is
  accepted, as it is what the live prediction expects of real managers.

With the safety rule, on 484 opponents per format drawn from the recorded ADP lists of
`pick-backtest.fixture.json`:

| 15 rounds          | No full lineup | More quarterbacks than starters and a backup | More than 2 tight ends |
| ------------------ | -------------- | -------------------------------------------- | ---------------------- |
| Redraft, 1QB       | 0              | 6 (at most 3 in a team)                      | 11 (at most 3)         |
| Redraft, superflex | 0              | 10 (at most 4)                               | 13 (at most 3)         |
| Startup, superflex | 0              | 5 (at most 4)                                | 11 (at most 3)         |

Drafts with only as many rounds as starting spots also leave no team without a full lineup.

## Decision

- When a team has only as many picks left as open starting spots, it takes a player who fills one.
- A quarterback or tight end beyond the starters and one backup counts 0.02 times. Superflex spots
  count as quarterback spots, flex spots do not count as tight end spots.
- The safety rule is a separate step after the prediction (`applySafetyRule()`). The live prediction
  and everything that shows chances do not use it.
- In rookie drafts, live and mock, an open starting spot makes a position at most 1.5 times as
  likely as one without need, instead of 3 times. Rookies are taken by value, and a rookie draft is
  far too short to fill a lineup. The 1.5 is an estimate, as rookie drafts have no ADP to test it
  against. Startup and redraft keep the learned weight.
- A rookie mock without rosters has no needs, neither for opponents nor in the suggestions.

## Considered Options

- **Keep looser weights for mock opponents**: habits stand out more, but the user practises against
  managers who behave differently from the prediction for the same league.
- **Put the safety rule into the prediction**: the live chances are learned from real managers, who
  do not follow such a rule.

## Consequences

- A league mate's habits are less visible in a mock than before: a factor of 0.67 to 1.5, from 2
  drafts on.
- A change of the prediction changes the mock drafts, too. The same seed gives another draft then.
