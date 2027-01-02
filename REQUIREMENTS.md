# Requirements

Requirement ids (`REQ-<AREA>-<NN>`) are used in test names, not in code. Domain terms are
defined in [`GLOSSARY.md`](GLOSSARY.md); architecture decisions live in [`docs/adr/`](docs/adr/).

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
  draft score, ranking tier, survival odds, ADP, injury, rule explanation and explanation signals,
  in the order of the ranking (REQ-BA-09); UI position filters are ignored, rookies-only is
  respected.
- **REQ-AI-09** — For "Why this pick?" the focus player is appended to `available` if it is not in
  the top 30.
- **REQ-AI-10** — Numbers are rounded to 2 decimals and null/undefined fields are dropped.
- **REQ-AI-11** — The system prompt (English, cached with `cache_control: ephemeral`) restricts the
  model to facts in the Draft context, requires every player mention as a Player reference
  `[[Display Name|playerId]]`, and asks for 3–5 direct sentences without headings and at most one
  short list. It explains that the tier comes first and that need and the cost of waiting decide
  inside a tier.
- **REQ-AI-12** — Message layout: previous turns as plain text; the newest user turn is
  `<draft_context>…</draft_context>` followed by the question. `max_tokens` is 450 for "Why this
  pick?" and 800 for chat; `temperature` is not set.

- **REQ-AI-23** — The Draft context holds the likely picks (REQ-LP-06) in compact form: pick number,
  draft slot, number of finished drafts, and the 5 players with id, name, position and chance.
  Managers are named only by their draft slot. Names and user IDs of managers are not sent.
- **REQ-AI-24** — The system prompt explains what a chance means (REQ-LP-02), that a player's chances
  over all picks add up to the minimum chance that he is gone, and what 0 finished drafts means. "Will
  he still be there?" is answered from the likely picks, and from the survival odds for a player who
  is not among them.
- **REQ-AI-25** — A manager without history keeps his likely picks with 0 drafts. When there are no
  likely picks, the field is left out.

### Hallucination guard

- **REQ-AI-13** — Player references whose id is in the request's Draft context (roster,
  available and likely picks) render as a player chip (name + position) that opens the player detail drawer.
- **REQ-AI-14** — Player references with an unknown id render as the plain name with a ⚠ icon and
  the tooltip "Not in FF-DA data — verify". Bare names without `[[…]]` stay plain text (no fuzzy
  matching).
- **REQ-AI-15** — While streaming, an unclosed `[[` at the end of the text is held back until it
  closes or the stream ends.

### Draft chat & "Why this pick?"

- **REQ-AI-16** — Desktop (≥ 960 px): a collapsible "AI Assistant" section in the draft sidebar.
  Mobile (< 960 px): a small sparkle FAB on the Draft page opens it in the side panel
  (REQ-PS-01).
- **REQ-AI-17** — The panel shows streaming messages, a typing indicator, a **Stop** button while
  streaming, an error row with **Retry**, a header with settings gear and **Clear**, a textarea
  (Enter sends, Shift+Enter newline) and three suggestion chips when empty: "Who should I take
  next?", "What's my biggest roster need?", "Any fallers worth grabbing?".
- **REQ-AI-18** — History sent to the API is capped at the last 6 turns (user + assistant text
  only); the Draft context is only on the newest user turn. Only one request may be in flight;
  sending while streaming is disabled.
