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

**Compare selection**
The 2–4 players the user picked for side-by-side comparison. Owned by the root
`CompareStore` (`features/compare`), ordered oldest-first, persisted via
`StorageService`. Adding a 5th player drops the oldest.

**ComparePlayerSnapshot**
Frozen copy of a player's compare-relevant fields taken from a `DraftPlayerRow`-shaped
row (plus Draft-only `effScore`) when it enters the Compare selection. Refreshed from the
current page before the Compare view opens.

**Compare view**
The lazy-loaded side-by-side table (bottom sheet on mobile, dialog on desktop) built by
`buildCompareRows()`; highlights the best value per row.
