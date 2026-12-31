# 6. Trade values have their own scale

Date: 2026-12-31

`TradeValueService` calculates its own Consensus Trade Value (best asset of every source = 10000) and
does not reuse BaseValue from `ConsensusAggregatorService`. A trade needs one number for players and
draft picks that is the same in every situation. BaseValue has no picks, is weighted per draft mode
and is relative to the player pool of the draft.

## Considered Options

- **Reuse BaseValue**: rejected for the reasons above. The first reason, that BaseValue could not
  compare positions, no longer holds since [ADR 0003](0003-cross-positional-basevalue.md).

## Consequences

- The app shows two values for a player. They are not comparable with each other.
