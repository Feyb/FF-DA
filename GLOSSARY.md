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
`fpAdp`, `fc`, `ffc`, `sleeperAdp`. Each is fetched by an adapter under `core/adapters/`.
Callers ask `PlayerNormalizationService` for a subset via the `sources` input.

**LeagueFormat**
The facts that decide which list of each source is loaded:
`{ isSuperflex, mode, receptionPoints }`. Mode is the **Draft mode**; reception points
choose the redraft ADP list (Standard, Half-PPR, PPR).

**Draft mode**
What a draft is about: `startup` (dynasty values), `rookie` (rookies only) or `redraft`
(one season). Follows the opened draft; the user can change it per draft.

**PlayerNormalizationService**
The single module that owns the pipeline external sources →
`DraftPlayerRow[]`. Callers pass a `LeagueFormat`, a season, and the
`RankingSource`s they care about; they never see adapter Maps.

**FP Rank**
A player's place in the FantasyPros expert ranking for the draft mode and format. It can differ
from the order of the average expert ranks, because FantasyPros places a player lower when only a
few experts ranked him. Code names: `fpAdpRank`, `fpAdp` (kept because saved sorts use them).
_Avoid_: FP ADP in the UI

**Expert spread**
How far the experts' ranks for one player lie apart (standard deviation). Not the same as
**Divergence**, which compares the sources.

## AI Assistant terms

**BYOK (bring your own key)**
The user supplies their own Anthropic API key in AI settings. It is stored only in
this browser (`ffda.ai.settings` in localStorage) and sent only to
`api.anthropic.com`; FF-DA has no backend. See `docs/adr/0002-ai-byok-browser-direct.md`.

**Draft context**
The compact JSON snapshot of the live draft sent with every AI request
(`AiDraftContext`, built by `buildDraftContext()` in `core/services/ai/ai-context.util.ts`):
league settings, pick state, my roster, positional needs, the top recommended
players with their Draft score, explanation signals and rule-based explanation, and the
**Likely picks** by draft slot. Rebuilt on
every send; null fields dropped, numbers rounded to 2 decimals.

**Player reference**
How the AI must mention a player: `[[Display Name|playerId]]`, using a Sleeper player
id from the Draft context. `parsePlayerRefs()` renders known ids as player chips and
flags unknown ids ("Not in FF-DA data — verify").

## Mock draft terms

**Mock draft**
A fully client-side practice draft on `/mock-draft` against CPU opponents.
Owned by `MockDraftStore`; never writes to Sleeper.

**CPU drafter**
A simulated opponent in a mock draft. Draws from the chances of the **Likely picks** for his team, after
the **Safety rule**, with a seeded RNG.

**Safety rule**
Gives CPU drafters in startup and redraft mocks a full lineup and few spare quarterbacks and tight ends.
Not part of the chances that are shown. Code: `applySafetyRule()`.

**Mock league**
The league whose settings a mock draft uses. Starts as the selected league and can differ from it.

**Draft situation**
Order, traded picks and keepers that a mock draft takes over from a league, and the team the user
drafts for. Without one, slot N belongs to team N. `describeMockDraft()` turns it into the same kind
of draft object that Sleeper delivers.

**League's draft**
The unfinished Sleeper draft of the **Mock league** that fits the chosen draft mode. Gives the
**Draft situation**. Code: `LeagueDraftLoader`.

**Free mock**
A mock draft without a **Draft situation**.

**Rookie class**
The players of one NFL draft year.

**Prospect**
A player of the next **Rookie class** whom Sleeper does not list yet. Exists only in mock drafts and
has a temporary ID.
_Avoid_: devy player, college player

**League mate**
A **Manager** of the **Mock league** other than the user. In a mock draft a CPU drafter can stand for
one and take their **Draft habits** (REQ-LM).

**Market key / market rank**
The order of the players in a mock draft: **Sleeper ADP**, then the mode-specific `marketKey()`: rookie → Flock rookie rank,
redraft → redraft ADP, then redraft value rank, startup → FantasyPros dynasty rank, each with
fallbacks. The market rank is the player's 1-based place in that order. CPU drafters go by the
**Expected pick** instead.

## Draft history terms

**Manager**
A Sleeper user who owns a team in the draft.
_Avoid_: opponent, owner

**Draft history**
A manager's finished drafts from all his leagues, without auctions and kept players. Code:
`DraftHistoryStore`, one `HistoryDraft` per draft with the picks of everybody in it.

