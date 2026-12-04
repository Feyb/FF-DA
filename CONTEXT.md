# Context: Draft Assistant

Domain language for the draft-assistant frontend. Use these terms exactly when
naming files, classes, methods, signals, tests, and issue titles.

## Core terms

**DraftPlayerRow**
The shared, normalised row shape that callers (DraftStore, PlayersStore,
TeamViewStore) consume. Defined in `core/models`. Built by
`PlayerNormalizationService.buildPlayerRows()`. Carries identity + ranks/tiers
from every available ranking source plus computed `sleeperRank` and `adpDelta`.

**Ranking source**
An external feed of player rankings/values that contributes fields to
`DraftPlayerRow`. The available sources are: `ktc`, `flock`, `flockRookie`,
`fpAdp`, `fc`, `ffc`. Each is fetched by an adapter under `core/adapters/`.
Callers ask `PlayerNormalizationService` for a subset via the `sources` input.

**LeagueFormat**
The pair of facts that drive format-specific adapter fetches:
`{ isSuperflex, isRookie }`. 1QB vs Superflex affects which KTC/Flock/FantasyPros
file ships; rookie vs redraft affects which FantasyCalc/FFC variant applies.

**PlayerNormalizationService**
The single module that owns the pipeline external sources →
`DraftPlayerRow[]`. Callers pass a `LeagueFormat`, a season, and the
`RankingSource`s they care about; they never see adapter Maps.

## Player Alerts

**PlayerAlert**
One entry in the Player Alerts feed (`core/models/player-alert.model.ts`): type
(`injury`, `team`, `depthChart`, `trendingAdd`, `trendingDrop`), scope
(`rostered` or `available`), old → new value, detection time, read flag.
Derived from Sleeper data only; persisted per league.

**Roster Snapshot**
The watched fields (injury status, team, depth chart order) of the user's
rostered players at one point in time. Each check diffs the new snapshot
against the stored one; the first snapshot for a league is the **baseline**
and yields no alerts.

**Position of Need**
A QB/RB/WR/TE position where the user's roster is thin relative to the league's
starting slots (see REQUIREMENTS AL-08). Trending adds of available players are
only alerted for these positions.
