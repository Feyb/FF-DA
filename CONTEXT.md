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

**Start/Sit plan**
Output of the Start/Sit optimizer (`StartSitPlan` in `core/utils/start-sit.util.ts`) for one
week: the current lineup (slot-aligned `roster.starters`), the optimal lineup, both projected
totals, suggested swaps and flagged starters. See REQ-SS-* in `REQUIREMENTS.md`.

**Weekly projection**
A player's Sleeper projected stat line for one week (`SleeperWeeklyProjection`), scored
half-PPR with 6-pt pass TD. When unavailable the plan falls back to redraft consensus value
(`StartSitScoreSource` = `"consensus"`).

**Optimizable slot**
A starter slot the optimizer fills: QB, RB, WR, TE, FLEX, SUPER_FLEX, REC_FLEX, WRRB_FLEX.
K/DEF/IDP slots are shown but never re-assigned.
