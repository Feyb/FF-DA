# Requirements

Requirement ids referenced from code and tests (`REQ-<AREA>-<NN>`). Domain terms are
defined in [`CONTEXT.md`](CONTEXT.md); architecture decisions live in [`docs/adr/`](docs/adr/).

## AI Assistant

On-demand AI features on the Draft page, powered by Anthropic Claude and called directly from
the browser with the user's own API key ([ADR 0002](docs/adr/0002-ai-byok-browser-direct.md)).
The rule-based explanations (`generateExplanation`, `PickExplanationComponent`) are unchanged and
keep working without a key.

### Client & settings

- **REQ-AI-01** — BYOK: the Anthropic API key is supplied by the user, stored only in this browser
  (`localStorage` key `ffda.ai.settings`, together with the model) and sent only to
  `api.anthropic.com`. There is no backend or proxy.
- **REQ-AI-02** — `AnthropicClientService` creates the SDK client lazily from
  `AiSettingsStore.apiKey()` (`dangerouslyAllowBrowser: true`) and recreates it when the key
  changes. It exposes one method, `stream(request, signal)`, yielding `text`, `done` (with usage)
  and `error` events.
- **REQ-AI-03** — SDK errors map to `AiError` kinds with a short user-facing message:
  `invalid_key` (401), `permission` (403), `rate_limit` (429), `overloaded` (529/503), `network`,
  `aborted`, `unknown`.
- **REQ-AI-04** — No retries, except one automatic retry after 2 s for `overloaded`.
- **REQ-AI-05** — Model choice: `claude-haiku-5-5` (default, "Haiku 5.5 — fast & cheap (default)")
  or `claude-sonnet-5-5` ("Sonnet 5.5 — smarter, ~20× cost"). AI counts as configured when the key
  starts with `sk-ant-`.
- **REQ-AI-06** — The AI settings dialog offers: password key field with show/hide toggle, model
  select, **Test key** (1-token `"ping"` request, shows ✓ or the `AiError` message), **Forget key**
  (removes the key, keeps the model), the storage notice with a link to
  `https://console.anthropic.com/settings/keys`, and the usage section (REQ-AI-22).
- **REQ-AI-07** — The settings dialog is reachable from the AI panel header (gear), the "Set up AI"
  card and the app sidebar ("AI settings").

### Draft context & prompts

- **REQ-AI-08** — Every request carries a freshly built Draft context (compact JSON, no
  pretty-print): league settings (half-PPR, 6-pt pass TD, superflex flag, roster positions, draft
  type and mode), pick state, my roster, positional needs, and the top 30 undrafted players with
  WCS, tier, survival odds, ADP, injury, rule explanation and explanation signals. Order: the Best
  Available recommendations first, then all other undrafted players by WCS (desc); UI position
  filters are ignored, rookies-only is respected (`rankAiCandidates`).
- **REQ-AI-09** — For "Why this pick?" the focus player is appended to `available` if it is not in
  the top 30.
- **REQ-AI-10** — Numbers are rounded to 2 decimals and null/undefined fields are dropped.
- **REQ-AI-11** — The system prompt (English, cached with `cache_control: ephemeral`) restricts the
  model to facts in the Draft context, requires every player mention as a Player reference
  `[[Display Name|playerId]]`, and asks for 3–5 direct sentences without headings and at most one
  short list, explaining value vs. need vs. survival odds vs. tier cliff.
- **REQ-AI-12** — Message layout: previous turns as plain text; the newest user turn is
  `<draft_context>…</draft_context>` followed by the question. `max_tokens` is 450 for "Why this
  pick?" and 800 for chat; `temperature` is not set.

### Hallucination guard

- **REQ-AI-13** — Player references whose id is in the request's Draft context (roster +
  available) render as a player chip (name + position) that opens the player detail drawer.
- **REQ-AI-14** — Player references with an unknown id render as the plain name with a ⚠ icon and
  the tooltip "Not in FF-DA data — verify". Bare names without `[[…]]` stay plain text (no fuzzy
  matching).
- **REQ-AI-15** — While streaming, an unclosed `[[` at the end of the text is held back until it
  closes or the stream ends.

### Draft chat & "Why this pick?"

- **REQ-AI-16** — Desktop (≥ 960 px): a collapsible "AI Assistant" section in the draft sidebar.
  Mobile (< 960 px): a small sparkle FAB on the Draft page opens the panel in a bottom sheet
  (max height 80 vh).
- **REQ-AI-17** — The panel shows streaming messages, a typing indicator, a **Stop** button while
  streaming, an error row with **Retry**, a header with settings gear and **Clear**, a textarea
  (Enter sends, Shift+Enter newline) and three suggestion chips when empty: "Who should I take
  next?", "What's my biggest roster need?", "Any fallers worth grabbing?".
- **REQ-AI-18** — History sent to the API is capped at the last 6 turns (user + assistant text
  only); the Draft context is only on the newest user turn. Only one request may be in flight;
  sending while streaming is disabled.
- **REQ-AI-19** — The conversation is in memory only and resets when the selected draft changes.
- **REQ-AI-20** — A "Why this pick?" button (sparkle icon) next to the rule-based explanation in the
  Best Available card opens the panel (sheet on mobile) and asks: `Why is [[{name}|{id}]]
recommended at pick {current}? Compare briefly with the best alternative.`

### Without a key

- **REQ-AI-21** — All AI buttons and the FAB are hidden while AI is not configured. Instead the
  sidebar section (desktop) and the bottom of the Best Available card (mobile) show a dismissible
  "Set up AI" card; dismissal is persisted (`ffda.ai.setupDismissed`).

### Cost visibility

