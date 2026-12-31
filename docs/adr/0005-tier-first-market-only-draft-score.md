# 5. Tier first, market-only draft score

Date: 2026-12-31

## Status

Accepted. Replaces the bonus rules of [ADR 0003](0003-cross-positional-basevalue.md).

## Context

The draft score multiplied the market value by age, draft capital and efficiency factors, although
market values already include them. Four bonuses (tier cliff, value over next pick, survival,
position run) measured the same thing, scarcity, and added up. A slightly higher score could put a
player from a clearly worse tier first, and Best Available, the AI assistant and mock drafts each
used another order.

## Decision

- Players are ordered by overall tier first. The score decides only inside a tier.
- `Draft score = consensus value × need × (1 + waiting bonus)`. One waiting bonus of 0 to 15 %
  replaces the four scarcity bonuses.
- Tiers: Flock for startup and rookie drafts, calculated from redraft values for redraft (Flock
  tiers are dynasty tiers), the user's own tiers when My Rankings is on.
- Facts such as age or efficiency are shown as information and never scored.
- The Draft page, Best Available, the AI assistant and mock drafts share this one ranking.

## Consequences

- The order depends on the quality of the tiers. A tier with many players leaves more to the score.
- Scarcity and need can no longer make a big difference between positions of different tiers.
- NFL data can be missing or wrong without any effect on the ranking.
