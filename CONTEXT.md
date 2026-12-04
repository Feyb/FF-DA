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

## Trade Suggestions

**Consensus Trade Value**
The cross-positional value scale used by Trade Suggestions (`TradeValueService`).
Every source is rescaled so its #1 asset = 10000; `dynastyValue` blends
FantasyCalc 35 %, KTC 35 %, Flock 15 %, FantasyPros 15 % (renormalised over the
sources present), `redraftValue` is FantasyCalc's redraft value. Draft picks get
FantasyCalc pick values (Early/Mid/Late for next season from the original owner's
standing). Not the same as `baseValue` (ConsensusAggregatorService z-scores within
position and has no picks).

**Team score**
What "improving" a team means for a trade. Contend: lineup score on
`redraftValue` (best starters in the league's slots + 0.15 × top-N bench, N = flex
slots). Rebuild: Σ `dynastyValue` × age factor over all players and picks.
Gain = relative change of the team score.

**Consolidation premium**
Fairness adjustment that makes one great asset worth more than several good
ones: `10000 × (Σ (v/10000)^1.5)^(1/1.5)` per side (2 × 5000 ≈ 7937). A trade is
fair when the adjusted sides are within ±10 %.