- **REQ-AI-22** — Usage is tracked per request from the final `usage` (input, output, cache read,
  cache write tokens) and priced with `AI_PRICING` (USD per 1M tokens; Haiku 5.5: 0.10 / 0.50 /
  0.01 / 0.125, Sonnet 5.5: 2.00 / 10.00 / 0.10 / 2.50). The settings dialog shows **This session**
  (in memory) and **All time** (persisted `ffda.ai.usage`, with Reset): requests, input/output
  tokens and estimated cost formatted `$0.0000`.

### Out of scope (v1)

Draft recap/grade, trade-reason AI, other providers (OpenAI/Ollama), auto-explain on the user's
turn, web search/news, non-English responses, a backend proxy.

## WCS scoring (WCS)

The Weighted Composite Score ranks Best Available on the Draft and Mock Draft pages.
Consensus value is the anchor; every other signal only nudges it.

| ID         | Requirement                                                                                                                                                                                                                                                                                                                                                                                                               |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| REQ-WCS-01 | `WCS = BaseValue × ContextMod × NeedMult × Bracket`, `Bracket = clamp(1 + cliff + valueDelta + runHeat + vnp, bracketMin, bracketMax)`.                                                                                                                                                                                                                                                                                   |
| REQ-WCS-02 | BaseValue (`ConsensusAggregatorService`) is on ONE cross-positional scale: overall ranks map to value via `exp(-(rank − 1) / k)` (k = 100; Flock rookie ranks k = 25), value sources (FantasyCalc) via `value / source max`. Trimmed (min/max dropped at ≥ 4 sources), weight-renormalised mean; rescaled so the pool's best player = 100 (ratio-preserving, no min-max shift). Ranks are never z-scored within position. |
| REQ-WCS-03 | Divergence is still the sd of within-(source, position) z-scores (σ units) for the ranker-split explanation.                                                                                                                                                                                                                                                                                                              |
| REQ-WCS-04 | Per-mode limits (`WCS_LIMITS` in `mode-weights.ts`): startup — NeedMult [0.85, 1.15], cliff ≤ 0.15, \|vnp\| ≤ 0.15, Bracket [0.85, 1.25], EffMult ±8 %; rookie — NeedMult [0.9, 1.1], cliff ≤ 0.15, \|vnp\| ≤ 0.15, Bracket [0.85, 1.25], EffMult ±15 %; redraft — NeedMult [0.8, 1.3], cliff ≤ 0.2, \|vnp\| ≤ 0.2, Bracket [0.85, 1.3], EffMult ±15 %.                                                                   |
| REQ-WCS-05 | Guardrail (unit test): an elite RB (overall #2) always outscores a mid-tier TE (overall ~#110) in every mode, even with need, cliff, run, VNP and survival signals all at their extremes in the TE's favour.                                                                                                                                                                                                              |

## Draft board tiers (BT)

Tier headers on the Draft page player list.

| ID        | Requirement                                                                                                                                                                                                                            |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| REQ-BT-01 | Board tiers are computed from the score the list is sorted by: WCS for the WCS sort, consensus BaseValue for rank sorts (Sleeper, KTC, Flock, FP ADP). One scale for every position.                                                   |
| REQ-BT-02 | The pool is the active board: selected positions, rookies only in rookie drafts, undrafted. Search and "Needs only" are view filters and do not renumber tiers.                                                                        |
| REQ-BT-03 | Overall tiers are Jenks breaks over the top 150 scored players (~1 tier per 8 players, 3–15 tiers). Walking the list in display order a tier never goes back up, and tiers are renumbered so the first undrafted row is always Tier 1. |
| REQ-BT-04 | Positional tiers are Jenks breaks per position over the same score (~1 per 5 players, 2–8 tiers) and show in the Pos column as e.g. "WR T1".                                                                                           |
| REQ-BT-05 | The last available player of a positional tier is marked ("!" + caution colour, tooltip "positional tier drop after this pick").                                                                                                       |
| REQ-BT-06 | ADP-delta and value-gap sorts show no board tiers; the Comb. Tier / Comb. Pos. Tier sorts keep their source tiers. Drafted rows keep their source tier. Logic lives in pure, unit-tested `board-tier.util.ts`.                         |

## Smart roster needs (SN2)

League-relative needs, replacing slot counting once a roster is full.

| ID         | Requirement                                                                                                                                                                                                                                                                      |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| REQ-SN2-01 | Position strength = Σ BaseValue of a roster's top N players at the position, N = fixed starter slots + flex share (FLEX / WRRB_FLEX: +1 RB and +1 WR; REC_FLEX: +1 WR; SUPER_FLEX: +1 QB) + 1 backup. Default lineup QB, 2 RB, 2 WR, TE, FLEX when roster positions are unknown. |
| REQ-SN2-02 | Dynasty modes (startup, rookie) discount age: from QB 33 / RB 27 / WR 29 / TE 30 a player loses 15 % per year, floor 50 %. Redraft has no age discount.                                                                                                                          |
| REQ-SN2-03 | Every league roster (Sleeper roster players + its picks in this draft) is ranked per position; rank 1 = strongest, ties share the better rank. A position is a need when its rank is in the bottom half of the league.                                                           |
| REQ-SN2-04 | Smart needs are active in rookie drafts, and in startup/redraft once all of the user's QB/RB/WR/TE/FLEX/SUPER_FLEX starter slots are filled. They need the user's roster id and ≥ 2 league rosters; otherwise the slot logic (REQ-PN) is used.                                   |
| REQ-SN2-05 | Smart NeedMultiplier need term = α × needBoost − β × surplus × 0.5, with needBoost = max(0, rankFraction − 0.5) × 2 and surplus = max(0, 0.5 − rankFraction) × 2 (rankFraction 0 = league best, 1 = league worst); stack and bye terms and the per-mode clamp are unchanged.     |
| REQ-SN2-06 | The Roster Needs card shows, weakest first: position, a strength bar, league rank ("8th/12", "11th → 8th/12" when this draft's picks moved it) and a "Need" tag for bottom-half positions.                                                                                       |
| REQ-SN2-07 | "Needs only" keeps bottom-half positions; if none, the single weakest position.                                                                                                                                                                                                  |
| REQ-SN2-08 | Best Available orders positions weakest-first in smart mode.                                                                                                                                                                                                                     |
| REQ-SN2-09 | The AI draft context gets `positionRanks` (pos, rank, teams, isNeed) while smart needs are active. Logic lives in pure, unit-tested `roster-strength.util.ts`.                                                                                                                   |

## Mock Draft Simulator (MD)

Route `/mock-draft` (nav entry "Mock"). Fully client-side practice draft against CPU
opponents; nothing is written to Sleeper.

| ID        | Requirement                                                                                                                                                                                                                                                                                                    |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| REQ-MD-01 | A lazy-loaded route `/mock-draft` and a "Mock" nav entry with its own nav icon (draft clock).                                                                                                                                                                                                                  |
| REQ-MD-02 | Setup form: teams (8–14), user draft slot (1..teams or Random), rounds (1–40), format (1QB / Superflex), draft mode (`DraftMode`: startup / rookie / redraft), CPU speed.                                                                                                                                      |
| REQ-MD-03 | Defaults come from the selected Sleeper league (teams = `total_rosters` clamped to 8–14, rounds = roster size, Superflex if the league has `SUPER_FLEX`); otherwise 12 teams, 15 rounds, 1QB, startup, random slot.                                                                                            |
| REQ-MD-04 | Startup and redraft use snake order; rookie drafts use linear order.                                                                                                                                                                                                                                           |
| REQ-MD-05 | The last-used settings are persisted via `StorageService` (`draftAssistant.mockDraft.settings`) and restored (clamped) on load; saved settings win over league defaults.                                                                                                                                       |
| REQ-MD-06 | The player pool is built by `PlayerNormalizationService` for the chosen `LeagueFormat` (rookie mode → rookie variants and rookies only), ordered by the mode's **market key**; each row's `adpMean` is replaced by its 1-based **market rank** in the pool so CPU picks and survival math share one ADP scale. |
| REQ-MD-07 | Player rows are cached per format/rookie combination for the page lifetime, so restarting does not refetch.                                                                                                                                                                                                    |
| REQ-MD-08 | On the user's turn, players are scored with the same WCS pipeline as the Draft page (consensus BaseValue, pAvailAtNext, tier cliff, NeedMultiplier, RunHeat, ContextMod, VNP) via the shared `wcs-pipeline.util` functions.                                                                                    |
| REQ-MD-09 | pAvailAtNext / VNP in the mock use the user's _following_ pick when they are on the clock.                                                                                                                                                                                                                     |
| REQ-MD-10 | The user's roster needs use the league's starter slots when the league format matches the mock format, else a default template (QB, 2 RB, 3 WR, TE, 2 FLEX [+ SUPER_FLEX]).                                                                                                                                    |
| REQ-MD-11 | CPU picks sample from the top 10 available players by market rank, weighted by ADP proximity (players at/past their market rank weight 1, later ones decay as Normal with `SurvivalService.estimateSigma`).                                                                                                    |
| REQ-MD-12 | CPU weights are multiplied by a roster-need factor: boost empty starter slots, mildly boost open FLEX/SUPER_FLEX, strongly avoid surplus QBs in 1QB and surplus TEs, and force remaining starters once picks left ≤ unfilled starter slots.                                                                    |
| REQ-MD-13 | CPU randomness is seedable: each pick uses `createRng(mixSeed(seed, pickNo))`, so a seed fully reproduces a draft (also after undo).                                                                                                                                                                           |
| REQ-MD-14 | On the user's turn the page shows the top-5 WCS recommendations with explanations (`PickExplanationComponent`) and a searchable, position-filterable list of available players; clicking Draft makes the pick.                                                                                                 |
| REQ-MD-15 | CPU picks animate with a selectable speed: Instant (synchronous), Fast (120 ms), Normal (600 ms). The speed can be changed during the draft.                                                                                                                                                                   |
| REQ-MD-16 | Undo removes the user's last pick and all CPU picks after it, returning the user to the clock.                                                                                                                                                                                                                 |
| REQ-MD-17 | A board grid (rounds × teams) shows every pick, coloured by position, with the user's column highlighted.                                                                                                                                                                                                      |
| REQ-MD-18 | Restart returns to the setup form; the draft ends when all `teams × rounds` picks are made or the pool is exhausted.                                                                                                                                                                                           |
| REQ-MD-19 | End screen: the user's roster by position, all teams' roster grid, and a grade per team = sum of drafted BaseValue vs. league average (A+ ≥ 1.12, A ≥ 1.06, B+ ≥ 1.02, B ≥ 0.98, C+ ≥ 0.94, C ≥ 0.88, else D).                                                                                                 |

## Trade Suggestions (`/trades`)

| ID        | Requirement                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------- | -------------------------------------------------------------------------- |
| REQ-TR-01 | Lazy route `trades` → `TradesComponent`; `NAV_LINKS` entry "Trades" (after Team) with the `trade` nav icon.                                                                                                                                                                                                                                                                                                                                                                          |
| REQ-TR-02 | Consensus Trade Value (`TradeValueService`): each source rescaled so its #1 asset = 10000. `dynastyValue` = weighted mean FC 0.35 / KTC 0.35 / Flock 0.15 / FantasyPros 0.15, weights renormalised over present sources; no source → not tradeable. Flock and FantasyPros ranks become values via the FantasyCalc rank→value curve of the same format. `redraftValue` = FC redraft value (fallback `dynastyValue`). Format-aware (1QB vs Superflex).                                 |
| REQ-TR-03 | Draft picks (FantasyCalc values only): ownership = own picks + Sleeper league `traded_picks`; 3 seasons (current season while its draft is pending, else next season onward); rounds from `settings.draft_rounds` (default 4). First season: Early/Mid/Late from the original owner's standing (bottom third Early, top third Late); later seasons: generic round value; rounds FC doesn't ship → not tradeable. Picks have `redraftValue = 0`.                                      |
| REQ-TR-04 | League type from `settings.type` (0 redraft, 1 keeper, 2 dynasty). Redraft: fairness on `redraftValue`, no picks, no toggle, everyone Contend. Dynasty/keeper: fairness on `dynastyValue`.                                                                                                                                                                                                                                                                                           |
| REQ-TR-05 | User Contend/Rebuild toggle, default from standings (top half Contend), persisted per league via `StorageService`. Partner direction inferred from standings (top half Contend). Standings = Contend lineup score rank.                                                                                                                                                                                                                                                              |
| REQ-TR-06 | Team score: Contend = lineup score on `redraftValue` (slots QB/RB/WR/TE/FLEX/SUPER_FLEX/REC_FLEX/WRRB_FLEX, most restrictive first, + 0.15 × top-N bench, N = flex-type slots). Rebuild = Σ `dynastyValue` × age factor (RB ≤24 1.15, 25–26 1.0, ≥27 0.7; WR/TE ≤25 1.15, 26–28 1.0, ≥29 0.75; QB ≤27 1.1, 28–32 1.0, ≥33 0.75; picks 1.1). Gain = (after − before) / before.                                                                                                        |
| REQ-TR-07 | Fairness: consolidation premium `10000 × (Σ (v/10000)^1.5)^(1/1.5)` per side; fair if `                                                                                                                                                                                                                                                                                                                                                                                              | adjGet − adjGive | / max ≤ 10 %`; signed `fairnessPct` shown (positive = user receives more). |
| REQ-TR-08 | Generation in a Web Worker (`trade-engine.worker.ts`) with progress: every partner, 1-for-1 … 3-for-3 from each side's top 15 assets; roster limit (active roster = `roster_positions.length`, IR/taxi and picks excluded; reject if above max and above current); hard filters fair + user gain > 0 + partner gain > 0; score = 0.7 × user gain + 0.3 × partner gain; drop a trade when a strict-subset trade scores ≥ 95 % of it; top 5 per partner, top 25 overall ("All teams"). |
| REQ-TR-09 | 1–3 reasons per trade in priority: your slot upgrade, partner need, consolidation/depth, direction fit (rebuild: younger / adds a 1st; contend: lineup gain).                                                                                                                                                                                                                                                                                                                        |
| REQ-TR-10 | UI: league name, Contend/Rebuild toggle, partner filter (All teams + each owner), trade-deadline banner when the deadline week has passed, progress bar, trade cards (partner, You give / You get, fairness chip, both gains with arrows, reasons), empty state "No fair trades improve both teams right now." No untouchable locks or manual trade builder in v1.                                                                                                                   |

## Manual Trade Calculator (TC)

| ID        | Requirement                                                                                                                                                                                                                                                                                                                                                                        |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| REQ-TC-01 | Second view on the Trades page: segmented control "Suggestions" \| "Calculator" (no new route or nav entry). The calculator is a separate lazy chunk (`@defer`). A URL with `?calc=` opens the Calculator view; switching to Suggestions removes the param.                                                                                                                        |
| REQ-TC-02 | Two sides: "You give" (the user's roster) and "<partner> gives"; the partner is picked from every other league roster (default: first alphabetically). Changing the partner clears the partner side.                                                                                                                                                                               |
| REQ-TC-03 | Assets are added per side via a search/autocomplete over that side's roster players + owned future picks (pick ownership from `buildOwnedPicks`, values from `TradeValueService`), best value first, max 8 matches; removed with ×. Max 6 assets per side (`CALC_MAX_ASSETS`).                                                                                                     |
| REQ-TC-04 | "Any player (hypothetical)" switch per side: the search covers every valued player on neither of the two rosters (min. 2 characters). Hypothetical assets carry an "Any" badge and count as owned by the sending side before the trade (team scores, roster limit).                                                                                                                |
| REQ-TC-05 | Results update live and reuse the trade-engine utils: raw value sum and consolidation-adjusted value per side (fairness key per REQ-TR-04), signed fairness % (positive = user receives more) and a verdict: \|fairness\| ≤ 10 % "Fair", ≤ 20 % "Slightly favours X", else "Favours X" (`tradeVerdict`).                                                                           |
| REQ-TC-06 | Team-score change (REQ-TR-06) for both sides: the user's direction from the shared Contend/Rebuild toggle (REQ-TR-05), the partner's inferred from standings; redraft leagues always Contend. Reasons from `buildTradeReasons` (REQ-TR-09). Roster-limit warning per side using `respectsRosterLimit` (REQ-TR-08 rule).                                                            |
| REQ-TC-07 | "Balance it" (only when not Fair): up to 3 assets from the roster of the side receiving more value (not already in the trade) that, added alone to what that side sends, bring the trade into the ±10 % band — cheapest first (`findBalanceCandidates`); clicking one adds it. If that side already has 6 assets or no single asset works, a notice says so.                       |
| REQ-TC-08 | Share/persist: the trade is encoded as `?calc=<partnerRosterId>~<giveIds,…>~<getIds,…>` (`encodeCalcSelection`; replaceUrl) with a "Copy link" button; the last state is saved per league (`draftAssistant.tradeCalc.<leagueId>` via `StorageService`). On load the URL wins over the saved state; unknown ids, ids over the cap and the user's own roster as partner are dropped. |

## Draft Report & Grades (DG)

| ID        | Requirement                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| REQ-DG-01 | The Draft page shows a "Draft report" button next to the Draft Board header. It is disabled until the selected Sleeper draft has at least one full round of picks (`picks ≥ settings.teams`), and rendered as a filled (prominent) button once the draft status is `complete` (outlined otherwise).                                                                                                                                            |
| REQ-DG-02 | The report is a full-screen Zard dialog (100vw × 100dvh) declared in the Draft page template, so it reads the same component-provided `DraftStore` and updates live while the draft runs. The report component is loaded lazily via `@defer (when draftReportOpen())`. Teams come from `slot_to_roster_id` / pick `roster_id` (fallback: `draft_slot`), names from `rosterDisplayNames`.                                                       |
| REQ-DG-03 | Total value per team = sum of the consensus BaseValue (0–100, `DraftStore.baseValueByPlayer`, same mode-weighted consensus that feeds WCS) of all drafted QB/RB/WR/TE players. WCS itself is not used because it is user-specific (need multiplier, next-pick survival).                                                                                                                                                                       |
| REQ-DG-04 | Lineup strength = sum of BaseValue of projected starters, greedily filling `league.roster_positions`: fixed QB/RB/WR/TE slots first, then REC_FLEX → WRRB_FLEX → FLEX → SUPER_FLEX with the best remaining eligible player. K/DEF/IDP/BN/IR/TAXI are ignored; empty slots count 0. When no league matching the draft's `league_id` is selected (Direct URL), a default lineup QB, RB, RB, WR, WR, TE, FLEX is used and labelled in the header. |
| REQ-DG-05 | Positional balance shows starters filled vs needed per slot type; short slots are highlighted.                                                                                                                                                                                                                                                                                                                                                 |
| REQ-DG-06 | Overall score = 0.6 × z(lineup strength) + 0.4 × z(total value), population z-scores across the league's teams (z = 0 when all teams are equal). Teams are sorted by score (desc); the user's team (`userRosterId`) is highlighted.                                                                                                                                                                                                            |
| REQ-DG-07 | Letter grade from the overall score re-standardised across the league: A+ ≥ 1.5, A ≥ 1.0, A- ≥ 0.7, B+ ≥ 0.4, B ≥ 0.1, B- ≥ −0.2, C+ ≥ −0.5, C ≥ −0.8, C- ≥ −1.1, D ≥ −1.5, F below.                                                                                                                                                                                                                                                           |
| REQ-DG-08 | Best value pick = drafted player with the largest positive pick delta (`pick_no − consensus rank`); biggest reach = most negative. Consensus rank = rank by BaseValue within the draft's pool (rookies only for rookie drafts). Keeper picks are never value/reach. Ties go to the earlier pick.                                                                                                                                               |
| REQ-DG-09 | Rule-based one-line summary per team: "Strong {pos} room" for the best needed position group with position-value z ≥ 0.75; "no starting {pos}" for an unfilled fixed starter slot, else "thin at {pos}" for the weakest group with z ≤ −0.75; "best value: {name} at {round.pick}". Fallback "Balanced draft".                                                                                                                                 |
| REQ-DG-10 | All scoring is in pure, unit-tested functions (`draft-grade.util.ts`, `draft-report-input.util.ts`); the report ships in its own lazy chunk and does not increase the initial bundle.                                                                                                                                                                                                                                                          |
| REQ-DG-11 | Rookie drafts (`isSleeperRookieDraft`) are graded with their own model (`rookie-grade.util.ts`) instead of the starting-lineup model, because the picks join full dynasty rosters.                                                                                                                                                                                                                                                             |
| REQ-DG-12 | Rookie score = 0.5 × z(value for slot) + 0.5 × z(need fit), re-standardised for the letter grade with the REQ-DG-07 cutoffs. Without league rosters (Direct URL) the score is z(value for slot) alone and the dialog says so.                                                                                                                                                                                                                  |
| REQ-DG-13 | Value for slot = Σ over non-keeper picks of (player BaseValue − the N-th best BaseValue of the rookie pool, N = pick number; clamped to the last pool value).                                                                                                                                                                                                                                                                                  |
| REQ-DG-14 | Need fit = Σ per position of (strength after − strength before) × weight; weight 1 for positions that were a need before the draft (bottom half of the league, REQ-SN2-03), 0.25 otherwise. Strength follows REQ-SN2-01/02 with the age discount on.                                                                                                                                                                                           |
| REQ-DG-15 | "Before" rosters are the league rosters with every player picked in this draft removed (Sleeper rosters already contain the rookies once the draft completes); "after" adds each team's picks back by roster id.                                                                                                                                                                                                                               |
| REQ-DG-16 | Each rookie team card shows slot value, need fit, league rank per position before → after (improved = green, still a need = red), the picks made, best value / biggest reach, and a summary: biggest need improved, remaining weakest need, best value.                                                                                                                                                                                        |

## Player Comparison (PC)

- **REQ-PC-01** Player cards on the Players page and the Draft page player list show a
  Compare toggle that adds/removes the player from the Compare selection.
- **REQ-PC-02** The Compare selection lives in the root-provided `CompareStore`, survives
  navigation between Players and Draft, and is persisted to localStorage
  (`draftAssistant.compareSelection`) via `StorageService`. Before the Compare view opens,
  selected snapshots are refreshed with the current page's data (non-null values win).
- **REQ-PC-03** At most 4 players can be selected. Selecting a 5th drops the oldest
  selection and shows a toast (Zard Sonner) naming the removed player.
- **REQ-PC-04** A floating "Compare (n)" bar (with "Clear") appears at the bottom of the
  Players and Draft pages when ≥ 2 players are selected. "Clear" empties the selection.
- **REQ-PC-05** The Compare view is lazy-loaded and opens as a bottom sheet on mobile
  (≤ 767px) and as a dialog on desktop. Players can be removed individually from the view.
- **REQ-PC-06** Rows: position, team, age, bye week, injury (always shown), plus every
  available source value/rank (KTC, FantasyCalc, Flock, Sleeper, consensus), tiers,
  ADP (FantasyPros, FFC), WCS, efficiency, rookie/college metrics, Sleeper 24h trending
  adds and FantasyCalc 30-day trend. Rows without data for any selected player are hidden.
- **REQ-PC-07** The best value per row is highlighted (ties all highlighted; no highlight
  when fewer than two values exist, all values are equal, or the row has no direction such
  as team/bye/injury). Lower is better for ranks, tiers, ADP, age and breakout age.
- **REQ-PC-08** On narrow screens the table scrolls horizontally with sticky row labels
  and a sticky player header row.

## Start/Sit lineup optimizer (SS)

Team View, below the lineup suggestions. Pure logic in `core/utils/start-sit.util.ts`;
orchestration in `LineupSuggestionService` (`buildSuggestions()` + `buildStartSitPlan()`) and
`TeamViewStore`. Suggestions and optimizer share one projection fetch and one set of
availability rules.

| ID        | Requirement                                                                                                                                                                                                                                                                                                                                                                             |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| REQ-SS-01 | Team View shows a compact Start/Sit card for the selected roster during the regular season: optimal lineup vs the user's actual Sleeper starters (`roster.starters`).                                                                                                                                                                                                                   |
| REQ-SS-02 | Weekly score = Sleeper weekly projections (`SleeperService.getWeeklyProjections`, `api.sleeper.app/v1/projections/nfl/regular/{season}/{week}`) read from `pts_ppr` / `pts_half_ppr` / `pts_std` matching the league's `rec` scoring — the same numbers the lineup suggestions use. Errors yield no projections.                                                                        |
| REQ-SS-03 | Players on a confirmed bye (fresh nflverse schedule) or with an unavailable injury status (Out / O / IR / PUP / Sus / NA / Doubtful / D / COV) score 0 and are flagged; they are never suggested. Players without a projection score 0.                                                                                                                                                 |
| REQ-SS-04 | Optimal lineup fills `league.roster_positions` starter slots (QB/RB/WR/TE/FLEX/SUPER_FLEX/REC_FLEX/WRRB_FLEX), most restrictive first; flex slots are solved exactly. Ties prefer current starters. K/DEF/IDP slots are shown, keep their current player, and are excluded from totals. IR and taxi players are never candidates.                                                       |
| REQ-SS-05 | Output: current vs optimal projected total, gain, bye/injury flags for current starters, and a slot-by-slot current/optimal table. The only swap list is the lineup suggestions ("Start X over Y": same position, ≥ 2 pt projected edge, or a healthy replacement for an out / bye starter); when the optimal lineup gains points but no single swap clears the edge, the card says so. |
| REQ-SS-06 | When projections are unavailable, the optimizer falls back to redraft consensus value (FantasyCalc redraft value, 1QB/SF by league format) and labels the unit "value"; suggestions then only replace out / bye starters (by KTC value).                                                                                                                                                |
| REQ-SS-07 | Week selector (1–18) defaults to the current regular-season week from `SleeperService.getNflState()`. Changing week recomputes matchups, suggestions and the plan; stale responses are discarded.                                                                                                                                                                                       |

## Player Alerts (AL)

News-style feed derived from Sleeper public data (no news API). Code:
`core/utils/player-alerts.util.ts` (pure logic), `core/state/player-alerts.store.ts`,
`features/home/player-alerts-card/`.

| ID    | Requirement                                                                                                                                                                                                                                                 |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AL-01 | On app load and whenever the selected league or user changes, take a **Roster Snapshot** (injury status, team, depth chart order) of the user's rostered players and persist it per league via `StorageService` (`draftAssistant.playerAlerts.<leagueId>`). |
| AL-02 | The first check for a league only stores a baseline and creates no alerts; the card explains this in its empty state ("Watching your roster since …").                                                                                                      |
| AL-03 | Injury status changes of rostered players create an alert (`Healthy` stands for no status).                                                                                                                                                                 |
| AL-04 | Team changes of rostered players create an alert (`FA` stands for no team).                                                                                                                                                                                 |
| AL-05 | Depth chart order changes of rostered players create an alert, only when both the old and the new order are known (avoids off-season noise when Sleeper clears depth charts).                                                                               |
| AL-06 | Players newly added to the roster have no baseline and produce no diff alerts until the next check.                                                                                                                                                         |
| AL-07 | Sleeper trending adds/drops (24 h, top 50 of each list) create alerts for the user's players (adds and drops) and for unrostered, active players with an NFL team at a **Position of Need** (adds only).                                                    |
| AL-08 | Position of Need: QB/RB/WR/TE with fewer rostered players than twice their dedicated starting slots (`SUPER_FLEX` counts as a QB slot; FLEX slots are ignored); if none qualifies, the single position with the lowest depth ratio.                         |
| AL-09 | A trending alert for the same player and direction is not repeated within 24 h.                                                                                                                                                                             |
| AL-10 | Sleeper is checked at most once every 30 minutes per league (the players catalog is ~5 MB); between checks the stored feed is shown. Trending-list failures are ignored; other failures show an error state.                                                |
| AL-11 | Alerts are kept 14 days (max 200 per league), newest first.                                                                                                                                                                                                 |
| AL-12 | Home shows an "Alerts" card for the selected league: latest 10, "Show all" expands; each alert shows player, position/team, type icon, old → new, time detected; unread alerts are highlighted.                                                             |
| AL-13 | "Mark all as read" clears the unread state (persisted).                                                                                                                                                                                                     |
| AL-14 | The Home nav item (sidebar and bottom nav) shows an unread-count badge (99+ cap).                                                                                                                                                                           |
| AL-15 | No push or browser notifications. Alerts require a Sleeper user (username login); with a league ID only, the card asks the user to load leagues by username.                                                                                                |

## Waiver Wire suggestions (WW)

Feature code: `apps/draft-assistant/frontend/src/app/features/waivers/` (pure logic in `waivers.util.ts`).

| ID        | Requirement                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| REQ-WW-01 | A lazy-loaded route `/waivers` with a "Waivers" nav entry (own nav icon) lists suggestions for the league selected in Home; without a league it shows a "No league selected" hint.                                                                                                                                                                                                                                                                                                      |
| REQ-WW-02 | **Free agents** = Sleeper catalog players at QB/RB/WR/TE, active, with an NFL team, not on any roster (`players`, `reserve`, `taxi`) of the selected league. The top 50 after filters are shown.                                                                                                                                                                                                                                                                                        |
| REQ-WW-03 | **Waiver value** is a consensus BaseValue (0-100, `ConsensusAggregatorService`). League `settings.type` 1 (keeper) / 2 (dynasty) → dynasty mode: KTC rank + Flock average rank + FantasyCalc dynasty value (weights 1/1/1). Otherwise redraft mode: FantasyCalc redraft value + FFC ADP (weights 1/1). Players no source ranks get value 0.                                                                                                                                             |
| REQ-WW-04 | **Waiver score** = 1.0 × value + trending boost + need boost. Trending boost = 15 × ln(1+adds)/ln(1+maxAdds) using Sleeper `/players/nfl/trending/add` (24 h, top 100); 0 when not trending. Need boost = 10 × clamp((50 − weakest eligible starter value)/50, 0, 1) for the candidate's position, where the user's lineup is the greedy best fill of `league.roster_positions` (QB, RB, WR, TE, FLEX, WRRB_FLEX, REC_FLEX, SUPER_FLEX; empty slot = 0). Ties: higher value, then name. |
| REQ-WW-05 | **Drop suggestion**: when the active roster (excluding IR/taxi) is at capacity (`roster_positions` minus IR/TAXI), suggest the lowest-value bench QB/RB/WR/TE whose removal leaves every filled starter slot filled; K/DEF/IDP are never suggested. Below capacity → "open roster spot". Each add shows net value gain = add value − drop value.                                                                                                                                        |
| REQ-WW-06 | Without a roster owned by the signed-in user, need boost, drop and bid hints are off and a notice is shown.                                                                                                                                                                                                                                                                                                                                                                             |
| REQ-WW-07 | **FAAB**: if `league.settings.waiver_type === 2`, budget = `settings.waiver_budget`, remaining = budget − `roster.settings.waiver_budget_used`; suggested bid = floor(remaining × pct), min $1 while budget remains, max remaining. Tier table by score: ≥80 → 30 % (Priority add), ≥60 → 15 % (Strong add), ≥40 → 5 % (Depth add), else 1 % (Speculative). Otherwise show waiver priority (`roster.settings.waiver_position`).                                                         |
| REQ-WW-08 | Filters: position chips (at least one stays selected), rookies only, hide injured (any Sleeper injury designation). Filters persist in localStorage (`draftAssistant.waiverFilters`). Each row shows injury badge, rookie badge, team, age, bye week (FFC; "—" if unknown), trending adds and score breakdown.                                                                                                                                                                          |
| REQ-WW-09 | Trending and FantasyCalc dynasty fetch failures degrade silently (no boost / fewer sources); Sleeper roster or catalog failure shows the error state with retry.                                                                                                                                                                                                                                                                                                                        |

## News feed (NEWS)

ESPN news and Sleeper trending for the players and teams the user follows. All calls run
browser-direct (no key, no CI step). Code: `core/adapters/espn/` (ESPN JSON), `core/utils/news.util.ts`
(pure logic), `core/state/news-follow.store.ts`, `core/state/news.store.ts`, `features/news/`,
`shared/components/news-card/`, `shared/components/player-news/`.

| ID          | Requirement                                                                                                                                                                                                                                                                                                                                                                                     |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| REQ-NEWS-01 | A lazy-loaded route `/news` with a "News" main nav entry (own animated nav icon). The nav item shows an unread badge (99+ cap) for followed articles newer than the last visit; leaving the page marks everything seen.                                                                                                                                                                         |
| REQ-NEWS-02 | **Sources**: ESPN `site.api.espn.com/apis/site/v2/sports/football/nfl` — `/news?limit=50` (general), `/news?team={espnTeamId}` (per followed team), `/news?athlete={espnId}` (per followed player), `/scoreboard` (game day). Sleeper `/players/nfl/trending/{add,drop}?limit=25`. No other sources.                                                                                            |
| REQ-NEWS-03 | **Mapping**: ESPN article `categories` → Sleeper ids via the catalog's `espn_id` (athletes) and the static `SLEEPER_TO_ESPN_TEAM_ID` table (`core/constants/espn-teams.ts`, Sleeper `WAS` = ESPN 28/`WSH`). Articles fetched through a player/team feed are also tagged with that player/team. Unmapped categories are ignored.                                                                 |
| REQ-NEWS-04 | **Following** = (rostered players − switched-off players) ∪ starred players, plus starred NFL teams. Rostered = the user's roster (`owner_id`) in every Sleeper league of the current season (`/state/nfl` season), deduplicated with the list of leagues per player.                                                                                                                           |
| REQ-NEWS-05 | Storage keys: `draftAssistant.news.excluded` (switched-off rostered ids), `draftAssistant.news.follows` (`{ players, teams }` starred), `draftAssistant.news.cache` (articles, last refresh times, last seen).                                                                                                                                                                                  |
| REQ-NEWS-06 | **Refresh**: game day = a scoreboard event is scheduled today in US Eastern time or any game is live (`state === "in"`), re-checked every 30 min. Game day: general + team feeds every 5 min, player feeds at most every 30 min. Other days: one refresh when the last is ≥ 24 h old. Only while the tab is visible (1-min tick + `visibilitychange`).                                          |
| REQ-NEWS-07 | The first fetch waits until the user's rosters are loaded. When the followed set changes (switch, star, team), feeds are refreshed after 1.5 s. Manual refresh is always available. ESPN requests run with at most 4 in flight; players without `espn_id` are skipped.                                                                                                                          |
| REQ-NEWS-08 | Cache: articles deduplicated by id (tags merged), last 7 days, newest first, max 300. A failed refresh keeps the cache and shows a message; the error state only shows when nothing is cached.                                                                                                                                                                                                  |
| REQ-NEWS-09 | News page: **My feed / All** scope, **All / Players / Teams** filter, "Following" sheet button with counts, "Game day · live" indicator, last-updated time. Cards show image, headline (opens ESPN in a new tab), description, relative time, player/team chips (followed ones in violet, first); new-since-last-visit dot.                                                                     |
| REQ-NEWS-10 | **Trending** (Sleeper, 24 h): adds and drops, followed players first (starred), then the overall top 10.                                                                                                                                                                                                                                                                                        |
| REQ-NEWS-11 | **Following sheet** (bottom on mobile, right on desktop): summary "N players · N leagues · N teams"; per league "Exclude all / Include all"; rostered players grouped by position with league badge ("N leagues" + tooltip) and a switch; player search to follow others; starred chips; 32-team toggle grid.                                                                                   |
| REQ-NEWS-12 | **Player cards** everywhere show a 📰 button with the number of articles in the last 48 h (violet when > 0 or followed). It opens the player news sheet: follow switch, roster leagues, the player's articles (fetched on open via `?athlete=`), or a notice when the player has no ESPN id. The existing ★ (draft bookmark) is unchanged.                                                      |
| REQ-NEWS-13 | **AI summary** ("Summarize my news", BYOK, `AnthropicClientService`, usage recorded in `AiUsageStore`): context = up to 60 newest followed articles (7 days) + mentioned followed players with their leagues + followed teams; output per player, team news, then ≤ 5 "Action items". Player refs render as chips that open the player news sheet. Without a key a "Set up AI" button is shown. |

## Keeper Value Calculator (KP)

"Keepers" tab of the Team View. Pure logic in
`features/team-view/team-view-keepers/keeper-value.util.ts`; orchestration in `KeepersStore`
(same folder). Client-side only (Sleeper public API + existing value adapters).

| ID        | Requirement                                                                                                                                                                                                                                                                                                                                                                                                    |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| REQ-KP-01 | Only for keeper leagues (Sleeper `league.settings.type === 1`): the Team View shows a **Roster / Keepers** toggle next to the roster picker; other league types never see it. The Keepers panel is a lazy `@defer` chunk loaded when the tab is opened (no new nav entry, no initial-bundle growth).                                                                                                           |
| REQ-KP-02 | Keepers per team (N) = user value, else `league.settings.max_keepers` (> 0), else 3; clamped 1–20. Sleeper exposes no per-position keeper limit, so none is applied.                                                                                                                                                                                                                                           |
| REQ-KP-03 | **Cost draft** = the league's own most recent completed draft (keepers for next season after this season's draft); if none, the completed draft of `league.previous_league_id` (renewed league before its draft; the league is re-read when a persisted league object lacks the field). None found → every player is undrafted.                                                                                |
| REQ-KP-04 | **Keeper cost** (round): manual override → round drafted in the cost draft − "rounds earlier per year kept" (default 0) → "undrafted round" (default last round) for waiver/FA pickups. Clamped to 1…rounds; rounds = cost draft `settings.rounds`, else non-IR/TAXI roster slots, else 15.                                                                                                                    |
| REQ-KP-05 | Rule settings (keepers per team, rounds earlier, undrafted round) in a collapsible panel and a per-player cost-round override in the table; persisted per league via `StorageService` (`draftAssistant.keepers.<leagueId>`). "Reset" restores defaults and clears overrides.                                                                                                                                   |
| REQ-KP-06 | **Player value** = consensus BaseValue (0–100) of the waiver pipeline (REQ-WW-03; keeper leagues → dynasty mode: KTC + Flock + FantasyCalc dynasty, 1QB/Superflex by `roster_positions`). **Pick value** = value of the N-th best player of the consensus pool (consensus order as ADP proxy), N = (round − 1) × teams + ceil(teams / 2); past the pool → last value. **Surplus** = player value − pick value. |
| REQ-KP-07 | **Recommended keepers** = the N players with the highest surplus, only surplus > 0 (ties: higher value, then name). Total surplus = Σ surplus of the recommended set.                                                                                                                                                                                                                                          |
| REQ-KP-08 | "My team" view: the roster selected in the Team View (players ∪ IR ∪ taxi, QB/RB/WR/TE only — K/DEF have no consensus value), sorted by surplus, columns player/team, position, cost round (editable, with its source), value, pick value, surplus, and a "Keep" badge.                                                                                                                                        |
| REQ-KP-09 | "League" view: every team's recommended keepers with cost round and surplus, teams ordered by total surplus, the selected roster highlighted — shows which players likely leave the draft pool.                                                                                                                                                                                                                |