- **REQ-AI-19** — The conversation is in memory only and resets when the selected draft changes.
- **REQ-AI-20** — A "Why this pick?" button (sparkle icon) next to the rule-based explanation in the
  Best Available card opens the panel (side panel on mobile) and asks: `Why is [[{name}|{id}]]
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

## Draft pick order (PO)

| ID        | Requirement                                                                                                                                                                                                       |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| REQ-PO-01 | The order of a Sleeper draft follows its type: linear, snake, or snake with third-round reversal (`settings.reversal_round`). Logic lives in `pick-order.util.ts` and is shared by the pick grid and the ranking. |
| REQ-PO-02 | Traded picks belong to their new owner, on the grid and when the next pick is calculated.                                                                                                                         |
| REQ-PO-03 | The user's next pick is the first open pick after the current one. While the user is on the clock, that is the pick after this one.                                                                               |
| REQ-PO-04 | The pick on the clock is the first pick not made yet. Keepers entered in advance are skipped.                                                                                                                     |

## Player matching (MATCH)

| ID           | Requirement                                                                                                                                                                                                                                                     |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| REQ-MATCH-01 | `matchPlayers()` joins every ranking source to the Sleeper catalog: by Sleeper ID when the source has one (FantasyCalc, FantasyPros), otherwise by name. A FantasyPros player without an ID is matched by name. Flock IDs are not Sleeper IDs and are not used. |
| REQ-MATCH-02 | Names are compared without case, punctuation and suffixes (Jr., Sr., II, III, IV, V).                                                                                                                                                                           |
| REQ-MATCH-03 | Two players with the same name are told apart by position, then by team. When that is not enough, neither gets the values.                                                                                                                                      |
| REQ-MATCH-04 | Each source entry goes to one player at most.                                                                                                                                                                                                                   |

## Draft mode (DM)

| ID        | Requirement                                                                                                                                              |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| REQ-DM-01 | The mode follows the opened draft: a rookie draft is "rookie", another draft in a dynasty or keeper league is "startup", every other draft is "redraft". |
| REQ-DM-02 | A change of the mode loads the values and ADP that belong to it.                                                                                         |
| REQ-DM-03 | The user can change the mode. The choice is stored for that draft only (`draftAssistant.draftMode.<draftId>`).                                           |
| REQ-DM-04 | Superflex comes from the draft or the league (`SUPER_FLEX` slot or a second QB).                                                                         |

## Draft history (HIST)

What the managers of the opened draft did in their earlier drafts. Stored on the device, see
[`docs/adr/0011-draft-history-stays-in-the-browser.md`](docs/adr/0011-draft-history-stays-in-the-browser.md).

- **REQ-HIST-01** — Opening a draft loads the finished Sleeper drafts of all its managers, from all
  seasons and all their leagues. A draft shared by several managers is loaded once. Auction drafts
  and kept players are left out.
- **REQ-HIST-02** — Each draft has a kind (startup, rookie, redraft) and a quarterback format. A
  dynasty draft of fewer than 10 rounds is a rookie draft, even if Sleeper allowed veterans in it.
  Drafts of the user's league, also of its earlier seasons, get the kind that the opened draft gets
  from the league, so that they match it: startup in a dynasty or keeper league, unless only rookies
  were allowed, and redraft in a redraft league.
- **REQ-HIST-03** — The weight of a draft is halved for every 2 years of age and doubled for each of
  these: the same kind, the same quarterback format, the user's own league. Earlier seasons of that
  league count as the same league.
- **REQ-HIST-04** — The history loads in the background with at most 8 requests at a time. The board
  can be used meanwhile.
- **REQ-HIST-05** — A stored draft is never loaded again. The list of a manager's drafts is checked
  again after 24 hours.
- **REQ-HIST-06** — If something fails, a line under the board says so and offers "Try again". What
  did load is kept, and the next try asks only for the rest.
- **REQ-HIST-07** — "Delete draft history" removes all stored drafts. They load again when a draft is
  opened.

## Manager profile (MP)

What the draft history says about each manager. It is information only and never changes a score.

- **REQ-MP-01** — Under each manager's name the draft board shows up to 2 habits with the drafts
  behind them, such as "QB early (3 of 9)", and the number of finished drafts. It says "No draft history" for a manager without one.
  The lines appear when the history has loaded; the board can be used before.
- **REQ-MP-02** — A habit is shown when it appears in at least 3 drafts and is at least 1.5 times as
  frequent, or at most two thirds as frequent, as among the other managers. It always comes with the
  number of drafts that show it. Something left out counts only if the others would have done it at
  least 3 times with the same picks.
- **REQ-MP-03** — "The other managers" are those in the same drafts, so that the format of a league
  does not look like a habit. Each draft counts with its weight (REQ-HIST-03).
- **REQ-MP-04** — Habits are: a position early or late (its share of the picks in rounds
  1 to 3), rookies or veterans, a quarterback with a WR or TE of his NFL team, and up to 3
  favorite NFL teams. Rookie drafts do not count for rookies, stacks, reaches and value.
- **REQ-MP-05** — "Reaches" or "waits for value" compares the picks with the Sleeper ADP of that
  season and format. A pick counts from a distance of 25 % of the pick number on, or of the number of
  teams in round 1. This ADP loads when a profile opens. Without it the profile says so.
- **REQ-MP-06** — The profile lists up to 5 most drafted players, taken in at least 2 drafts, as "4 of
  9 drafts".
- **REQ-MP-07** — A tap on a manager opens the profile: in the side panel (REQ-PS-01). It counts his positions by round in drafts of the same kind as the opened one, or
  else in the kind he drafted most.

## Likely picks (LP)

Who the managers before the user's next turn will probably take. One module predicts
(`pick-prediction.util.ts`).

- **REQ-LP-01** — For one pick, the chances of all open players add up to 100 %. Taken players have
  none.
- **REQ-LP-02** — A chance is the probability that the manager takes the player with that pick, after
  the picks before it. It is not the chance that the player is gone.
- **REQ-LP-03** — Inputs without history are the distance between pick and ADP, the order of the
  players left and the manager's open starting spots. A player who fell far past his ADP is less
  likely. Players already on the manager's roster count.
- **REQ-LP-04** — Habits compare a manager with the others in the same drafts: how often he took a
  player, and how often a position in this part of the draft (rounds 1–3, 4–7, 8–11, later). Drafts
  count by their weight (REQ-HIST-03), and a few drafts change little.
- **REQ-LP-05** — Each likely pick has one reason, the first that applies: he took the player at least
  twice and more often than others; taking the position more often in this part of the draft is a habit of
  his by the rule and with the numbers of REQ-MP-02; an open starting spot; the ADP, or the ranking place when there is no ADP.
- **REQ-LP-06** — They cover the pick on the clock and all open picks before the user's next turn.
  The user's own pick is left out and not predicted. Without a next turn only the pick on the clock
  is shown.
- **REQ-LP-07** — A traded pick shows the likely picks of the manager who owns it now.
- **REQ-LP-08** — The "Likely Picks" card lists the managers. A tap shows the 5 most likely players
  with chance and reason, in falling order.
- **REQ-LP-09** — The likely picks update after each pick. When the open pick was made, the next manager is
  opened.
- **REQ-LP-10** — A manager without finished drafts is marked "No draft history" once the history has
  loaded. His likely picks come from ADP and open starting spots.

## Honest odds (HO)

When draft habits may change the odds that a player is still there at the user's next pick. Result of
the backtest: [`docs/adr/0012-habits-must-prove-themselves.md`](docs/adr/0012-habits-must-prove-themselves.md).

- **REQ-HO-01** — The weights of the prediction are learned from finished drafts and checked on newer
  drafts that were not used for learning. The recorded drafts in the repo are anonymous.
- **REQ-HO-02** — Habits count in the survival odds only if they predict better than ADP and need
  alone, beyond what chance explains. Otherwise their weight is 0, as it is now, and they stay
  visible as reasons of the likely picks.
- **REQ-HO-03** — A habit changes the odds of one pick by a factor between 0.67 and 1.5, and only for
  a manager with at least 2 drafts. This holds for the likely picks, too, but not for the opponents
  in a mock draft (REQ-LM-02).
- **REQ-HO-04** — The formula and the simulation use the same habit factors.
- **REQ-HO-05** — Habits reach the draft score only through the waiting bonus (at most 15 %). No
  player passes a player from a better tier.

## Draft sources (SRC)

| ID         | Requirement                                                                                                                                                                                                                                                                                                                                                                          |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| REQ-SRC-01 | Startup and rookie drafts use dynasty values (KTC, Flock, FantasyCalc dynasty, FantasyPros). Redraft uses FantasyCalc redraft values, redraft ADP for the scoring of the league (Standard, Half-PPR, PPR) and the FantasyPros redraft list (REQ-SRC-10). Dynasty rankings never count in redraft.                                                                                    |
| REQ-SRC-02 | In redraft, an ADP or FantasyPros place is worth the FantasyCalc value of the player at that place, so all sources share one scale.                                                                                                                                                                                                                                                  |
| REQ-SRC-03 | An ADP or FantasyPros list older than 365 days is ignored. When a sync fails, the last good list stays. An empty FantasyPros, FantasyCalc or FFC download counts as failed.                                                                                                                                                                                                          |
| REQ-SRC-04 | Without a usable ADP list the ranking order stands in for it, and the board says so. Players missing from a usable list are expected after its last player.                                                                                                                                                                                                                          |
| REQ-SRC-05 | The daily sync reads the FantasyPros expert rankings from the files of the DynastyProcess project, without an API key: dynasty 1QB, dynasty superflex, rookies and redraft. Only QB, RB, WR and TE are kept, in the order of FantasyPros and numbered without gaps. Startup uses the list of its quarterback format, a rookie draft the rookie list.                                 |
| REQ-SRC-06 | Without a FantasyPros list the other sources share its weight, and its rank is a dash.                                                                                                                                                                                                                                                                                               |
| REQ-SRC-07 | Startup and redraft take the expected pick from Sleeper ADP: dynasty or redraft, superflex or 1QB, and for 1QB the reception points (PPR from 0.75, Half-PPR from 0.25, else Standard). It comes before every other ADP list and never counts in the consensus value or the tiers. An ADP shown in a mock draft or sent to the AI is from the list that the odds use, or is missing. |
| REQ-SRC-08 | The live Sleeper list of the draft's season is used first, then the copy of the daily sync, then the other ADP list or the ranking order (REQ-SRC-04). A list with fewer than 24 players counts as missing.                                                                                                                                                                          |
| REQ-SRC-09 | Sleeper has no ADP for rookie drafts. They keep the ranking order, and the board says so.                                                                                                                                                                                                                                                                                            |
| REQ-SRC-10 | In a 1QB redraft, FantasyCalc, ADP and FantasyPros count one third each. In a superflex redraft, FantasyCalc and ADP count one half each: FantasyPros has only a 1QB redraft list, which puts quarterbacks far too low. Its FP Rank still shows. When a source is missing, the others share its weight.                                                                              |
| REQ-SRC-11 | Redraft values on Waivers, also for the suggested drop, follow the same rule as the redraft board. Trades and the Start/Sit fallback use FantasyCalc redraft values alone.                                                                                                                                                                                                           |
| REQ-SRC-12 | The place in the FantasyPros list is called FP Rank on every page. In a redraft league the Team page shows the redraft place, otherwise the dynasty place; its other values are the same in every league.                                                                                                                                                                            |
| REQ-SRC-13 | The player list of the draft can be sorted by FP Rank. A sort saved as "FP ADP" opens as FP Rank.                                                                                                                                                                                                                                                                                    |
| REQ-SRC-14 | The player details of the Draft and Team pages show FP Rank, the experts' best and worst rank, the spread and the date of the list. Without an entry they show dashes.                                                                                                                                                                                                               |
| REQ-SRC-15 | The link "Rankings by FantasyPros" stands in the draft's player list, in the player details and in a comparison that shows FP Rank.                                                                                                                                                                                                                                                  |
| REQ-SRC-16 | A player on injured reserve stays in every player list as long as he has an NFL team. Players whom Sleeper marks as inactive and without a team are left out.                                                                                                                                                                                                                        |
| REQ-SRC-17 | A player is a rookie when KTC says so. For a player whom KTC does not list, the rookie year of Sleeper decides: it must be the season of the league.                                                                                                                                                                                                                                 |

## NFL data (NFL)

| ID         | Requirement                                                                                                                                                                                 |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| REQ-NFL-01 | The nflverse files are matched to players by Sleeper ID. `rosters.json` (this season and the three before) translates the GSIS and PFR IDs; its script runs first. Names are not used.      |
| REQ-NFL-02 | Season stats, PFR stats, Next Gen Stats and weighted opportunity cover the latest finished regular season. A new season counts from February.                                               |
| REQ-NFL-03 | A missing file or an empty result keeps the last good data of that source and shows a warning in the sync summary.                                                                          |
| REQ-NFL-04 | The player drawer of the draft board shows the NFL draft year, round and pick, and the games played. The explanation names an early NFL draft round only in a player's first three seasons. |
| REQ-NFL-05 | Yards and targets per route run are not shown, because no free source has them.                                                                                                             |
| REQ-NFL-06 | The efficiency grade of quarterbacks uses EPA per dropback, completion % over expected and rushing EPA per game. EPA needs at least 100 dropbacks.                                          |
| REQ-NFL-07 | NFL data never changes the draft score (REQ-WCS-01). Each script is tested with real sample rows in `scripts/fixtures/nflverse`.                                                            |

## Draft score and ranking (WCS, WB, NEED, TF)

One ranking for the Draft page, Best Available, the AI assistant and mock drafts: tier first,
then draft score. See `docs/adr/0005-tier-first-market-only-draft-score.md`.

| ID          | Requirement                                                                                                                                                                                                                                                                                                                                                                     |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| REQ-WCS-01  | `Draft score = BaseValue × need × (1 + waiting bonus)`. Age, draft capital, efficiency, rookie score and scheme fit are not part of it, because market values already include them.                                                                                                                                                                                             |
| REQ-WCS-02  | BaseValue (`ConsensusAggregatorService`) is on ONE cross-positional scale: overall ranks map to value via `exp(-(rank − 1) / k)` (k = 100; Flock and FantasyPros rookie ranks k = 25), value sources via `value / source max`. Trimmed (min/max dropped at ≥ 4 sources), weight-renormalised mean; rescaled so the best player = 100. Ranks are never z-scored within position. |
| REQ-WCS-03  | Divergence is the sd of within-(source, position) z-scores. It is shown as information only.                                                                                                                                                                                                                                                                                    |
| REQ-WB-01   | `Waiting bonus = min(15 %, 0.5 × (value now − expected best at the position at the next pick) / value now)`, never negative. Without a later pick it is 0.                                                                                                                                                                                                                      |
| REQ-WB-02   | The odds of a player lasting follow a logistic spread of √ADP picks around his ADP, given that he is available now. Each opponent pick takes exactly one player. The formula and the Monte Carlo simulation use the same odds per pick.                                                                                                                                         |
| REQ-WB-03   | Drafted players, and players who are not in this draft, do not count in the scarcity calculation. Only the opponents' picks before the user's next pick count.                                                                                                                                                                                                                  |
| REQ-WB-04   | A position run (more picks than usual in the last 6) raises the odds of being taken by up to 50 %. It is not a bonus of its own.                                                                                                                                                                                                                                                |
| REQ-WB-05   | The odds are honest: on the recorded drafts, they come true as often as they say, within 7 points. Result: [ADR 0013](docs/adr/0013-survival-odds-fit-real-drafts.md).                                                                                                                                                                                                          |
| REQ-NEED-01 | Need counts open starting spots a position can fill, including FLEX, SUPER_FLEX, WRRB_FLEX and REC_FLEX. Extra players fill flex spots, a QB first in SUPER_FLEX.                                                                                                                                                                                                               |
| REQ-NEED-02 | Need falls only for players beyond the possible starters plus one backup. A third QB in superflex is not penalised while a starting spot is open to him.                                                                                                                                                                                                                        |
| REQ-NEED-03 | Need limits per mode (`NEED_LIMITS`): startup 0.85 to 1.15, rookie 0.9 to 1.1, redraft 0.8 to 1.3.                                                                                                                                                                                                                                                                              |
| REQ-TF-01   | Players are ordered by overall tier, then by draft score. No bonus lifts a player over a better tier.                                                                                                                                                                                                                                                                           |
| REQ-TF-02   | Startup uses Flock overall tiers, rookie drafts use Flock rookie tiers, and My Rankings tiers replace both when switched on.                                                                                                                                                                                                                                                    |
| REQ-TF-03   | Redraft tiers are Jenks breaks over the redraft values of all players. They are calculated once and do not shift during the draft.                                                                                                                                                                                                                                              |
| REQ-TF-04   | A player without a tier joins the tier with the closest average value.                                                                                                                                                                                                                                                                                                          |
| REQ-TF-05   | Headings of the ranking are these tiers, numbered from 1 for the best available player.                                                                                                                                                                                                                                                                                         |
| REQ-BA-09   | Best Available shows the best undrafted player per position in the order of the ranking. The AI assistant gets the top of the same list.                                                                                                                                                                                                                                        |
| REQ-EX-01   | "Falling" appears only when the current pick is at least 2 past the expected pick.                                                                                                                                                                                                                                                                                              |
| REQ-EX-02   | Explanations name reasons for the ranking first. Age, draft capital, efficiency, injuries, trends and ranker disagreement follow after "Info", because they do not change the score.                                                                                                                                                                                            |

## Draft board tiers (BT)

Tier headers on the Draft page player list.

| ID        | Requirement                                                                                                                                                                                                      |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| REQ-BT-01 | In the "Draft ranking" sort the headings are the ranking tiers (REQ-TF-05). In rank sorts (Sleeper, KTC, Flock, FP Rank) they are computed from the consensus BaseValue. One scale for every position.           |
| REQ-BT-02 | The pool is the active board: selected positions, rookies only in rookie drafts, undrafted. Search and "Needs only" are view filters and do not renumber tiers.                                                  |
| REQ-BT-03 | Computed tiers are Jenks breaks over the top 150 scored players (~1 tier per 8 players, 3–15 tiers). In every sort a tier never goes back up in display order, and the first undrafted row is always Tier 1.     |
| REQ-BT-04 | Positional tiers show in the Pos column as e.g. "WR T1". In the ranking they are the ranking tiers renumbered per position; for computed tiers they are Jenks breaks per position (~1 per 5 players, 2–8 tiers). |
| REQ-BT-05 | The last available player of a positional tier is marked ("!" + caution colour, tooltip "positional tier drop after this pick").                                                                                 |
| REQ-BT-06 | ADP-delta and value-gap sorts show no board tiers; the Comb. Tier / Comb. Pos. Tier sorts keep their source tiers. Drafted rows keep their source tier. Logic lives in pure, unit-tested `board-tier.util.ts`.   |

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

| ID        | Requirement                                                                                                                                                                                                                                                                                                                                                                                                               |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| REQ-MD-01 | A lazy-loaded route `/mock-draft` and a "Mock" nav entry with its own nav icon (draft clock).                                                                                                                                                                                                                                                                                                                             |
| REQ-MD-02 | Setup form: teams (8–14), user draft slot (1..teams or Random), rounds (1–40), format (1QB / Superflex), draft mode (`DraftMode`: startup / rookie / redraft), CPU speed.                                                                                                                                                                                                                                                 |
| REQ-MD-03 | Defaults come from the selected Sleeper league (teams = `total_rosters` clamped to 8–14, rounds = roster size, Superflex if the league has `SUPER_FLEX`); otherwise 12 teams, 15 rounds, 1QB, startup, random slot.                                                                                                                                                                                                       |
| REQ-MD-04 | Startup and redraft use snake order; rookie drafts use linear order.                                                                                                                                                                                                                                                                                                                                                      |
| REQ-MD-05 | The last-used settings are persisted via `StorageService` (`draftAssistant.mockDraft.settings`) and restored (clamped) on load; saved settings win over league defaults.                                                                                                                                                                                                                                                  |
| REQ-MD-06 | The player pool is built by `PlayerNormalizationService` for the chosen `LeagueFormat` with the same sources as a real draft (rookies only in rookie mode) and ordered by Sleeper ADP (REQ-SRC-07); players without one follow in the order of the mode's **market key**, which also orders rookie drafts. CPU drafters use the 1-based place in this order (**market rank**) as ADP. The rows themselves stay unchanged. |
| REQ-MD-07 | Player rows are cached per format/rookie combination for the page lifetime, so restarting does not refetch.                                                                                                                                                                                                                                                                                                               |
| REQ-MD-08 | On the user's turn, players are ranked by the same code as on the Draft page (`draft-score.util`, tiers, needs, position runs, My Rankings). The same board gives the same order (tested over whole startup, rookie and redraft drafts).                                                                                                                                                                                  |
| REQ-MD-09 | Survival odds and the waiting bonus use the user's _following_ pick when they are on the clock.                                                                                                                                                                                                                                                                                                                           |
| REQ-MD-10 | The user's roster needs use the league's starter slots when the league format matches the mock format, else a default template (QB, 2 RB, 3 WR, TE, 2 FLEX [+ SUPER_FLEX]).                                                                                                                                                                                                                                               |
| REQ-MD-11 | CPU picks sample from the top 10 available players by market rank, weighted by ADP proximity (players at/past their market rank weight 1, later ones decay as Normal with `estimateSigma`).                                                                                                                                                                                                                               |
| REQ-MD-12 | CPU weights are multiplied by a roster-need factor: boost empty starter slots, mildly boost open FLEX/SUPER_FLEX, strongly avoid surplus QBs in 1QB and surplus TEs, and force remaining starters once picks left ≤ unfilled starter slots.                                                                                                                                                                               |
| REQ-MD-13 | CPU randomness is seedable: each pick uses `createRng(mixSeed(seed, pickNo))`, so a seed fully reproduces a draft (also after undo, with the same draft history).                                                                                                                                                                                                                                                         |
| REQ-MD-14 | On the user's turn the page shows the top 5 players of the ranking with explanations (`PickExplanationComponent`) and a searchable, position-filterable list of available players; clicking Draft makes the pick.                                                                                                                                                                                                         |
| REQ-MD-15 | CPU picks animate with a selectable speed: Instant (synchronous), Fast (120 ms), Normal (600 ms). The speed can be changed during the draft.                                                                                                                                                                                                                                                                              |
| REQ-MD-16 | Undo removes the user's last pick and all CPU picks after it, returning the user to the clock.                                                                                                                                                                                                                                                                                                                            |
| REQ-MD-17 | A board grid (rounds × teams) shows every pick, coloured by position, with the user's column highlighted.                                                                                                                                                                                                                                                                                                                 |
| REQ-MD-18 | Restart returns to the setup form; the draft ends when all `teams × rounds` picks are made or the pool is exhausted.                                                                                                                                                                                                                                                                                                      |
| REQ-MD-19 | End screen: the user's roster by position, all teams' roster grid, and a grade per team from the same grading as the Draft report (REQ-DG-17), best team first.                                                                                                                                                                                                                                                           |

## Mock opponents like league mates (LM)

- **REQ-LM-01** — With a selected league, the setup of a mock draft has the switch "Draft like my
  league mates". It is on until the user turns it off, and the choice is saved with the other
  settings. Without a league the switch is absent. While it is off, nothing is loaded for it.
- **REQ-LM-02** — Each opponent stands for one manager of the league, in the order of their rosters,
  and has the manager's name. Opponents without a league mate left draft as in REQ-MD-11. An opponent
  whose league mate has a draft history picks by chances for all open players, from the calculation
  of the likely picks (REQ-LP-04) with weights of its own. The habits count in full there, from the
  first draft on and without the limit of REQ-HO-03, so that the league mate is recognisable.
- **REQ-LM-03** — The roster needs of REQ-MD-12 still apply. A player who fell far past his market
  rank is not avoided, because in a mock draft nothing is wrong with him.
- **REQ-LM-04** — With the switch off, the same seed gives the same draft as without this feature.
- **REQ-LM-05** — The mock draft never waits for the history. While it is loading, missing or failed,
  the opponents draft as in REQ-MD-11; the setup shows its state. Habits that arrive during a draft
  count from the next pick on.

## Lineup solver (LU)

| ID        | Requirement                                                                                                                                                                                                                                      |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| REQ-LU-01 | One exact solver (`lineup-solver.util.ts`) builds the best lineup for Start/Sit, trades, waivers and draft grades: the highest possible total for QB, RB, WR, TE, WRRB_FLEX, REC_FLEX, FLEX and SUPER_FLEX. K, DEF and IDP slots are not filled. |
| REQ-LU-02 | The best players fill the narrowest slots first, as long as every chosen player still fits.                                                                                                                                                      |
| REQ-LU-03 | The caller's order decides between equal values, e.g. current starters first in Start/Sit.                                                                                                                                                       |

## Trade Suggestions (`/trades`)

| ID        | Requirement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- | -------------------------------------------------------------------------- |
| REQ-TR-01 | Lazy route `trades` → `TradesComponent`; `NAV_LINKS` entry "Trades" (after Team) with the `trade` nav icon.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| REQ-TR-02 | Consensus Trade Value (`TradeValueService`): each source rescaled so its #1 asset = 10000. `dynastyValue` = weighted mean FC 0.35 / KTC 0.35 / Flock 0.15 / FantasyPros 0.15, weights renormalised over present sources; no source → not tradeable. Flock and FantasyPros ranks become values via the FantasyCalc rank→value curve of the same format. `redraftValue` = FC redraft value; a player without one counts 0 (only when the whole source is missing does `dynastyValue` stand in). Format-aware (1QB vs Superflex).                                                                                        |
| REQ-TR-03 | Draft picks (FantasyCalc values only): ownership = own picks + Sleeper league `traded_picks`; 3 seasons (current season while its draft is pending, else next season onward); rounds from `settings.draft_rounds` (default 4). First season: Early/Mid/Late from the original owner's standing (bottom third Early, top third Late); later seasons: generic round value; rounds FC doesn't ship → not tradeable. Picks have `redraftValue = 0`.                                                                                                                                                                       |
| REQ-TR-04 | League type from `settings.type` (0 redraft, 1 keeper, 2 dynasty). Redraft: fairness on `redraftValue`, no picks, no toggle, everyone Contend. Dynasty/keeper: fairness on `dynastyValue`.                                                                                                                                                                                                                                                                                                                                                                                                                            |
| REQ-TR-05 | User Contend/Rebuild toggle, default from standings (top half Contend), persisted per league via `StorageService`. Partner direction inferred from standings (top half Contend). Standings = Contend lineup score rank.                                                                                                                                                                                                                                                                                                                                                                                               |
| REQ-TR-06 | Team score: Contend = lineup score on `redraftValue` (best lineup per REQ-LU-01, + 0.15 × top-N bench, N = flex-type slots). Rebuild = Σ `dynastyValue` × age factor, which changes evenly between these ages (RB 24 1.15, 26 1.0, 29 0.7; WR/TE 25 1.15, 28 1.0, 31 0.75; QB 27 1.1, 32 1.0, 36 0.75; picks 1.1). Gain = (after − before) / before.                                                                                                                                                                                                                                                                  |
| REQ-TR-07 | Fairness: consolidation premium `10000 × (Σ (v/10000)^1.5)^(1/1.5)` per side; fair if `                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | adjGet − adjGive | / max ≤ 10 %`; signed `fairnessPct` shown (positive = user receives more). |
| REQ-TR-08 | Generation in a Web Worker (`trade-engine.worker.ts`) with progress; in the page, one partner at a time, when the worker file cannot load. Every partner, 1-for-1 … 3-for-3 from each side's top 15 assets; roster limit (active roster = starters + bench; every active player counts, also K, DEF and players without a value; IR, taxi and picks do not; reject if above max and above current); hard filters fair + user gain > 0 + partner gain > 0; score = 0.7 × user gain + 0.3 × partner gain; drop a trade when a strict-subset trade scores ≥ 95 % of it; top 5 per partner, top 25 overall ("All teams"). |
| REQ-TR-09 | 1–3 reasons per trade in priority: your slot upgrade, partner need, consolidation/depth, direction fit (rebuild: younger / adds a 1st; contend: lineup gain).                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| REQ-TR-10 | UI: league name, Contend/Rebuild toggle, partner filter (All teams + each owner), trade-deadline banner when the deadline week has passed, progress bar, trade cards (partner, You give / You get, fairness chip, both gains with arrows, reasons), empty state "No fair trades improve both teams right now." No untouchable locks or manual trade builder in v1.                                                                                                                                                                                                                                                    |

## Manual Trade Calculator (TC)

| ID        | Requirement                                                                                                                                                                                                                                                                                                                                                                                                                                |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| REQ-TC-01 | Second view on the Trades page: segmented control "Suggestions" \| "Calculator" \| "Buy low / Sell high" (REQ-BS) (no new route or nav entry). The calculator is a separate lazy chunk (`@defer`). A URL with `?calc=` opens the Calculator view; switching to another view removes the param.                                                                                                                                             |
| REQ-TC-02 | Two sides: "You give" (the user's roster) and "<partner> gives"; the partner is picked from every other league roster (default: first alphabetically). Changing the partner clears the partner side.                                                                                                                                                                                                                                       |
| REQ-TC-03 | Assets are added per side via a search/autocomplete over that side's roster players + owned future picks (pick ownership from `buildOwnedPicks`, values from `TradeValueService`), best value first, max 8 matches; removed with ×. Max 6 assets per side (`CALC_MAX_ASSETS`).                                                                                                                                                             |
| REQ-TC-04 | "Any player (hypothetical)" switch per side: the search covers every valued player on neither of the two rosters (min. 2 characters). Hypothetical assets carry an "Any" badge and count as owned by the sending side before the trade (team scores, roster limit).                                                                                                                                                                        |
| REQ-TC-05 | Results update live and reuse the trade-engine utils: raw value sum and consolidation-adjusted value per side (fairness key per REQ-TR-04), signed fairness % (positive = user receives more) and a verdict: \|fairness\| ≤ 10 % "Fair", ≤ 20 % "Slightly favours X", else "Favours X" (`tradeVerdict`).                                                                                                                                   |
| REQ-TC-06 | Team-score change (REQ-TR-06) for both sides: the user's direction from the shared Contend/Rebuild toggle (REQ-TR-05), the partner's inferred from standings; redraft leagues always Contend. Reasons from `buildTradeReasons` (REQ-TR-09). Roster-limit warning per side using `respectsRosterLimit` (REQ-TR-08 rule).                                                                                                                    |
| REQ-TC-07 | "Balance it" (only when not Fair): up to 3 assets from the roster of the side receiving more value (not already in the trade) that, added alone to what that side sends, bring the trade into the ±10 % band — cheapest first (`findBalanceCandidates`); clicking one adds it. If that side already has 6 assets or no single asset works, a notice says so.                                                                               |
| REQ-TC-08 | Share/persist: the trade is encoded as `?calc=<partnerRosterId>~<giveIds,…>~<getIds,…>` (`encodeCalcSelection`; replaceUrl) with a "Copy link" button; the last state is saved per league (`draftAssistant.tradeCalc.<leagueId>` via `StorageService`). On load the URL wins over the saved state; an empty partner means the default partner (REQ-TC-02); unknown ids, ids over the cap and the user's own roster as partner are dropped. |

## Buy low, sell high (BS)

- **REQ-BS-01** — The daily sync stores real and expected receptions, yards, touchdowns, two-point
  conversions and first downs per player and regular season week, for rushing and receiving, plus
  fumbles lost, by Sleeper ID (`expected-points.json`). Source: ffopportunity, newest season with
  data.
- **REQ-BS-02** — A failed download keeps the old file. A missing file of the current season never
  replaces data of that season with an older one.
- **REQ-BS-03** — Real and expected points use the same function and the league's scoring, including
  points per reception and per first down by position. Bonuses for long plays and 100-yard games are
  left out on both sides. Fumbles lost count only in the real points, because the source expects
  none.
- **REQ-BS-04** — A hint needs an RB, WR or TE with at least 3 games in the last 4 weeks of the data,
  at least 8 expected points per game and a points difference of 3 or more per game. Less than
  expected is Buy low, more is Sell high. A game counts when the player had a carry or a target.
- **REQ-BS-05** — The row says "all season" when the season average points the same way by at least
  1 point per game, otherwise "recently".
- **REQ-BS-06** — Buy low lists players of other teams, including injured reserve and taxi. Sell high
  lists the user's players. Free agents are left out. The biggest difference comes first. Each row
  shows the team, real and expected points and their difference for the last 4 weeks and the season,
  and the FantasyCalc value change of the last 30 days.
- **REQ-BS-07** — Positions RB, WR and TE can be switched on and off; one always stays on.
- **REQ-BS-08** — The page names the season and the weeks, and after the regular season "End of
  season 2026". With fewer than 3 weeks of data, or without data, a message replaces the lists.
- **REQ-BS-09** — The lists fit 390 px without scrolling sideways.
- **REQ-BS-10** — Trade values and suggestions do not use this data. It loads when the view is
  opened, or with the first player details.
- **REQ-BS-11** — The player details of the Draft and Team pages show a Buy low or Sell high badge
  with the points difference per game, by the rule of the lists (REQ-BS-04, REQ-BS-06): Buy low only
  for players of other teams, Sell high only for the user's own.
- **REQ-BS-12** — The badge names the period: "last 4 weeks", and after the regular season "end of
  season 2026".
- **REQ-BS-13** — "Open in calculator" in the lists and next to the badge opens the trade calculator
  with only this player: the user's player on "You give" with the default partner (REQ-TC-02),
  another team's player on the side of that team as partner.
- **REQ-BS-14** — There is no badge for a free agent, without a selected league, for a user without a
  team in the league, and until the teams are known.

## Draft Report & Grades (DG)

| ID        | Requirement                                                                                                                                                                                                                                                                                                                                                                              |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| REQ-DG-01 | The Draft page shows a "Draft report" button next to the Draft Board header. It is disabled until the selected Sleeper draft has at least one full round of picks (`picks ≥ settings.teams`), and rendered as a filled (prominent) button once the draft status is `complete` (outlined otherwise).                                                                                      |
| REQ-DG-02 | The report is a full-screen Zard dialog (100vw × 100dvh) declared in the Draft page template, so it reads the same component-provided `DraftStore` and updates live while the draft runs. The report component is loaded lazily via `@defer (when draftReportOpen())`. Teams come from `slot_to_roster_id` / pick `roster_id` (fallback: `draft_slot`), names from `rosterDisplayNames`. |
| REQ-DG-03 | Total value per team = sum of the consensus BaseValue (0–100, `DraftStore.baseValueByPlayer`, same mode-weighted consensus that feeds WCS) of all drafted QB/RB/WR/TE players. WCS itself is not used because it is user-specific (need multiplier, next-pick survival).                                                                                                                 |
| REQ-DG-04 | Lineup strength = sum of BaseValue of projected starters, the best lineup (REQ-LU-01) for `league.roster_positions`. K/DEF/IDP/BN/IR/TAXI are ignored; empty slots count 0. When no league matching the draft's `league_id` is selected (Direct URL), a default lineup QB, RB, RB, WR, WR, TE, FLEX is used and labelled in the header.                                                  |
| REQ-DG-05 | Positional balance shows starters filled vs needed per slot type; short slots are highlighted.                                                                                                                                                                                                                                                                                           |
| REQ-DG-06 | Overall score = 0.6 × z(lineup strength) + 0.4 × z(total value), population z-scores across the league's teams (z = 0 when all teams are equal). Teams are sorted by score (desc); the user's team (`userRosterId`) is highlighted.                                                                                                                                                      |
| REQ-DG-07 | Letter grade from the overall score re-standardised across the league: A+ ≥ 1.5, A ≥ 1.0, A- ≥ 0.7, B+ ≥ 0.4, B ≥ 0.1, B- ≥ −0.2, C+ ≥ −0.5, C ≥ −0.8, C- ≥ −1.1, D ≥ −1.5, F below.                                                                                                                                                                                                     |
| REQ-DG-08 | Best value pick = largest positive pick delta (`pick_no − consensus rank`) relative to the pick number: `delta / max(pick_no, teams)`; biggest reach = most negative. This way late rounds do not dominate. Consensus rank = rank by BaseValue within the draft's pool (rookies only for rookie drafts). Keeper picks are never value/reach. Ties go to the earlier pick.                |
| REQ-DG-09 | Rule-based one-line summary per team: "Strong {pos} room" for the best needed position group with position-value z ≥ 0.75; "no starting {pos}" for an unfilled fixed starter slot, else "thin at {pos}" for the weakest group with z ≤ −0.75; "best value: {name} at {round.pick}". Fallback "Balanced draft".                                                                           |
| REQ-DG-10 | All scoring is in pure, unit-tested functions (`draft-grade.util.ts`, `draft-report-input.util.ts`); the report ships in its own lazy chunk and does not increase the initial bundle.                                                                                                                                                                                                    |
| REQ-DG-11 | Rookie drafts (`isSleeperRookieDraft`) are graded with their own model (`rookie-grade.util.ts`) instead of the starting-lineup model, because the picks join full dynasty rosters.                                                                                                                                                                                                       |
| REQ-DG-12 | Rookie score = 0.5 × z(value for slot) + 0.5 × z(need fit), re-standardised for the letter grade with the REQ-DG-07 cutoffs. Without league rosters (Direct URL) the score is z(value for slot) alone and the dialog says so.                                                                                                                                                            |
| REQ-DG-13 | Value for slot = Σ over non-keeper picks of (player BaseValue − the N-th best BaseValue of the rookie pool, N = pick number; clamped to the last pool value). Veterans are not part of the pool.                                                                                                                                                                                         |
| REQ-DG-14 | Need fit = Σ per position of (strength after − strength before) × weight; weight 1 for positions that were a need before the draft (bottom half of the league, REQ-SN2-03), 0.25 otherwise. Strength follows REQ-SN2-01/02 with the age discount on.                                                                                                                                     |
| REQ-DG-15 | "Before" rosters are the league rosters with every player picked in this draft removed (Sleeper rosters already contain the rookies once the draft completes); "after" adds each team's picks back by roster id.                                                                                                                                                                         |
| REQ-DG-16 | Each rookie team card shows slot value, need fit, league rank per position before → after (improved = green, still a need = red), the picks made, best value / biggest reach, and a summary: biggest need improved, remaining weakest need, best value.                                                                                                                                  |
| REQ-DG-17 | The Draft report and mock drafts call the same `gradeDraftReport()`, so the same rosters get the same grade.                                                                                                                                                                                                                                                                             |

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
  available source value/rank (KTC, FantasyCalc, Flock, FP Rank, Sleeper, consensus), tiers,
  ADP (FFC), WCS, efficiency, rookie/college metrics, Sleeper 24h trending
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

| ID        | Requirement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| REQ-SS-01 | Team View shows a compact Start/Sit card for the selected roster during the regular season: optimal lineup vs the user's actual Sleeper starters (`roster.starters`).                                                                                                                                                                                                                                                                                                                                                                               |
| REQ-SS-02 | Weekly score = Sleeper weekly projections (`SleeperService.getWeeklyProjections`, `api.sleeper.app/v1/projections/nfl/regular/{season}/{week}`) calculated with the league's own scoring (REQ-WP-01) — the same numbers the lineup suggestions use. Errors yield no projections.                                                                                                                                                                                                                                                                    |
| REQ-SS-03 | Players on a confirmed bye (fresh nflverse schedule) or with an unavailable injury status (Out / O / IR / PUP / Sus / NA / Doubtful / D / COV) score 0 and are flagged; they are never suggested. Players without a projection score 0.                                                                                                                                                                                                                                                                                                             |
| REQ-SS-04 | Optimal lineup fills `league.roster_positions` starter slots (QB/RB/WR/TE/FLEX/SUPER_FLEX/REC_FLEX/WRRB_FLEX), with the shared solver (REQ-LU-01). Ties prefer current starters. K/DEF/IDP slots are shown, keep their current player, and are excluded from totals. IR and taxi players are never candidates.                                                                                                                                                                                                                                      |
| REQ-SS-05 | Output: current vs optimal projected total, gain, bye/injury flags for current starters, and a slot-by-slot current/optimal table. The only swap list is the lineup suggestions ("Start X over Y": same position, ≥ 2 pt projected edge, or a healthy replacement for an out / bye starter); when the optimal lineup gains points but no single swap clears the edge, the card says so.                                                                                                                                                             |
| REQ-SS-06 | When projections are unavailable, the optimizer falls back to redraft consensus value (FantasyCalc redraft value, 1QB/SF by league format) and labels the unit "value"; suggestions then only replace out / bye starters (by KTC value).                                                                                                                                                                                                                                                                                                            |
| REQ-SS-07 | Week selector (1–18) defaults to the current regular-season week from `SleeperService.getNflState()`. Changing week recomputes matchups, suggestions and the plan; stale responses are discarded.                                                                                                                                                                                                                                                                                                                                                   |
| REQ-SS-08 | Starters who stay in the lineup keep their current slot whenever possible; when nothing changes the card says "Your lineup is already optimal". Two starters trade slots only if the later kickoff moves to a wider slot, the earlier game starts before the later game's inactives (90 min before kickoff), and a late scratch could then be replaced for ≥ 2 projected pts more. The card shows the reason with local kickoff times. Needs projections and nflverse kickoff times; players whose game has started are never part of such a trade. |

## Weekly projected points (WP)

| ID        | Requirement                                                                                                                                                                                                                                                                                            |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| REQ-WP-01 | `projectedPoints()` multiplies the projected raw stats with the league's `scoring_settings`, for Start/Sit, matchups and lineup tips. Settings whose stat is not in the projection add nothing. The bonus per reception by position (e.g. `bonus_rec_te`) is calculated from the projected receptions. |
| REQ-WP-02 | Kickers, defenses, projections without raw stats, and pages without a league use Sleeper's points for the reception scoring (`pts_ppr`, `pts_half_ppr`, `pts_std`).                                                                                                                                    |
| REQ-WP-03 | A league without a `rec` setting gives 0 points per reception on every page. Without a league, Half-PPR applies.                                                                                                                                                                                       |

## Weekly Matchup Preview (MU)

Team View section "Matchup" (no nav entry), below Start/Sit, loaded lazily (`@defer`, idle trigger).
Pure logic in `core/utils/matchup.util.ts`; data loading in
`features/team-view/team-view-matchup/team-view-matchup.component.ts`. Projections, reception
scoring and the unavailable rule are shared with Start/Sit (REQ-SS-02/03).

| ID        | Requirement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| REQ-MU-01 | Team View shows a Matchup card for the selected roster when `SleeperService.getNflState()` has `season_type` `regular` or `post`; otherwise an explanatory empty state. A failed NFL-state or matchup request shows an error note (no page error).                                                                                                                                                                                                                                                                                                  |
| REQ-MU-02 | **Opponent**: Sleeper `/league/{league_id}/matchups/{week}` (`SleeperService.getLeagueMatchups`). The opponent is the other roster with the same non-null `matchup_id`. No entry, `matchup_id` null (bye / eliminated) or no partner → empty state "No opponent in week N".                                                                                                                                                                                                                                                                         |
| REQ-MU-03 | **Week selector** 1–18, default = current week (`display_week ?? week`, clamped to 1–18). Stale responses are discarded.                                                                                                                                                                                                                                                                                                                                                                                                                            |
| REQ-MU-04 | **Projections**: each side's actual starters from the matchup entry (`starters`, slot-aligned with the non-bench `league.roster_positions`), Sleeper weekly projections (`getWeeklyProjections`) in the league's own scoring (REQ-WP-01, same as Start/Sit). Players on a confirmed bye (fresh nflverse schedule) or unavailable (`isUnavailableInjuryStatus`) project 0 and are flagged. K/DEF/IDP count (unlike the Start/Sit totals). If projections fail, a note says projected points count as 0.                                              |
| REQ-MU-05 | **Phase**: weeks before the current week (and every week in the post-season) are _final_, later weeks _pre_; the current week is _live_ once any roster in the league has `points` ≠ 0. Final/live show actual points per player (`players_points`) with the projection beside it, and team actual = entry `points`. **Remaining** projection (live) = projection of starters with 0 actual points — the public Sleeper API has no per-game status, so a player who played and scored exactly 0 is still counted as remaining (stated in the card). |
| REQ-MU-06 | **Win probability** (normal approximation): team SD = sqrt(Σ (cv_pos × remaining_i)²), cv QB 0.35, RB 0.50, WR 0.55, TE 0.60, K 0.40, DEF 0.60, other 0.55; mean = actual + remaining (pre: projection). P(win) = Φ((meanA − meanB) / sqrt(sdA² + sdB²)); zero total SD → 1 / 0 / 0.5 by the sign of the difference. Φ uses Abramowitz–Stegun 7.1.26 (error < 1.5e-7).                                                                                                                                                                              |
| REQ-MU-07 | **UI**: header with both owners' names + avatars and totals (pre: projected; live: actual → estimated final; final: actual + projected), a win-probability bar, position-group edge chips (QB/RB/WR/TE/FLEX, plus K/DEF/IDP when the league has them; by slot, expected points), and a slot-by-slot head-to-head table with the better side of each row highlighted.                                                                                                                                                                                |
| REQ-MU-08 | **Optimizer hint**: when the existing Start/Sit plan (projections source, same week, week not final) has `gain > 0`, the card shows "Your optimal lineup projects +X pts more — see Start/Sit", scrolling to the Start/Sit card. The plan is reused, never recomputed.                                                                                                                                                                                                                                                                              |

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

| ID        | Requirement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| REQ-WW-01 | A lazy-loaded route `/waivers` with a "Waivers" nav entry (own nav icon) lists suggestions for the league selected in Home; without a league it shows a "No league selected" hint.                                                                                                                                                                                                                                                                                                           |
| REQ-WW-02 | **Free agents** = Sleeper catalog players at QB/RB/WR/TE, active, with an NFL team, not on any roster (`players`, `reserve`, `taxi`) of the selected league. The top 50 after filters are shown.                                                                                                                                                                                                                                                                                             |
| REQ-WW-03 | **Waiver value** is a consensus BaseValue (0-100, `ConsensusAggregatorService`). League `settings.type` 2 (dynasty) → dynasty mode: KTC rank + Flock average rank + FantasyCalc dynasty value (weights 1/1/1). Otherwise (redraft, keeper) redraft mode: the value of the redraft board (REQ-SRC-10). Players no source ranks get value 0.                                                                                                                                                   |
| REQ-WW-04 | **Waiver score** = 1.0 × value + trending boost + need boost. Trending boost = 15 × ln(1+adds)/ln(1+maxAdds) using Sleeper `/players/nfl/trending/add` (24 h, top 100); 0 when not trending. Need boost = 10 × clamp((50 − weakest eligible starter value)/50, 0, 1) for the candidate's position, where the user's lineup is the best fill (REQ-LU-01) of `league.roster_positions` (QB, RB, WR, TE, FLEX, WRRB_FLEX, REC_FLEX, SUPER_FLEX; empty slot = 0). Ties: higher value, then name. |
| REQ-WW-05 | **Drop suggestion**: when the active roster (excluding IR/taxi) is at capacity (`roster_positions` minus IR/TAXI), suggest the lowest-value bench QB/RB/WR/TE whose removal leaves every filled starter slot filled; K/DEF/IDP are never suggested. Below capacity → "open roster spot". Each add shows net value gain = add value − drop value.                                                                                                                                             |
| REQ-WW-06 | Without a roster owned by the signed-in user, need boost, drop and bid hints are off and a notice is shown.                                                                                                                                                                                                                                                                                                                                                                                  |
| REQ-WW-07 | **FAAB**: if `league.settings.waiver_type === 2`, budget = `settings.waiver_budget`, remaining = budget − `roster.settings.waiver_budget_used`; suggested bid = floor(remaining × pct), min $1 while budget remains, max remaining. Tier table by score: ≥80 → 30 % (Priority add), ≥60 → 15 % (Strong add), ≥40 → 5 % (Depth add), else 1 % (Speculative). Otherwise show waiver priority (`roster.settings.waiver_position`).                                                              |
| REQ-WW-08 | Filters: position chips (at least one stays selected), rookies only, hide injured (any Sleeper injury designation). Filters persist in localStorage (`draftAssistant.waiverFilters`). Each row shows injury badge, rookie badge, team, age, bye week (FFC; "—" if unknown), trending adds and score breakdown.                                                                                                                                                                               |
| REQ-WW-09 | Trending and FantasyCalc dynasty fetch failures degrade silently (no boost / fewer sources); Sleeper roster or catalog failure shows the error state with retry.                                                                                                                                                                                                                                                                                                                             |

## News feed (NEWS)

ESPN news and Sleeper trending for the players and teams the user follows. All calls run
browser-direct (no key, no CI step). Code: `core/adapters/espn/` (ESPN JSON), `core/utils/news.util.ts`
(pure logic), `core/state/news-follow.store.ts`, `core/state/news.store.ts`, `features/news/`,
`shared/components/news-card/`, `shared/components/player-news/`.

| ID          | Requirement                                                                                                                                                                                                                                                                                                                                                                               |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| REQ-NEWS-01 | A lazy-loaded route `/news` with a "News" main nav entry (own animated nav icon). The nav item shows an unread badge (99+ cap) for followed articles newer than the last visit; leaving the page marks everything seen.                                                                                                                                                                   |
| REQ-NEWS-02 | **Sources**: ESPN `site.api.espn.com/apis/site/v2/sports/football/nfl` — `/news?limit=50` (general), `/news?team={espnTeamId}` (per followed team), `/news?athlete={espnId}` (per followed player), `/scoreboard` (game day). Sleeper `/players/nfl/trending/{add,drop}?limit=25`. No other sources.                                                                                      |
| REQ-NEWS-03 | **Mapping**: ESPN article `categories` → Sleeper ids via the catalog's `espn_id` (athletes) and the static `SLEEPER_TO_ESPN_TEAM_ID` table (`core/constants/espn-teams.ts`, Sleeper `WAS` = ESPN 28/`WSH`). Articles fetched through a player/team feed are also tagged with that player/team. Unmapped categories are ignored.                                                           |
| REQ-NEWS-04 | **Following** = (rostered players − switched-off players) ∪ starred players, plus starred NFL teams. Rostered = the user's roster (`owner_id`) in every Sleeper league of the current season (`/state/nfl` season), deduplicated with the list of leagues per player.                                                                                                                     |
| REQ-NEWS-05 | Storage keys: `draftAssistant.news.excluded` (switched-off rostered ids), `draftAssistant.news.follows` (`{ players, teams }` starred), `draftAssistant.news.cache` (articles, last refresh times, last seen).                                                                                                                                                                            |
| REQ-NEWS-06 | **Refresh**: game day = a scoreboard event is scheduled today in US Eastern time or any game is live (`state === "in"`), re-checked every 30 min. Game day: general + team feeds every 5 min, player feeds at most every 30 min. Other days: one refresh when the last is ≥ 24 h old. Only while the tab is visible (1-min tick + `visibilitychange`).                                    |
| REQ-NEWS-07 | The first fetch waits until the user's rosters are loaded. When the followed set changes (switch, star, team), feeds are refreshed after 1.5 s. Manual refresh is always available. ESPN requests run with at most 4 in flight; players without `espn_id` are skipped.                                                                                                                    |
| REQ-NEWS-08 | Cache: articles deduplicated by id (tags merged), last 7 days, newest first, max 300. A failed refresh keeps the cache and shows a message; the error state only shows when nothing is cached.                                                                                                                                                                                            |
| REQ-NEWS-09 | News page: **My feed / All** scope, **All / Players / Teams** filter, "Following" button with counts, "Game day · live" indicator, last-updated time. Cards show image, headline (opens ESPN in a new tab), description, relative time, player/team chips (followed ones in violet, first); new-since-last-visit dot.                                                                     |
| REQ-NEWS-10 | **Trending** (Sleeper, 24 h): adds and drops, followed players first (starred), then the overall top 10.                                                                                                                                                                                                                                                                                  |
| REQ-NEWS-11 | **Following** in the side panel (REQ-PS-01): summary "N players · N leagues · N teams"; per league "Exclude all / Include all"; rostered players grouped by position with league badge ("N leagues" + tooltip) and a switch; player search to follow others; starred chips; 32-team toggle grid.                                                                                          |
| REQ-NEWS-12 | **Player cards** everywhere show a 📰 button with the number of articles in the last 48 h (violet when > 0 or followed). It opens the player news in the side panel: follow switch, roster leagues, the player's articles (fetched on open via `?athlete=`), or a notice when the player has no ESPN id. The existing ★ (draft bookmark) is unchanged.                                    |
| REQ-NEWS-13 | **AI summary** ("Summarize my news", BYOK, `AnthropicClientService`, usage recorded in `AiUsageStore`): context = up to 60 newest followed articles (7 days) + mentioned followed players with their leagues + followed teams; output per player, team news, then ≤ 5 "Action items". Player refs render as chips that open the player news. Without a key a "Set up AI" button is shown. |

## Keeper Value Calculator (KP)

"Keepers" tab of the Team View. Pure logic in
`features/team-view/team-view-keepers/keeper-value.util.ts`; orchestration in `KeepersStore`
(same folder). Client-side only (Sleeper public API + existing value adapters).

| ID        | Requirement                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| REQ-KP-01 | Only for keeper leagues (Sleeper `league.settings.type === 1`): the Team View shows a **Roster / Keepers** toggle next to the roster picker; other league types never see it. The Keepers panel is a lazy `@defer` chunk loaded when the tab is opened (no new nav entry, no initial-bundle growth).                                                                                                                                                 |
| REQ-KP-02 | Keepers per team (N) = user value, else `league.settings.max_keepers` (> 0), else 3; clamped 1–20. Sleeper exposes no per-position keeper limit, so none is applied.                                                                                                                                                                                                                                                                                 |
| REQ-KP-03 | **Cost draft** = the league's own most recent completed draft (keepers for next season after this season's draft); if none, the completed draft of `league.previous_league_id` (renewed league before its draft; the league is re-read when a persisted league object lacks the field). None found → every player is undrafted.                                                                                                                      |
| REQ-KP-04 | **Keeper cost** (round): manual override → round drafted in the cost draft − "rounds earlier per year kept" (default 0) → "undrafted round" (default last round) for waiver/FA pickups. Clamped to 1…rounds; rounds = cost draft `settings.rounds`, else non-IR/TAXI roster slots, else 15.                                                                                                                                                          |
| REQ-KP-05 | Rule settings (keepers per team, rounds earlier, undrafted round) in a collapsible panel and a per-player cost-round override in the table; persisted per league via `StorageService` (`draftAssistant.keepers.<leagueId>`). "Reset" restores defaults and clears overrides.                                                                                                                                                                         |
| REQ-KP-06 | **Player value** = consensus BaseValue (0–100) of the waiver pipeline (REQ-WW-03), always in dynasty mode, because a keeper is held for later seasons (KTC + Flock + FantasyCalc dynasty, 1QB/Superflex by `roster_positions`). **Pick value** = value of the N-th best player of the consensus pool (consensus order as ADP proxy), N = (round − 1) × teams + ceil(teams / 2); past the pool → last value. **Surplus** = player value − pick value. |
| REQ-KP-07 | **Recommended keepers** = the N players with the highest surplus, only surplus > 0 (ties: higher value, then name). Total surplus = Σ surplus of the recommended set.                                                                                                                                                                                                                                                                                |
| REQ-KP-08 | "My team" view: the roster selected in the Team View (players ∪ IR ∪ taxi, QB/RB/WR/TE only — K/DEF have no consensus value), sorted by surplus, columns player/team, position, cost round (editable, with its source), value, pick value, surplus, and a "Keep" badge.                                                                                                                                                                              |
| REQ-KP-09 | "League" view: every team's recommended keepers with cost round and surplus, teams ordered by total surplus, the selected roster highlighted — shows which players likely leave the draft pool.                                                                                                                                                                                                                                                      |

## My Rankings & Tiers (MR)

The user's own cheat sheet and tiers, client-side only. Code: `features/my-rankings/`
(pure logic in `my-rankings.util.ts`, persistence in `my-rankings.repository.ts`); Draft page
hook in `draft.store.ts` + `my-rankings-draft-toggle.component.ts`.

| ID        | Requirement                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| REQ-MR-01 | A lazy-loaded route `/rankings` with a "Rankings" entry in the sidebar's "Tools" group (own nav icon; on phones the same sidebar opens as a sheet, so no primary nav item is added).                                                                                                                                                                                                                                                                                                    |
| REQ-MR-02 | One **ranking board** per draft mode (startup / rookie / redraft, `DraftMode`) × format (1QB / Superflex), chosen with two segmented controls at the top. The default board = the mode of the selected league (`settings.type` 1/2 → startup, otherwise redraft) × the selected league's format (`SUPER_FLEX` slot → Superflex).                                                                                                                                                        |
| REQ-MR-03 | **Start from consensus** seeds the board with the Draft page's consensus order: `ConsensusAggregatorService` BaseValue with `SOURCE_WEIGHTS[mode]` over `buildConsensusInputs` (same pipeline, no new scoring), descending, ties by Sleeper rank; QB/RB/WR/TE only, rookies only on rookie boards, max 400 players. **Reset to consensus** does the same after a confirm dialog and drops order, tiers, notes and avoid flags.                                                          |
| REQ-MR-04 | On load, consensus players missing from a stored board are merged in: each directly after the nearest player that precedes it in consensus order (joining that player's tier), or at the top. Existing order, tiers, notes, flags and players no longer in consensus are kept; name/team snapshots are refreshed. The count is shown once.                                                                                                                                              |
| REQ-MR-05 | **Drag-and-drop** reorder (Angular CDK drag-drop, grip handle, vertical lock). A moved player takes the target's place: moving down puts it right after the target, moving up right before it, and it joins the target's tier. No other player changes tier; a tier that becomes empty disappears.                                                                                                                                                                                      |
| REQ-MR-06 | Keyboard/mobile alternatives per row: move up, move down, and a "move to rank N" number field (Enter or blur; clamped to 1…n).                                                                                                                                                                                                                                                                                                                                                          |
| REQ-MR-07 | **Tier breaks**: a button on every row but the first starts a new tier at that player; the tier header's × removes the break (merges with the tier above). Tiers are numbered 1… automatically and use the tier colours.                                                                                                                                                                                                                                                                |
| REQ-MR-08 | **View filters** (position chips — at least one stays on — and name search) never change the board. In a filtered view drag/up/down move relative to the **visible** neighbours (the player is placed directly before/after the visible target in the full list); a hint is shown. Optional per-player **note** (≤ 200 chars) and **avoid** flag.                                                                                                                                       |
| REQ-MR-09 | Persistence: localStorage `ffda.myRankings.board.<mode>-<format>` (format `1qb` or `sf`) holds `{ version: 1, mode, superflex, entries[{ playerId, name, position, team, note?, avoid? }], tierBreaks[], updatedAt }` (`tierBreaks` = entry indices where a new tier starts). Invalid stored data is ignored.                                                                                                                                                                           |
| REQ-MR-10 | **Export** downloads the board as `ffda-my-rankings-<mode>-<format>.json` (same schema). **Import** validates the file (version 1, valid mode, boolean format, entries with string `playerId`; duplicates keep the first, out-of-range tier breaks dropped), stores it in the board slot named in the file (confirm when that slot already has a board) and switches to it; errors are shown inline.                                                                                    |
| REQ-MR-11 | Draft page **"My ranks"** toggle (persisted in `ffda.myRankings.draftSettings` together with the weight; also switchable on the Rankings page). It is active only when a board exists for the Draft page's mode × the selected league's format; otherwise a "create" link to `/rankings` is shown and the Draft pipeline is untouched.                                                                                                                                                  |
| REQ-MR-12 | When active, **My Rank** joins the consensus with a user weight w (slider 0–100 %, step 5, default 50 %): BaseValue' = (1 − w) · consensus + w · 100 · exp(−(myRank − 1)/k) (k = 100, rookie boards 25), then rescaled so the best player = 100. Applied after the aggregator so outlier trimming cannot drop it. Players not on the board keep their consensus BaseValue; divergence is unchanged. Everything downstream (tier cliffs, VNP, WCS, explanations) uses the blended value. |
| REQ-MR-13 | When active, the Draft board's tier headers and positional tier badges come from the user's tiers for every sort: undrafted rows of the active pool in display order, running max so tiers never go back up, renumbered so the first row is Tier 1; players not on the board inherit the running tier.                                                                                                                                                                                  |
| REQ-MR-14 | When active, **avoid** players get a draft score × 0.85, are moved behind the others in Best Available, and show an "Avoid" badge on the Draft player list.                                                                                                                                                                                                                                                                                                                             |
| REQ-MR-15 | With the toggle off (or no board) every Draft page output is identical to before (regression test in `draft.store.spec.ts`).                                                                                                                                                                                                                                                                                                                                                            |

---

## Side Panel (PS)

- **REQ-PS-01** — Player details, player news, the News page's Following list, the manager profile and
  the phone's AI Assistant open in one right-hand Zard sidebar, the counterpart of the menu: same
  surface, spacing and 200 ms slide, from the right edge. Only the player comparison keeps its dialog
  (a bottom sheet on a phone), because its table needs the width.
- **REQ-PS-02** — No backdrop and no focus trap at any width. The page stays usable, and opening
  something else replaces the content, so there are never two panels at once.
- **REQ-PS-03** — It closes with its close button, with Escape (an open dialog or menu takes Escape
  first) and when the user goes to another page. A new query or fragment on the same page keeps it
  open.
- **REQ-PS-04** — From 1280 px it moves the page aside like the menu does. Below that it floats over
  the right side of the page; on phones a strip of the page stays visible.

---

## Browser tests (E2E)

- **REQ-E2E-01** — Home, Team, Players, Trades, Draft, Mock, Rankings, Waivers and News of the
  production build open with a league and a running draft, on 390 x 844 and 1280 x 800, without a
  console error.
- **REQ-E2E-02** — The tests never reach the network. Every outside request and every synced data
  file is answered from a recording. A request without one fails the test and names the missing
  file.
- **REQ-E2E-03** — A test can add a league, rosters, a draft and ranking files of its own. A change
  made while the page is open shows at the app's next request.
- **REQ-E2E-04** — The tests run with a fixed date (1 January 2027, week 17 of the 2026 season) and
  without the service worker.
- **REQ-E2E-05** — A failing test stops the deploy, and its report can be downloaded from the run.
