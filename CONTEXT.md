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

## Waiver Wire terms

**Free agent**
A QB/RB/WR/TE in the Sleeper catalog with an NFL team who is on no roster
(`players`, `reserve` or `taxi`) in the selected league.

**Waiver value**
Consensus BaseValue (0-100) of a player for the league's value mode: dynasty
(keeper/dynasty leagues: KTC + Flock + FantasyCalc dynasty) or redraft
(FantasyCalc redraft + FFC ADP).

**Waiver score**
Waiver value + trending boost (Sleeper 24 h trending adds) + need boost (the
user's weakest starter able to fill the position is below the need threshold).

**Drop suggestion**
The user's lowest-value bench QB/RB/WR/TE whose removal keeps every filled
starter slot filled, or "open roster spot" when below capacity.

**FAAB bid**
Suggested blind bid = tier % of remaining FAAB budget (`waivers.util.ts`
`FAAB_BID_TIERS`); only for leagues with `settings.waiver_type === 2`.