**Draft weight**
How much an earlier draft counts for a manager's habits: recent drafts, drafts of the same kind and
drafts in the user's own league count more (`draftWeight()`).

**Draft habit**
Something a manager does clearly more or less often than the other managers in the same drafts
(`compareWithOthers()`, REQ-MP-02). The board, the **Manager profile** and the reasons of the
**Likely picks** take it from the same module.
_Avoid_: tendency, pattern

**Manager profile**
The view of a manager's draft habits, most drafted players and positions by round.

**Position lean**
How much more or less often than others a manager takes a position in one part of the draft, as a
logarithm (`PositionLean.lean`). Every difference counts, also one too small for a **Draft habit**.

**Likely pick**
A player with the chance that a manager takes him with a certain pick, after the picks before it.
Code: `predictPicks()`.

**Habit factor**
How much more or less likely a manager's habits make one player with one pick, from 0.67 to 1.5.
Code: `oddsHabitFactors()`. Not used in the survival odds while the backtest shows no clear gain.

## Draft ranking terms

**Draft score**
BaseValue × roster need × (1 + **Waiting bonus**). Orders players inside a **Ranking tier**.
Code names: `weightedCompositeScore`, WCS.
_Avoid_: composite score in the UI

**Waiting bonus**
Up to 15 % for a position that is expected to be weaker at the user's next pick: half the
relative loss in value.
_Avoid_: tier cliff, value over next pick, run bonus

**Ranking tier**
The overall tier that orders the draft ranking before any score: Flock tiers in startup and
rookie drafts, tiers calculated from redraft values in redraft, or the user's own tiers.

**Expected pick**
The pick number at which a player is usually drafted: **Sleeper ADP**, else another ADP list, or his
place in the ranking when no usable list exists.

**Survival odds**
The chance that an available player is still there at the user's next pick. Each pick before it takes
one player, more likely one whose **Expected pick** is near or past.
Code: `survivalOdds()`, `pAvailAtNext`.

**Sleeper ADP**
Average pick of a player in Sleeper drafts of the same kind and season (`SleeperAdpService`,
`sleeperAdp`). Not to be confused with `adpRank`, the average Flock rank, or `adpMean`, the FFC list.

**BaseValue**
Consensus 0–100 player value from `ConsensusAggregatorService`, on one
cross-positional scale (overall rank → `exp(-(rank − 1)/100)`, FantasyCalc value /
max; best player in the pool = 100). The basis of the Draft score.

**Draft ranking utils**
The pure functions behind the ranking, shared by `DraftStore` and `MockDraftStore`:
`draft-score.util.ts` (`prepareBoard`, `scoreBoard`, `sortByRanking`) and
`wcs-pipeline.util.ts` (consensus inputs, roster needs). `draft-scores.ts` runs them for the picks of a
draft and adds the simulated odds.

**Divergence**
How much the rankers disagree about a player, measured within the position. Shown as information,
never part of the score.

**ADP delta**
How much later (+) or earlier (−) a player is drafted than the experts rank him. Positive = value,
negative = reach.

**Reach / value**
Taken much earlier, or later, than expected. The yardstick differs: the experts in **ADP delta**, the
consensus rank in **Pick delta**, and the Sleeper ADP of that season in the **Manager profile**.

**Value gap**
Difference between a player's KTC tier and Flock tier. 0 = the two agree.

**Combined tier**
KTC tier plus Flock tier, lower = better. An older sort option, not the **Ranking tier**.

**Board tier**
The tier heading a player stands under in the player list. The first undrafted player is always in
tier 1 and headings never go back up.

**Position run**
More of the latest picks than usual went to one position.

**Roster need**
How weak a position is on the user's team compared with the league, or how many starting spots are
open. See `docs/adr/0008-rosters-are-judged-against-the-league.md`.

## Player information terms

Shown on cards and in explanations; none of them changes the **Draft score**.

**Efficiency score**
How well a player used his chances last season compared with his position. Shown as a letter grade.

**Scheme fit**
How well a player's style suits the tendencies of his team's offense, from −1 to +1.

**Rookie score**
Outlook of a young player from draft capital, college production and athletic testing.

**Dominator rating**
Share of the college team's offense that a player accounted for.

**Breakout age**
Age in the first college season with a Dominator rating of 20 %. Earlier is better.

**Relative Athletic Score (RAS)**
Athletic testing at the NFL combine on a scale from 0 to 10.

**Team grade**
End-of-mock grade. The same **Draft grade** as in the Draft report (`gradeDraftReport()`).

