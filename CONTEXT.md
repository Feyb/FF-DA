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

## Mock draft terms

**Mock draft**
A fully client-side practice draft on `/mock-draft` against CPU opponents.
Owned by `MockDraftStore`; never writes to Sleeper.

**CPU drafter**
A simulated opponent in a mock draft. Picks via `chooseCpuPick()`: samples the
top-N available players by market rank, weighted by ADP proximity × roster need,
using a seeded RNG.

**Market key / market rank**
The mode-specific ordering used as ADP in a mock draft (`marketKey()`):
rookie → Flock rookie rank, redraft → FFC `adpMean`, startup → FantasyPros
dynasty ADP, each with fallbacks. The market rank is the player's 1-based
position in the mock pool and replaces `adpMean` for that draft.

**WCS pipeline utils**
The pure WCS building blocks in `features/draft/utils/wcs-pipeline.util.ts`
(`buildConsensusInputs`, `buildTierCliffInfo`, `computeNeedMultipliers`,
`combineWcs`, …) shared by `DraftStore` and `MockDraftStore`.

**Team grade**
End-of-mock grade: a team's summed BaseValue divided by the league average,
mapped to a letter (`gradeTeams()`).
