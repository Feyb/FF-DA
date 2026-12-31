# 7. The Sleeper ID is the player key

Date: 2026-12-31

Every ranking and statistic is attached to a player by Sleeper ID, because the app gets its players,
rosters and drafts from Sleeper. The nflverse sync translates GSIS and Pro Football Reference IDs
while it writes the assets. Ranking sources without a reliable Sleeper ID are matched by name, with
position and team to separate players who share a name. An entry that still fits two players equally
well is left out, because a missing value is better than another player's value.

## Considered Options

- **Join Flock by its own player ID**: rejected. It looks like a Sleeper ID but is a different number
  for newer players.
- **Match by name only**: rejected. It gives a player the values of another one with the same name.

## Consequences

- `fetch-nflverse-rosters.mjs` must run before the other nflverse scripts.
- A player whose name is spelled differently in a source has no value from it.