**Lineup solver**
`solveLineup()`: the one exact algorithm that picks the best starting lineup for given slots.

## Trade Suggestions

**Consensus Trade Value**
The cross-positional value scale used by Trade Suggestions (`TradeValueService`).
Every source is rescaled so its #1 asset = 10000; `dynastyValue` blends
FantasyCalc 35 %, KTC 35 %, Flock 15 %, FantasyPros 15 % (renormalised over the
sources present), `redraftValue` is FantasyCalc's redraft value. Draft picks get
FantasyCalc pick values (Early/Mid/Late for next season from the original owner's
standing). Not the same as `baseValue` (ConsensusAggregatorService: 0–100
draft-pool scale, mode-weighted, no picks).

**Team score**
What "improving" a team means for a trade. Contend: lineup score on
`redraftValue` (best starters in the league's slots + 0.15 × top-N bench, N = flex
slots). Rebuild: Σ `dynastyValue` × age factor over all players and picks.
Gain = relative change of the team score.

**Contend / Rebuild**
The goal of a team in a trade. Contend = win this season, Rebuild = build long-term value.

**Fairness**
Difference between the two sides of a trade after the **Consolidation premium**. Positive = the user
receives more.

**Consolidation premium**
Fairness adjustment that makes one great asset worth more than several good
ones: `10000 × (Σ (v/10000)^1.5)^(1/1.5)` per side (2 × 5000 ≈ 7937). A trade is
fair when the adjusted sides are within ±10 %.

**Manual Trade Calculator**
The "Calculator" view of the Trades page (`features/trades/trade-calculator`): the user
builds any trade with one partner (≤ 6 assets per side) and sees value, fairness verdict,
team-score change, reasons and a Balance hint live. All formulas come from
`trade-engine.util.ts` / `trade-reason.util.ts`; league data from `TradesStore.calcContext`.
See REQ-TC-\*.

**Trade verdict**
Label from the signed fairness: |fairness| ≤ 10 % "Fair", ≤ 20 % "Slightly favours X",
else "Favours X" (`tradeVerdict`).

**Hypothetical asset**
A player on neither calculator roster, added via the "Any player" switch. Treated as owned
by the side that sends it before the trade.

**Balance candidate**
One asset from the roster of the side receiving more value that, added alone to what it
sends, brings the trade into the fair band (`findBalanceCandidates`, cheapest first, max 3).

**Calc selection**
The shareable calculator state `<partnerRosterId>~<giveIds>~<getIds>` stored in the `?calc=`
query param and per league in localStorage.

**Expected points**
The points an average player would score with the same chances, in the league's scoring.
_Avoid_: using it for a **Weekly projection**, which looks ahead

**Points difference**
Real minus expected points per game.

**Buy low / Sell high**
A player whose points difference over the last 4 weeks is at most -3, or at least +3. A hint
(`TradeHint`), never part of a value. See REQ-BS-\*.

**Draft report**
Full-screen, lazy-loaded MatDialog opened from the Draft page that grades every
team in the selected Sleeper draft. Pure logic lives in
`features/draft/draft-report/draft-grade.util.ts`.

**Lineup strength**
Sum of consensus BaseValue of a team's projected starters, filling the league's
`roster_positions` with the **Lineup solver**;
K/DEF/IDP slots are ignored and empty slots count 0.

**Draft grade**
Letter grade (A+ … F) from the league-standardised overall score
`0.6 × z(lineup strength) + 0.4 × z(total drafted value)`.

**Pick delta**
`pick_no − consensus rank` of a drafted player within the draft's player pool
(rookies only for rookie drafts). Positive = value pick, negative = reach.
Compared relative to the pick number.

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

**Start/Sit plan**
Output of the Start/Sit optimizer (`StartSitPlan` in `core/utils/start-sit.util.ts`) for one
week: the current lineup (slot-aligned `roster.starters`), the optimal lineup, both projected
totals and flagged starters. The swap list shown to the user is the **Lineup suggestion** list,
not the plan's own `swaps`. Starters who stay keep their slot. See REQ-SS-\* in `REQUIREMENTS.md`.

**Order change**
Two starters trading slots without changing who starts (`LineupOrderChange`), proposed only when
the later kickoff in the wider slot allows a clearly better late replacement. See REQ-SS-08.

**Lineup suggestion**
"Start X over Y" from `LineupSuggestionService.buildSuggestions()`: same position only, a
healthy non-bye bench player out-projecting the starter by ≥ 2 pts (`MIN_PROJECTION_GAIN`), or
the best healthy replacement for an out / bye starter. One bench player per slot.

**Weekly projection**
A player's Sleeper projected points for one week (`SleeperService.getWeeklyProjections`), calculated
with the league's own scoring settings (`projectedPoints()`). One fetch
feeds both the lineup suggestions and the Start/Sit plan. When unavailable the plan falls back
to redraft consensus value (`StartSitScoreSource` = `"consensus"`).

**Unavailable player**
Injury designation Out / O / IR / PUP / Sus / NA / Doubtful / D / COV
(`isUnavailableInjuryStatus` in `start-sit.util.ts`) — never suggested, scores 0 in the plan.

**Optimizable slot**
A starter slot the optimizer fills: QB, RB, WR, TE, FLEX, SUPER_FLEX, REC_FLEX, WRRB_FLEX.
K/DEF/IDP slots are shown but never re-assigned.

## Matchup Preview terms

**Matchup entry**
One roster's row from Sleeper `/league/{id}/matchups/{week}` (`SleeperMatchupEntry`): `matchup_id`
(shared by the two opponents; null = no game), `starters`, `players_points`, team `points`.

**Matchup phase**
`pre` (no game played: projections only), `live` (current week with points on the board: actual +
remaining projection) or `final` (past week / post-season: actual only). See REQ-MU-05.

**Remaining projection**
Projected points of starters who (as far as the public API tells) have not played yet in a live
week — starters with 0 actual points. Only these add variance to the win probability.

**Win probability (matchup)**
Normal approximation P(win) = Φ(Δmean / sqrt(sdA² + sdB²)), team SD from per-position
coefficients of variation (`POSITION_CV` in `core/utils/matchup.util.ts`). See REQ-MU-06.

**Edge (matchup)**
Expected-points difference (mine − theirs) per lineup slot or per position group (QB/RB/WR/TE/FLEX
by slot); |diff| ≤ 0.05 is "even".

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

## Waiver Wire terms

**Free agent**
A QB/RB/WR/TE in the Sleeper catalog with an NFL team who is on no roster
(`players`, `reserve` or `taxi`) in the selected league.

**Waiver value**
Consensus BaseValue (0-100) of a player for the league's value mode: dynasty
(dynasty leagues: KTC + Flock + FantasyCalc dynasty) or redraft (redraft and keeper
leagues: the value of the redraft board, REQ-SRC-10).

**Waiver score**
Waiver value + trending boost (Sleeper 24 h trending adds) + need boost (the
user's weakest starter able to fill the position is below the need threshold).

**Drop suggestion**
The user's lowest-value bench QB/RB/WR/TE whose removal keeps every filled
starter slot filled, or "open roster spot" when below capacity.

**FAAB bid**
Suggested blind bid = tier % of remaining FAAB budget (`waivers.util.ts`
`FAAB_BID_TIERS`); only for leagues with `settings.waiver_type === 2`.

## Keeper Value Calculator terms

**Keeper cost**
The draft round a kept player occupies (`resolveKeeperCost()` in
`features/team-view/team-view-keepers/keeper-value.util.ts`): manual override, else the round
he was drafted in the **Cost draft** minus "rounds earlier per year kept", else the
"undrafted round" (default last round). See REQ-KP-04.

**Cost draft**
The completed Sleeper draft whose rounds set keeper costs: the league's own completed draft,
else last season's via `previous_league_id`.

**Pick value**
Expected consensus BaseValue at a mid-round pick of a round: the N-th best value of the player
pool, N = (round − 1) × teams + ceil(teams / 2) (`midRoundPickNumber`, `pickValueAt`).

**Keeper surplus**
Player BaseValue − Pick value of his Keeper cost. The best N with surplus > 0 are the
**recommended keepers** (`selectBestKeepers`).

## My Rankings terms

**Ranking board**
The user's own ordered player list for one draft mode × format (e.g. `startup-sf`),
with tier breaks, notes and avoid flags (`MyRankingBoard`, `features/my-rankings/`).
Stored per board in localStorage; exported/imported as JSON.

**Tier break**
A divider that starts a new tier at a board position (`tierBreaks` = entry indices).
Tiers are numbered automatically. Moving a player never changes another player's tier.

**My Rank**
A player's 1-based position on the user's ranking board. On the Draft page (toggle on)
it is blended into BaseValue with the **My Rank weight** (0–100 %).

**Avoid flag**
A per-player mark on a ranking board. On the Draft page it lowers the Draft score (× 0.85), moves
the player behind others in recommendations and shows an "Avoid" badge.
